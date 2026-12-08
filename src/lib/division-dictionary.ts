import { normalizeOrgName } from './normalize';
import type { OrgPath } from '@/types/domain';

/**
 * `_조직_본부매핑` 탭을 해석한 본부 사전.
 *
 * 추론이 아니라 **사람이 확정한 매핑**이다. 명부의 조직명 표기가 제각각이고
 * `본부` 열이 비어 있는 행이 많아, 점수 기반 추론으로는 정확도를 보장할 수 없다.
 * 대신 조회에 실패한 값을 모아 관리자에게 보고하고, 사전에 추가하도록 한다.
 */
export interface DivisionDictionary {
  /** 공식 본부명 목록 (시트 기재 순서 유지) */
  divisions: string[];
  /** 정규화된 `본부` 별칭 → 공식 본부명 */
  byDivisionAlias: Record<string, string>;
  /** 정규화된 `부서`명 → 공식 본부명 */
  byDepartment: Record<string, string>;
  /**
   * 정규화된 `직무`명 → 공식 본부명.
   *
   * 세 번째 축을 둔 이유: 명부의 `본부`·`부서`가 둘 다 `-`인 사람들이 있다.
   * 그들에게 남은 조직 정보는 **직무**뿐이라, 그걸로도 못 찾으면 `미지정`에 쌓인다.
   */
  byJobRole: Record<string, string>;
  /** 같은 값이 두 본부에 중복 기재된 경우 */
  conflicts: DictionaryConflict[];
}

/** 사전에 같은 키가 서로 다른 본부로 두 번 들어간 경우. */
export interface DictionaryConflict {
  /** 중복된 원본 값 */
  value: string;
  /** `본부 별칭`인지 `부서`인지 `직무`인지 */
  kind: 'divisionAlias' | 'department' | 'jobRole';
  /** 먼저 기재된 본부 (이 값이 채택된다) */
  keptDivision: string;
  /** 나중에 나와 무시된 본부 */
  ignoredDivision: string;
}

/** 사전 한 행. 시트의 한 줄에 대응한다. */
export interface DivisionDictionaryRow {
  /** A열 — 공식 본부명 */
  division: string;
  /** B~E열 — 명부 `본부` 값 별칭들 */
  divisionAliases: string[];
  /** F~V열 — 명부 `부서`명들 */
  departments: string[];
  /** `직무(매칭)` 그룹 — 명부 `직무`명들. 열이 없으면 빈 배열 */
  jobRoles?: string[];
}

/** 본부 결정 결과. */
export interface DivisionResolution {
  /** 결정된 본부명. 사전에 없으면 `미지정` */
  division: string;
  /** 무엇으로 찾았는지 */
  source: 'divisionAlias' | 'department' | 'jobRole' | 'none';
}

/** 사전에서 찾지 못한 조직 값. 관리자에게 "사전에 추가하라"고 알리는 용도. */
export interface UnmappedOrgValue {
  /** 명부에 적힌 원본 값 */
  value: string;
  /** `본부`·`부서`·`직무` 중 어느 열에서 왔는지 */
  kind: 'division' | 'department' | 'jobRole';
  /** 이 값을 가진 재직자 수 — 영향이 큰 것부터 처리하도록 */
  headcount: number;
}

/** 사전 조회에 실패했을 때 쓰는 분류명. */
export const UNASSIGNED_DIVISION = '미지정';

/**
 * 조회 키를 만든다. 표기 차이를 흡수하기 위해 정규화한 값을 쓴다.
 *
 * `광고사업 1본부`와 `광고사업1본부`는 같은 조직이므로 같은 키가 되어야 한다.
 * @param value 원본 조직명
 * @returns 정규화된 키. 값이 비어 있으면 null
 */
function toKey(value: unknown): string | null {
  return normalizeOrgName(value);
}

/**
 * 사전 행들을 조회용 사전으로 변환한다.
 *
 * 공식 본부명 자체도 별칭으로 넣는 이유: 명부에 공식명이 그대로 적힌 행도 있기 때문이다.
 * 중복 기재는 **먼저 나온 쪽을 채택**하고 충돌로 보고한다. 자동으로 덮어쓰면
 * 어느 본부로 집계됐는지 알 수 없게 된다.
 * @param rows 시트에서 읽은 사전 행들
 * @returns 조회용 사전
 */
export function buildDivisionDictionary(rows: DivisionDictionaryRow[]): DivisionDictionary {
  const divisions: string[] = [];
  const byDivisionAlias: Record<string, string> = {};
  const byDepartment: Record<string, string> = {};
  const byJobRole: Record<string, string> = {};
  const conflicts: DictionaryConflict[] = [];

  for (const row of rows) {
    const division = row.division.trim();
    if (division === '') continue;
    divisions.push(division);

    for (const alias of [division, ...row.divisionAliases]) {
      const key = toKey(alias);
      if (key === null) continue;

      const existing = byDivisionAlias[key];
      if (existing !== undefined && existing !== division) {
        conflicts.push({
          value: alias,
          kind: 'divisionAlias',
          keptDivision: existing,
          ignoredDivision: division,
        });
        continue;
      }
      byDivisionAlias[key] = division;
    }

    for (const department of row.departments) {
      const key = toKey(department);
      if (key === null) continue;

      const existing = byDepartment[key];
      if (existing !== undefined && existing !== division) {
        conflicts.push({
          value: department,
          kind: 'department',
          keptDivision: existing,
          ignoredDivision: division,
        });
        continue;
      }
      byDepartment[key] = division;
    }

    for (const jobRole of row.jobRoles ?? []) {
      const key = toKey(jobRole);
      if (key === null) continue;

      const existing = byJobRole[key];
      if (existing !== undefined && existing !== division) {
        conflicts.push({
          value: jobRole,
          kind: 'jobRole',
          keptDivision: existing,
          ignoredDivision: division,
        });
        continue;
      }
      byJobRole[key] = division;
    }
  }

  return { divisions, byDivisionAlias, byDepartment, byJobRole, conflicts };
}

/**
 * 임직원의 조직 정보로 공식 본부를 찾는다.
 *
 * `본부` 열을 먼저 보고, 비어 있거나 사전에 없으면 `부서`로 찾는다.
 * 명부에서 `본부`가 `-`인 행이 많아(예: CEO Office 소속) 부서 경로가 없으면
 * 상당수가 분류되지 않는다.
 * @param org 명부의 조직 정보
 * @param dictionary 조회용 사전
 * @returns 결정된 본부와 결정 근거
 */
export function resolveDivision(
  org: Pick<OrgPath, 'division' | 'department'> & { jobRole?: string },
  dictionary: DivisionDictionary,
): DivisionResolution {
  const divisionKey = toKey(org.division);
  if (divisionKey !== null) {
    const matched = dictionary.byDivisionAlias[divisionKey];
    if (matched !== undefined) return { division: matched, source: 'divisionAlias' };
  }

  const departmentKey = toKey(org.department);
  if (departmentKey !== null) {
    const matched = dictionary.byDepartment[departmentKey];
    if (matched !== undefined) return { division: matched, source: 'department' };
  }

  /*
    직무를 **마지막에** 보는 이유: 직무는 가장 넓은 축이라 (`PM`, `디자이너`) 본부를
    가리키는 힘이 약하다. 본부·부서가 적혀 있으면 그쪽이 더 정확하므로 먼저 쓰고,
    둘 다 `-`인 사람에게만 직무가 마지막 단서가 된다.
  */
  const jobRoleKey = toKey(org.jobRole);
  if (jobRoleKey !== null) {
    const matched = dictionary.byJobRole[jobRoleKey];
    if (matched !== undefined) return { division: matched, source: 'jobRole' };
  }

  return { division: UNASSIGNED_DIVISION, source: 'none' };
}

/**
 * 사전에서 찾지 못한 조직 값을 모은다.
 *
 * 관리자 설정 화면에서 "사전에 추가해야 할 목록"으로 보여주기 위한 것이다.
 * 인원수를 함께 세어 영향이 큰 값부터 처리할 수 있게 한다.
 * @param people 재직자들의 조직 정보
 * @param dictionary 조회용 사전
 * @returns 미매핑 값 목록 (인원수 내림차순)
 */
export function collectUnmappedOrgValues(
  people: (Pick<OrgPath, 'division' | 'department'> & { jobRole?: string })[],
  dictionary: DivisionDictionary,
): UnmappedOrgValue[] {
  const counters = new Map<string, UnmappedOrgValue>();

  for (const org of people) {
    if (resolveDivision(org, dictionary).source !== 'none') continue;

    /*
      분류에 실패한 사람만 본다. 적힌 것 중 **가장 좁은 축**을 보고한다 —
      본부 → 부서 → 직무. 셋 다 비면 보고할 값이 없다.
      직무까지 보는 이유: 본부·부서가 `-`인 사람은 직무 말고는 사전에 넣을 것이 없다.
    */
    const hasDivision = toKey(org.division) !== null;
    const hasDepartment = toKey(org.department) !== null;
    const value = hasDivision ? org.division : hasDepartment ? org.department : (org.jobRole ?? '');
    const kind: UnmappedOrgValue['kind'] = hasDivision
      ? 'division'
      : hasDepartment
        ? 'department'
        : 'jobRole';
    if (toKey(value) === null) continue;

    const mapKey = `${kind}:${toKey(value) ?? ''}`;
    const existing = counters.get(mapKey);
    if (existing) existing.headcount += 1;
    else counters.set(mapKey, { value, kind, headcount: 1 });
  }

  return [...counters.values()].sort((a, b) => b.headcount - a.headcount);
}
