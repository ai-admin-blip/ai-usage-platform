import { describe, expect, it } from 'vitest';
import {
  calculateProductShares,
  countHiddenMatches,
  countResigned,
  countUnmatched,
  resolveShareBasis,
  EMPTY_PERSON_FILTER,
  filterPeople,
  listDepartments,
  listDivisions,
  PRODUCT_COLUMN_DEFS,
  summarizePeople,
} from './person-filter';
import type { PersonUsage, ProductSpend } from '../types/usage';

/**
 * 테스트용 개인 집계 행을 만든다.
 * @param overrides 덮어쓸 필드
 * @returns 개인 집계 행
 */
function person(overrides: Partial<PersonUsage>): PersonUsage {
  return {
    month: '2026-11',
    subscriptionKey: 'claude-ent',
    email: 'a@thesmc.co.kr',
    name: '홍길동',
    position: 'P',
    company: '더에스엠씨',
    division: '경영본부',
    department: '총무팀',
    spendUsd: 100,
    limitUsd: 50,
    requests: 10,
    products: { Chat: 100, ClaudeCode: 0, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    ...overrides,
  };
}

const PEOPLE: PersonUsage[] = [
  person({ email: 'a@thesmc.co.kr', name: '소현진', division: '경영본부', department: '총무팀' }),
  person({
    email: 'b@thesmc.co.kr',
    name: '윤지호B',
    division: '미래전략본부',
    department: '미래전략 1팀',
    spendUsd: 2629.3,
  }),
  person({
    email: 'c@thesmc.co.kr',
    name: '김웅지',
    division: '미래전략본부',
    department: '미래전략 2팀',
    spendUsd: 2231.92,
  }),
];

describe('filterPeople', () => {
  it('빈 필터는 전부 돌려준다', () => {
    expect(filterPeople(PEOPLE, EMPTY_PERSON_FILTER)).toHaveLength(3);
  });

  describe('명부 미매칭', () => {
    it('명부에서 못 찾은 행은 가린다', () => {
      const rows = [...PEOPLE, person({ email: 'who@other.com', isUnmatched: true })];

      expect(filterPeople(rows, EMPTY_PERSON_FILTER)).toHaveLength(3);
      expect(countUnmatched(rows)).toBe(1);
    });

    it('공유 계정은 가리지 않는다', () => {
      // Q-1: 매칭이 깨진 게 아니라 여럿이 한 계정을 써서 배분하지 않은 것이다.
      // 가리면 ChatGPT Enterprise 금액이 통째로 사라진다.
      const rows = [person({ email: '공용:team01@thesmc.co.kr', name: '공용 team01 (3명)' })];

      expect(filterPeople(rows, EMPTY_PERSON_FILTER)).toHaveLength(1);
    });
  });

  describe('퇴사자', () => {
    it('기본으로 가린다', () => {
      // 이미 나간 사람은 관리자가 조치할 수 있는 대상이 아니다.
      const rows = [...PEOPLE, person({ email: 'gone@thesmc.co.kr', isResigned: true })];

      expect(filterPeople(rows, EMPTY_PERSON_FILTER)).toHaveLength(3);
    });

    it('`퇴사자 포함`을 켜면 보여준다', () => {
      // Q-110: 과거 달에는 그 사람의 로우데이터가 실제로 있다. 가린 채로 두면
      // 이름으로 검색해도 안 나와 **기록이 없는 것처럼** 보인다.
      const rows = [...PEOPLE, person({ email: 'gone@thesmc.co.kr', isResigned: true })];

      expect(filterPeople(rows, { ...EMPTY_PERSON_FILTER, includeResigned: true })).toHaveLength(4);
    });

    it('포함을 켜도 다른 조건은 그대로 건다', () => {
      // 「포함」은 퇴사 여부만 푼다 — 검색어·본부까지 풀면 필터가 통째로 느슨해진다.
      const rows = [
        ...PEOPLE,
        person({ email: 'gone@thesmc.co.kr', name: '박퇴사', isResigned: true }),
      ];
      const result = filterPeople(rows, {
        ...EMPTY_PERSON_FILTER,
        includeResigned: true,
        query: '박퇴사',
      });

      expect(result).toHaveLength(1);
      expect(result[0]?.email).toBe('gone@thesmc.co.kr');
    });

    it('명부 미매칭은 포함을 켜도 계속 가린다', () => {
      // 이름이 없으면 누구의 사용인지 알 수 없어 보여줄 것이 없다 — 다른 축이다.
      const rows = [person({ email: 'who@other.com', isUnmatched: true })];

      expect(filterPeople(rows, { ...EMPTY_PERSON_FILTER, includeResigned: true })).toHaveLength(0);
    });

    it('값이 없으면 가리지 않는다', () => {
      // **판정하지 못한 것**과 퇴사가 같아지면 멀정한 사람이 사라진다.
      const rows = [person({ email: 'unknown@thesmc.co.kr' })];

      expect(filterPeople(rows, EMPTY_PERSON_FILTER)).toHaveLength(1);
    });

    it('가린 인원 수를 센다', () => {
      // 가리기만 하면 합계가 왜 안 맞는지 화면에 단서가 없다.
      const rows = [
        ...PEOPLE,
        person({ email: 'gone1@thesmc.co.kr', isResigned: true }),
        person({ email: 'gone2@thesmc.co.kr', isResigned: true }),
      ];

      expect(countResigned(rows)).toBe(2);
    });
  });

  it('본부로 거른다', () => {
    const result = filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, division: '미래전략본부' });
    expect(result.map((p) => p.name)).toEqual(['윤지호B', '김웅지']);
  });

  it('부서로 거른다', () => {
    const result = filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, department: '미래전략 1팀' });
    expect(result.map((p) => p.name)).toEqual(['윤지호B']);
  });

  it('본부와 부서를 함께 적용한다', () => {
    const result = filterPeople(PEOPLE, {
      ...EMPTY_PERSON_FILTER,
      division: '미래전략본부',
      department: '미래전략 2팀',
    });
    expect(result.map((p) => p.name)).toEqual(['김웅지']);
  });

  describe('미사용 좌석 숨기기', () => {
    const SEATS: PersonUsage[] = [
      person({ email: 'used@thesmc.co.kr', name: '쓴사람', requests: 120 }),
      person({ email: 'idle@thesmc.co.kr', name: '안쓴사람', requests: 0, isUnused: true }),
      // 요청수를 제공하지 않는 구독은 서버가 판정하지 않아 `isUnused`가 없다 (Q-25).
      person({ email: 'gpt@thesmc.co.kr', name: '판정불가', requests: 0 }),
    ];

    it('기본값은 전부 보여준다', () => {
      // 선결제는 안 써도 좌석 요금이 나간다. 기본으로 숨기면 표 합계가 총액과 어긋난다.
      const result = filterPeople(SEATS, EMPTY_PERSON_FILTER);
      expect(result).toHaveLength(3);
    });

    it('켜면 서버가 미사용으로 판정한 행만 숨긴다', () => {
      const result = filterPeople(SEATS, { ...EMPTY_PERSON_FILTER, hideUnused: true });
      expect(result.map((p) => p.name)).toEqual(['쓴사람', '판정불가']);
    });

    it('판정하지 못한 행은 숨기지 않는다', () => {
      // 요청수가 0이어도 `isUnused`가 없으면 "안 썼다"가 아니라 "알 수 없다"이다.
      // 숨기면 합계가 조용히 줄어든다.
      const result = filterPeople(SEATS, { ...EMPTY_PERSON_FILTER, hideUnused: true });
      expect(result.map((p) => p.email)).toContain('gpt@thesmc.co.kr');
    });
  });

  describe('검토 필요 80% 이상만 (Q-43)', () => {
    const LIMITS: PersonUsage[] = [
      person({ email: 'low@x.kr', name: '여유', spendUsd: 20, limitUsd: 50 }),
      person({ email: 'edge@x.kr', name: '정확히80', spendUsd: 40, limitUsd: 50 }),
      person({ email: 'over@x.kr', name: '초과', spendUsd: 75, limitUsd: 50 }),
      person({ email: 'unlimited@x.kr', name: '무제한', spendUsd: 9999, limitUsd: null }),
    ];

    it('기본값은 전부 보여준다', () => {
      expect(filterPeople(LIMITS, EMPTY_PERSON_FILTER)).toHaveLength(4);
    });

    it('켜면 80% 이상과 초과만 남는다', () => {
      const result = filterPeople(LIMITS, { ...EMPTY_PERSON_FILTER, onlyReview: true });
      expect(result.map((p) => p.name)).toEqual(['정확히80', '초과']);
    });

    it('무제한은 걸러진다', () => {
      // 한도를 0으로 접어 비율을 만들면 무제한인 사람이 전부 초과로 보인다.
      const result = filterPeople(LIMITS, { ...EMPTY_PERSON_FILTER, onlyReview: true });
      expect(result.map((p) => p.email)).not.toContain('unlimited@x.kr');
    });
  });

  describe('검색', () => {
    it('이름 일부로 찾는다', () => {
      expect(filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: '김' })).toHaveLength(1);
    });

    it('이메일 일부로도 찾는다', () => {
      // 총무팀은 이름으로, 티켓에서 온 문의는 이메일로 찾는다. 칸을 나누면 헷갈린다.
      const result = filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: 'b@thesmc' });
      expect(result.map((p) => p.name)).toEqual(['윤지호B']);
    });

    it('대소문자를 가리지 않는다', () => {
      expect(
        filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: 'B@THESMC.CO.KR' }),
      ).toHaveLength(1);
      expect(filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: '윤지호b' })).toHaveLength(1);
    });

    it('앞뒤 공백을 무시한다 (붙여넣기 대비)', () => {
      expect(filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: '  김웅지  ' })).toHaveLength(1);
    });

    it('공백만 입력하면 전부 돌려준다', () => {
      expect(filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: '   ' })).toHaveLength(3);
    });

    it('맞는 것이 없으면 빈 배열이다', () => {
      expect(filterPeople(PEOPLE, { ...EMPTY_PERSON_FILTER, query: '없는사람' })).toEqual([]);
    });
  });
});

describe('summarizePeople', () => {
  it('인원은 고유 이메일로 센다 (행 수가 아니다)', () => {
    // 한 사람이 Claude와 ChatGPT를 함께 쓰면 두 행으로 나온다.
    // 행 수를 인원으로 쓰면 실제보다 많게 보고된다.
    const rows = [
      person({ email: 'a@x.com', subscriptionKey: 'claude-ent', spendUsd: 100 }),
      person({ email: 'a@x.com', subscriptionKey: 'chatgpt-ent', spendUsd: 50 }),
      person({ email: 'b@x.com', spendUsd: 30 }),
    ];

    expect(summarizePeople(rows)).toEqual({
      headcount: 2,
      totalSpendUsd: 180,
      rowCount: 3,
    });
  });

  it('빈 배열은 0이다', () => {
    expect(summarizePeople([])).toEqual({ headcount: 0, totalSpendUsd: 0, rowCount: 0 });
  });
});

describe('listDivisions', () => {
  it('중복을 제거하고 가나다순으로 돌려준다', () => {
    expect(listDivisions(PEOPLE)).toEqual(['경영본부', '미래전략본부']);
  });

  it('빈 본부명은 제외한다', () => {
    expect(listDivisions([person({ division: '' })])).toEqual([]);
  });
});

describe('listDepartments', () => {
  it('본부를 고르면 그 본부의 부서만 돌려준다', () => {
    // 전사 부서를 모두 보여주면 결과가 0건인 조합이 생겨 필터가 고장난 것처럼 보인다.
    expect(listDepartments(PEOPLE, '미래전략본부')).toEqual(['미래전략 1팀', '미래전략 2팀']);
  });

  it('본부를 비우면 전체 부서를 돌려준다', () => {
    expect(listDepartments(PEOPLE, '')).toEqual(['미래전략 1팀', '미래전략 2팀', '총무팀']);
  });

  it('빈 부서명은 제외한다', () => {
    expect(listDepartments([person({ department: '' })], '')).toEqual([]);
  });
});

describe('calculateProductShares', () => {
  it('열 순서가 예시 이미지와 같다', () => {
    expect(PRODUCT_COLUMN_DEFS.map((column) => column.label)).toEqual([
      'Chat',
      'Cowork',
      'Code',
      'Design',
      '기타',
    ]);
  });

  it('비중을 계산하고 합이 1이 된다', () => {
    const products: ProductSpend = {
      Chat: 16,
      Cowork: 57,
      ClaudeCode: 4,
      ClaudeDesign: 23,
      Other: 0,
    };
    const shares = calculateProductShares(products);

    expect(shares.map((slice) => slice.label)).toEqual([
      'Chat',
      'Cowork',
      'Code',
      'Design',
      '기타',
    ]);
    expect(shares[0]?.share).toBeCloseTo(0.16);
    expect(shares.reduce((sum, slice) => sum + (slice.share ?? 0), 0)).toBeCloseTo(1);
  });

  it('전부 0이면 비중은 null이다 (0%가 아니다)', () => {
    // 0%로 찍으면 "안 썼다"와 "계산할 수 없다"가 구분되지 않는다.
    const shares = calculateProductShares({
      Chat: 0,
      ClaudeCode: 0,
      ClaudeDesign: 0,
      Cowork: 0,
      Other: 0,
    });
    expect(shares.every((slice) => slice.share === null)).toBe(true);
  });

  it('한 제품에 몰려 있으면 100%다', () => {
    const shares = calculateProductShares({
      Chat: 0,
      ClaudeCode: 500,
      ClaudeDesign: 0,
      Cowork: 0,
      Other: 0,
    });
    expect(shares.find((slice) => slice.label === 'Code')?.share).toBe(1);
    expect(shares.find((slice) => slice.label === 'Chat')?.share).toBe(0);
  });
});

describe('제품 비중의 기준', () => {
  const ZERO_SPEND = { Chat: 0, ClaudeCode: 0, ClaudeDesign: 0, Cowork: 0, Other: 0 };

  it('금액이 있으면 금액으로 재다', () => {
    const shares = calculateProductShares(
      { Chat: 75, ClaudeCode: 25, ClaudeDesign: 0, Cowork: 0, Other: 0 },
      { Chat: 1, ClaudeCode: 99, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    );

    expect(shares[0]?.share).toBeCloseTo(0.75);
  });

  it('금액이 전부 0이면 요청수로 재다', () => {
    // 선결제는 제품별 금액이 없다 (Q-20). 금액만 보면 비중 칸이 통째로 비어
    // 쓴 기록이 분명히 있는데도 "안 썼다"처럼 보인다 (Q-22).
    const shares = calculateProductShares(ZERO_SPEND, {
      Chat: 20,
      ClaudeCode: 80,
      ClaudeDesign: 0,
      Cowork: 0,
      Other: 0,
    });

    // 열 순서는 Chat · Cowork · Code · Design · 기타라 Code는 세 번째다.
    expect(shares[2]?.share).toBeCloseTo(0.8);
    expect(resolveShareBasis(ZERO_SPEND, { ...ZERO_SPEND, ClaudeCode: 80 })).toBe('requests');
  });

  it('둘 다 0이면 비워 둔다', () => {
    // 0%로 찍으면 "안 썼다"와 "모른다"가 같아 보인다.
    const shares = calculateProductShares(ZERO_SPEND, ZERO_SPEND);

    expect(shares.every((slice) => slice.share === null)).toBe(true);
    expect(resolveShareBasis(ZERO_SPEND, ZERO_SPEND)).toBe('none');
  });

  it('요청수가 없는 응답은 전처럼 금액만 본다', () => {
    // 옥 집계 행에는 제품별 요청수 칸이 없다. 없는 것을 0으로 읽어
    // 기준을 바꾸면 이전 화면과 숫자가 달라진다.
    expect(resolveShareBasis(ZERO_SPEND)).toBe('none');
  });
});

describe('countHiddenMatches — 왜 안 나오는지 (Q-112)', () => {
  const HIDDEN: PersonUsage[] = [
    person({ email: 'yya@thesmc.co.kr', name: '유연아', isResigned: true }),
    person({ email: 'ghost@thesmc.co.kr', name: '(명부 없음)', isUnmatched: true }),
    person({ email: 'kim@thesmc.co.kr', name: '김하나' }),
  ];

  it('검색어에 맞지만 가려진 퇴사자를 센다', () => {
    // 이 숫자가 없으면 빈 화면이 「기록이 없다」로 읽힌다 — 실제로 그렇게 신고됐다.
    expect(countHiddenMatches(HIDDEN, { ...EMPTY_PERSON_FILTER, query: '유연' })).toEqual({
      resigned: 1,
      unmatched: 0,
    });
  });

  it('「퇴사자 포함」을 켜면 더 이상 가려진 것이 아니다', () => {
    expect(
      countHiddenMatches(HIDDEN, {
        ...EMPTY_PERSON_FILTER,
        query: '유연',
        includeResigned: true,
      }).resigned,
    ).toBe(0);
  });

  it('미매칭은 토글을 켜도 가려진 채로 센다', () => {
    // 그 행에는 토글이 없다. 켜 보라고 안내하면 **켜도 안 나오는 것**을 켜게 한다.
    expect(
      countHiddenMatches(HIDDEN, {
        ...EMPTY_PERSON_FILTER,
        query: '명부',
        includeResigned: true,
      }),
    ).toEqual({ resigned: 0, unmatched: 1 });
  });

  it('보이는 행은 세지 않는다', () => {
    expect(countHiddenMatches(HIDDEN, { ...EMPTY_PERSON_FILTER, query: '김하나' })).toEqual({
      resigned: 0,
      unmatched: 0,
    });
  });

  it('나머지 필터 조건도 그대로 건다', () => {
    // 가려진 행이라도 **다른 본부**면 그 화면의 답이 아니다.
    expect(
      countHiddenMatches(HIDDEN, { ...EMPTY_PERSON_FILTER, division: '미래전략본부' }).resigned,
    ).toBe(0);
  });

  it('둘 다인 행은 미매칭으로 센다', () => {
    const both = [person({ name: '(명부 없음)', isResigned: true, isUnmatched: true })];

    expect(countHiddenMatches(both, EMPTY_PERSON_FILTER)).toEqual({ resigned: 0, unmatched: 1 });
  });
});
