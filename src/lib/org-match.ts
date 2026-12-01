import { cleanText } from './normalize';
import type { OrgPath } from '@/types/domain';

/**
 * 조직명 정규화 결과.
 * `stem`은 `본부`·`팀` 같은 접미사를 떼어낸 어간으로, `경영관리본부` ↔ `경영본부` 비교에 쓴다.
 */
export interface NormalizedOrgName {
  /** 공백·괄호를 제거하고 소문자로 맞춘 값. 값이 없으면 null */
  normalized: string | null;
  /** 접미사를 제거한 어간. 값이 없으면 null */
  stem: string | null;
}

/** 매칭 결과 상태. `review`는 사람이 확인해야 하는 경우. */
export const MATCH_STATUSES = ['auto', 'review', 'unmatched'] as const;
/** 매칭 상태 유니온. */
export type MatchStatus = (typeof MATCH_STATUSES)[number];

/** 본부 매칭 결과. */
export interface DivisionMatch {
  /** 추정된 본부명. 실패하면 null */
  division: string | null;
  /** 0~100 신뢰도 */
  score: number;
  /** 상태 */
  status: MatchStatus;
  /** 동점 후보가 여럿일 때의 전체 후보 목록 */
  candidates: string[];
}

/** 조직명 끝에 붙는 조직 단위 접미사. 어간 비교에서 제거한다. */
const ORG_SUFFIXES = ['본부', '부문', '사업부', '그룹', '팀', '파트', '실', 'office'];

/** 자동 확정으로 볼 최소 점수. 이 아래는 사람이 확인한다. */
const AUTO_THRESHOLD = 85;
/** 사용은 하되 확인을 권하는 최소 점수. 이 아래는 미매칭으로 본다. */
const REVIEW_THRESHOLD = 60;

/**
 * 조직명을 비교 가능한 형태로 정규화한다.
 *
 * 괄호와 공백을 제거하는 이유: 같은 본부가 시트마다 `광고사업 1본부` / `광고사업1본부` /
 * `광고사업 1본부(신설)`처럼 다르게 적혀 있어 원문 비교로는 매칭되지 않는다.
 * @param value 원본 조직명
 * @returns 정규화 값과 접미사를 제거한 어간
 */
export function normalizeOrgName(value: unknown): NormalizedOrgName {
  const cleaned = cleanText(value);
  if (cleaned === '') return { normalized: null, stem: null };

  const normalized = cleaned
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();

  if (normalized === '') return { normalized: null, stem: null };

  let stem = normalized;
  for (const suffix of ORG_SUFFIXES) {
    if (stem.length > suffix.length && stem.endsWith(suffix)) {
      stem = stem.slice(0, -suffix.length);
      break;
    }
  }

  return { normalized, stem: stem === '' ? null : stem };
}

/**
 * 후보 한 쌍의 점수를 계산한다.
 * @param source 명부 쪽 값 (본부 또는 사업부)
 * @param official `시트_내보내기`의 공식 본부명
 * @param isDivisionField source가 `본부` 열에서 온 값이면 true (사업부보다 우선)
 * @returns 0~100 점수
 */
function scorePair(source: unknown, official: string, isDivisionField: boolean): number {
  const a = normalizeOrgName(source);
  const b = normalizeOrgName(official);
  if (!a.normalized || !b.normalized) return 0;

  const rawSource = cleanText(source);
  if (rawSource === official) return 100;
  if (a.normalized === b.normalized) return isDivisionField ? 95 : 90;

  if (a.normalized.includes(b.normalized) || b.normalized.includes(a.normalized)) return 85;

  if (a.stem && b.stem) {
    if (a.stem === b.stem) return 80;
    if (a.stem.startsWith(b.stem) || b.stem.startsWith(a.stem)) {
      // 어간이 한쪽의 앞부분인 경우(경영관리 ↔ 경영). 두 글자 미만은 우연의 일치가 많아 제외한다.
      const shorter = Math.min(a.stem.length, b.stem.length);
      return shorter >= 2 ? 75 : 0;
    }
  }

  return 0;
}

/**
 * 조직 조합 하나를 공식 본부 목록과 매칭한다.
 *
 * 동점 후보가 둘 이상이면 자동 확정하지 않는 이유:
 * 임의로 하나를 고르면 **조용히 틀린 집계**가 나오고, 숫자가 틀렸다는 사실조차 드러나지 않는다.
 * 애매할 때는 사람에게 넘기는 편이 낫다 (`docs/05-org-mapping.md` §4.3).
 * @param org 명부의 조직 조합
 * @param officialDivisions `시트_내보내기` 기준 공식 본부 목록
 * @returns 추정 본부·점수·상태·후보 목록
 */
export function matchDivision(org: OrgPath, officialDivisions: string[]): DivisionMatch {
  const empty: DivisionMatch = { division: null, score: 0, status: 'unmatched', candidates: [] };
  if (officialDivisions.length === 0) return empty;

  let bestScore = 0;
  let bestCandidates: string[] = [];

  for (const official of officialDivisions) {
    const score = Math.max(
      scorePair(org.division, official, true),
      scorePair(org.businessUnit, official, false),
      // 부서명으로만 추정되는 경우는 신뢰도가 낮아 상한을 둔다.
      Math.min(scorePair(org.department, official, false), 50),
    );

    if (score === 0) continue;
    if (score > bestScore) {
      bestScore = score;
      bestCandidates = [official];
    } else if (score === bestScore) {
      bestCandidates.push(official);
    }
  }

  if (bestScore < REVIEW_THRESHOLD) return empty;

  const isTie = bestCandidates.length > 1;
  const status: MatchStatus = isTie || bestScore < AUTO_THRESHOLD ? 'review' : 'auto';

  return {
    division: bestCandidates[0] ?? null,
    score: bestScore,
    status,
    candidates: bestCandidates,
  };
}

/**
 * 집계·내보내기에서 사용할 최종 본부를 결정한다.
 *
 * 관리자가 입력한 확정값이 자동 추정보다 **항상** 우선한다.
 * @param confirmedDivision `_조직_본부매핑` 탭의 `확정본부` 열 값
 * @param match 자동 매칭 결과
 * @returns 본부명. 둘 다 없으면 `미지정`
 */
export function resolveDivision(confirmedDivision: unknown, match: DivisionMatch): string {
  const confirmed = cleanText(confirmedDivision);
  if (confirmed !== '') return confirmed;
  return match.division ?? '미지정';
}

/**
 * 조직 조합을 매핑 탭의 키 문자열로 만든다.
 *
 * 법인을 키에 포함하는 이유: 법인 간 본부명이 중복될 수 있어
 * 조직축만으로는 식별되지 않는다 (D-2).
 * @param org 조직 조합
 * @returns `법인|사업부|부서` 형태의 키
 */
export function buildOrgKey(org: OrgPath): string {
  return [
    cleanText(org.company, '-'),
    cleanText(org.businessUnit, '-'),
    cleanText(org.department, '-'),
  ].join('|');
}
