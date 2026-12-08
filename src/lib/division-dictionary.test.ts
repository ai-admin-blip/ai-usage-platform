import { describe, expect, it } from 'vitest';
import {
  buildDivisionDictionary,
  collectUnmappedOrgValues,
  resolveDivision,
  UNASSIGNED_DIVISION,
} from './division-dictionary';
import type { DivisionDictionaryRow } from './division-dictionary';

/** 실제 `_조직_본부매핑` 탭에서 가져온 축약 샘플. */
const ROWS: DivisionDictionaryRow[] = [
  {
    division: '경영본부',
    divisionAliases: ['재무본부', '윤리경영본부', '경영관리본부', '조직운영본부'],
    departments: [
      '재무기획실',
      '회계 1팀',
      '총무팀',
      'CEO Office팀',
      'IR팀',
      '크리에이터파트너십팀',
    ],
  },
  {
    division: '미래전략본부',
    divisionAliases: ['미래전략본부'],
    departments: ['미래전략 1팀', '미래전략 2팀'],
  },
  {
    division: '소셜엠씨',
    divisionAliases: ['소셜기획본부', '소셜제작본부'],
    departments: ['소셜기획본부 기획 2실', '소셜제작본부 디자인팀'],
  },
  {
    division: '광고사업 1본부',
    divisionAliases: ['광고사업 1본부'],
    departments: ['광고사업 1본부 1팀'],
  },
];

const DICTIONARY = buildDivisionDictionary(ROWS);

/**
 * 조회용 조직 정보를 만든다.
 * @param division 명부의 `본부` 값
 * @param department 명부의 `부서` 값
 * @returns 조회에 쓸 조직 정보
 */
function org(division: string, department: string) {
  return { division, department };
}

describe('buildDivisionDictionary', () => {
  it('공식 본부 목록을 기재 순서대로 담는다', () => {
    expect(DICTIONARY.divisions).toEqual([
      '경영본부',
      '미래전략본부',
      '소셜엠씨',
      '광고사업 1본부',
    ]);
  });

  it('공식 본부명 자체도 별칭으로 등록한다', () => {
    expect(resolveDivision(org('경영본부', ''), DICTIONARY).division).toBe('경영본부');
  });

  it('한 본부에 여러 별칭을 묶는다', () => {
    expect(resolveDivision(org('재무본부', ''), DICTIONARY).division).toBe('경영본부');
    expect(resolveDivision(org('조직운영본부', ''), DICTIONARY).division).toBe('경영본부');
    expect(resolveDivision(org('소셜제작본부', ''), DICTIONARY).division).toBe('소셜엠씨');
  });

  it('빈 본부명 행은 건너뛴다', () => {
    const dictionary = buildDivisionDictionary([
      { division: '  ', divisionAliases: ['무시됨'], departments: [] },
    ]);
    expect(dictionary.divisions).toEqual([]);
  });

  it('같은 값이 두 본부에 중복되면 먼저 나온 쪽을 채택하고 충돌로 보고한다', () => {
    const dictionary = buildDivisionDictionary([
      { division: 'A본부', divisionAliases: [], departments: ['공용팀'] },
      { division: 'B본부', divisionAliases: [], departments: ['공용팀'] },
    ]);
    expect(resolveDivision(org('', '공용팀'), dictionary).division).toBe('A본부');
    expect(dictionary.conflicts).toEqual([
      { value: '공용팀', kind: 'department', keptDivision: 'A본부', ignoredDivision: 'B본부' },
    ]);
  });

  it('정상 사전에는 충돌이 없다', () => {
    expect(DICTIONARY.conflicts).toEqual([]);
  });
});

describe('resolveDivision', () => {
  it('본부 값이 있으면 그것을 우선한다', () => {
    const result = resolveDivision(org('재무본부', '소셜기획본부 기획 2실'), DICTIONARY);
    expect(result).toEqual({ division: '경영본부', source: 'divisionAlias' });
  });

  it('본부가 비어 있으면 부서로 찾는다 (명부에 본부가 `-`인 행이 많다)', () => {
    const result = resolveDivision(org('-', 'CEO Office팀'), DICTIONARY);
    expect(result).toEqual({ division: '경영본부', source: 'department' });
  });

  it('본부 값이 사전에 없으면 부서로 넘어간다', () => {
    const result = resolveDivision(org('없는본부', '총무팀'), DICTIONARY);
    expect(result).toEqual({ division: '경영본부', source: 'department' });
  });

  it('공백·괄호 표기 차이를 흡수한다', () => {
    expect(resolveDivision(org('광고사업1본부', ''), DICTIONARY).division).toBe('광고사업 1본부');
    expect(resolveDivision(org('', '회계1팀'), DICTIONARY).division).toBe('경영본부');
  });

  it('둘 다 못 찾으면 미지정으로 분류한다', () => {
    const result = resolveDivision(org('-', '해외지사'), DICTIONARY);
    expect(result).toEqual({ division: UNASSIGNED_DIVISION, source: 'none' });
  });

  it('조직 값이 전부 비어 있어도 죽지 않는다', () => {
    expect(resolveDivision(org('', ''), DICTIONARY).division).toBe(UNASSIGNED_DIVISION);
    expect(resolveDivision(org('-', '-'), DICTIONARY).division).toBe(UNASSIGNED_DIVISION);
  });
});

describe('collectUnmappedOrgValues', () => {
  it('분류에 실패한 값만 인원수와 함께 모은다', () => {
    const people = [
      org('-', 'CEO Office팀'), // 매핑됨
      org('-', '해외지사'),
      org('-', '해외지사'),
      org('신규본부', '신규팀'),
    ];

    const result = collectUnmappedOrgValues(people, DICTIONARY);

    expect(result).toEqual([
      { value: '해외지사', kind: 'department', headcount: 2 },
      { value: '신규본부', kind: 'division', headcount: 1 },
    ]);
  });

  it('인원수가 많은 값이 앞에 온다', () => {
    const people = [org('-', 'X팀'), org('-', 'Y팀'), org('-', 'Y팀'), org('-', 'Y팀')];
    expect(collectUnmappedOrgValues(people, DICTIONARY)[0]).toEqual({
      value: 'Y팀',
      kind: 'department',
      headcount: 3,
    });
  });

  it('전부 매핑되면 빈 배열을 돌려준다', () => {
    expect(collectUnmappedOrgValues([org('재무본부', '')], DICTIONARY)).toEqual([]);
  });

  it('조직 값이 비어 있는 사람은 보고 대상에서 제외한다', () => {
    expect(collectUnmappedOrgValues([org('-', '-')], DICTIONARY)).toEqual([]);
  });
});

describe('직무로 본부 찾기', () => {
  const DICT = buildDivisionDictionary([
    { division: '경영본부', divisionAliases: [], departments: ['총무팀'], jobRoles: ['경영지원'] },
    { division: 'AI Labs', divisionAliases: [], departments: [], jobRoles: ['데이터사이언티스트'] },
  ]);

  it('본부·부서가 비어 있으면 직무로 찾는다', () => {
    // 명부에 본부·부서가 둘 다 `-`인 사람에게 남은 단서는 직무뿐이다.
    const result = resolveDivision(
      { division: '', department: '', jobRole: '데이터사이언티스트' },
      DICT,
    );

    expect(result).toEqual({ division: 'AI Labs', source: 'jobRole' });
  });

  it('부서가 있으면 부서를 먼저 쓴다', () => {
    /*
      직무는 가장 넓은 축이라 본부를 가리키는 힘이 약하다.
      더 정확한 단서가 있으면 그쪽이 이긴다.
    */
    const result = resolveDivision(
      { division: '', department: '총무팀', jobRole: '데이터사이언티스트' },
      DICT,
    );

    expect(result).toEqual({ division: '경영본부', source: 'department' });
  });

  it('직무 열이 없는 사전은 전처럼 동작한다', () => {
    // 시트에 `직무(매칭)` 그룹을 아직 안 넣은 상태에서도 깨지지 않아야 한다.
    const legacy = buildDivisionDictionary([
      { division: '경영본부', divisionAliases: [], departments: ['총무팀'] },
    ]);

    expect(resolveDivision({ division: '', department: '총무팀' }, legacy).division).toBe(
      '경영본부',
    );
  });

  it('셋 다 비면 미지정이다', () => {
    expect(resolveDivision({ division: '', department: '', jobRole: '' }, DICT).source).toBe(
      'none',
    );
  });
});
