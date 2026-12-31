import { LIMIT_REVIEW_THRESHOLD } from './usage-metrics';
import type { PersonUsage, ProductSpend } from '../types/usage';

/**
 * 개인 사용량 표의 필터·검색·합계 — **순수 함수만 둔다.**
 *
 * 화면에서 직접 `filter`를 쓰지 않고 여기로 모으는 이유: 합계 행의 "인원"이
 * **행 수가 아니라 고유 인원**이어야 하는데, 한 사람이 구독마다 한 행씩 나오기 때문에
 * 화면마다 따로 세면 금방 어긋난다. 그 규칙을 한곳에 못박는다.
 */

/** 표 필터 조건. */
export type PersonFilter = {
  /** 본부명. 빈 문자열이면 전체 */
  readonly division: string;
  /** 부서명. 빈 문자열이면 전체 */
  readonly department: string;
  /** 이름 또는 이메일 검색어 */
  readonly query: string;
  /**
   * 그 달에 사용 기록이 없는 좌석 보유자를 숨길지.
   *
   * 기본은 **보여주기**다. 선결제 구독은 안 써도 좌석 요금이 나가므로 그 행을 빼면
   * 표 합계가 대시보드 총액과 어긋난다. 숨기기는 "돈 내고 안 쓰는 좌석"을 솎아낼 때만 쓴다.
   */
  readonly hideUnused: boolean;
  /**
   * **검토 필요 이상**(한도의 80% 이상)만 남길지 (Q-43).
   *
   * 맞춤한도를 쓰는 구독에서만 뜻이 있다. 선결제 구독은 한도가 없어 전원이 걸러진다 —
   * 그래서 화면이 맞춤한도 탭에서만 이 필터를 보여준다.
   */
  readonly onlyReview: boolean;
  /**
   * 퇴사자 행도 보여줄지 (Q-110).
   *
   * 기본은 **가리기**다 — 관리 화면에서 조치할 수 없는 행을 매번 넘겨야 한다 (Q-60).
   * 다만 과거 달에는 그 사람의 사용 기록이 **실제로 있고**, 「그때 누가 얼마를 썼나」를
   * 되짚을 때는 퇴사 여부가 조건이 아니다. 가린 채로 두면 검색해도 안 나와
   * **데이터가 없는 것처럼** 보인다.
   *
   * 끄고 켜는 것이라 합계가 달라진다 — 화면이 「포함」인지 「제외」인지 적는다.
   */
  readonly includeResigned: boolean;
};

/** 비어 있는 필터. */
export const EMPTY_PERSON_FILTER: PersonFilter = {
  division: '',
  department: '',
  query: '',
  hideUnused: false,
  onlyReview: false,
  includeResigned: false,
};

/**
 * 검색어를 비교 가능한 형태로 맞춘다.
 *
 * 소문자로 낮추는 이유: 이메일은 대소문자를 구분하지 않고, 이름 검색에 영문이 섞인다
 * (`CEO Office`). 앞뒤 공백은 붙여넣기에서 흔히 섞인다.
 * @param value 원본 문자열
 * @returns 비교용 문자열
 */
function toSearchKey(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * 조건에 맞는 행만 남긴다.
 *
 * 검색을 이름·이메일 **양쪽**에 거는 이유: 총무팀은 이름으로 찾고, 로그·티켓에서 온
 * 문의는 이메일로 찾는다. 둘을 따로 두면 어느 칸에 넣어야 하는지 매번 헷갈린다.
 * @param people 개인 집계 행
 * @param filter 필터 조건
 * @returns 조건을 만족하는 행
 * @example
 * filterPeople(rows, { division: '경영본부', department: '', query: '김' });
 */
export function filterPeople(people: readonly PersonUsage[], filter: PersonFilter): PersonUsage[] {
  const query = toSearchKey(filter.query);

  return people.filter((person) => {
    /*
      퇴사자는 **기본으로 가린다.** 이미 나간 사람을 목록에 두면 관리자가
      조치할 수 없는 행을 매번 넘겨야 한다. 가린 인원 수는 화면이 따로 말해주므로
      금액이 조용히 사라지지는 않는다 (`countResigned`).
      값이 없으면 가리지 않는다 — **판정하지 못한 것과 퇴사가 같아지면 안 된다.**

      **다만 끌 수 있다** (Q-110). 과거 달에는 그 사람의 로우데이터가 실제로 있어,
      가린 채로 두면 이름으로 검색해도 안 나와 **기록이 없는 것처럼** 보인다.
      그때 묻는 질문은 "조치할 사람인가"가 아니라 "그 달에 누가 얼마를 썼나"다.
    */
    if (person.isResigned === true && !filter.includeResigned) return false;
    /*
      명부에서 못 찾은 행도 가린다. 이름이 없으면 누구의 사용인지 알 수 없어
      관리자가 할 수 있는 일이 없다. 가린 수는 화면이 따로 말해준다(`countUnmatched`) —
      명부를 채워야 한다는 신호가 사라지면 영영 안 채워진다.
    */
    if (person.isUnmatched === true) return false;
    return matchesConditions(person, filter, query);
  });
}

/**
 * 가리는 두 조건(퇴사자·명부 미매칭)을 **뺀** 나머지 조건에 맞는지 본다.
 *
 * 따로 떼어 둔 이유: 「왜 안 나오는지」를 말해주려면 **가려진 행 중에 조건에 맞는 것**을
 * 세야 하는데, 그 조건을 두 번 적으면 한쪽만 고치게 된다 (Q-67).
 * @param person 개인 집계 행
 * @param filter 필터 조건
 * @param query 이미 정규화된 검색어
 * @returns 나머지 조건을 모두 만족하면 true
 */
function matchesConditions(person: PersonUsage, filter: PersonFilter, query: string): boolean {
  if (filter.division !== '' && person.division !== filter.division) return false;
  if (filter.department !== '' && person.department !== filter.department) return false;
  // `isUnused`는 서버가 판정한다. 없으면(옛 응답·요청수 미제공 구독) 숨기지 않는다 —
  // 판정하지 못한 행을 숨기면 합계가 조용히 줄어든다.
  if (filter.hideUnused && person.isUnused === true) return false;
  // 한도를 알 수 없는 행(무제한·미배정)은 **검토 대상이 아니다.** 0으로 접어
  // 비율을 만들면 무제한인 사람이 초과로 보인다 (CLAUDE.md §9.8).
  if (filter.onlyReview && !isReviewTarget(person)) return false;
  if (query === '') return true;

  return toSearchKey(person.name).includes(query) || toSearchKey(person.email).includes(query);
}

/** 조건에는 맞지만 가려져 있는 행 수. */
export type HiddenMatches = {
  /** 퇴사자라 가려진 행 — 「퇴사자 포함」을 켜면 나온다 */
  readonly resigned: number;
  /** 명부에서 못 찾아 가려진 행 — 토글이 없다. 명부를 채우고 재집계해야 한다 */
  readonly unmatched: number;
};

/**
 * **조건에는 맞는데 가려진** 행을 센다 (Q-112).
 *
 * 왜 필요한가: 퇴사자·미매칭은 조용히 빠지므로, 이름으로 검색했는데 아무것도 안 나오면
 * **기록 자체가 없는 것처럼** 보인다. 실제로 그렇게 신고됐다 — 7·8월 사용 기록이
 * 분명히 있는 퇴사자를 찾을 방법이 화면에 없었다.
 *
 * 미매칭을 **먼저** 세는 이유: 그 행은 토글이 없어 「퇴사자 포함」을 켜도 안 나온다.
 * 둘 다인 행을 퇴사자로 세면 **켜도 안 나오는 것을 켜 보라고** 하게 된다.
 * @param people 개인 집계 행 (필터 전)
 * @param filter 현재 필터 조건
 * @returns 가려진 행 수
 * @example
 * countHiddenMatches(rows, { ...EMPTY_PERSON_FILTER, query: '유연' });
 */
export function countHiddenMatches(
  people: readonly PersonUsage[],
  filter: PersonFilter,
): HiddenMatches {
  const query = toSearchKey(filter.query);
  let resigned = 0;
  let unmatched = 0;

  for (const person of people) {
    if (!matchesConditions(person, filter, query)) continue;
    if (person.isUnmatched === true) unmatched += 1;
    else if (person.isResigned === true && !filter.includeResigned) resigned += 1;
  }

  return { resigned, unmatched };
}

/** 필터 결과 합계. */
export type PersonTotals = {
  /** 고유 인원 수 (행 수가 아니다) */
  readonly headcount: number;
  /** 사용액 합계 (USD) */
  readonly totalSpendUsd: number;
  /** 행 수 — 한 사람이 구독마다 한 행씩 나온다 */
  readonly rowCount: number;
};

/**
 * 필터 결과의 인원과 총액을 센다.
 *
 * **인원은 고유 이메일로 센다.** 한 사람이 Claude와 ChatGPT를 함께 쓰면 두 행으로
 * 나오는데, 행 수를 인원으로 쓰면 실제보다 많게 보고된다.
 * @param people 필터를 거친 행
 * @returns 인원·총액·행 수
 */
export function summarizePeople(people: readonly PersonUsage[]): PersonTotals {
  const emails = new Set<string>();
  let totalSpendUsd = 0;

  for (const person of people) {
    emails.add(person.email);
    totalSpendUsd += person.spendUsd;
  }

  return { headcount: emails.size, totalSpendUsd, rowCount: people.length };
}

/**
 * 드롭다운에 쓸 본부 목록을 뽑는다. (가나다순)
 * @param people 개인 집계 행
 * @returns 중복을 제거한 본부명 배열
 */
export function listDivisions(people: readonly PersonUsage[]): string[] {
  const divisions = new Set<string>();
  for (const person of people) {
    if (person.division !== '') divisions.add(person.division);
  }
  return [...divisions].sort((a, b) => a.localeCompare(b, 'ko'));
}

/**
 * 드롭다운에 쓸 부서 목록을 뽑는다.
 *
 * 본부가 선택돼 있으면 **그 본부의 부서만** 돌려주는 이유: 전사 부서를 모두 보여주면
 * 선택해도 결과가 0건인 조합이 생겨, 사용자가 필터가 고장난 것으로 받아들인다.
 * @param people 개인 집계 행
 * @param division 선택된 본부. 빈 문자열이면 전체
 * @returns 중복을 제거한 부서명 배열 (가나다순)
 */
export function listDepartments(people: readonly PersonUsage[], division: string): string[] {
  const departments = new Set<string>();
  for (const person of people) {
    if (division !== '' && person.division !== division) continue;
    if (person.department !== '') departments.add(person.department);
  }
  return [...departments].sort((a, b) => a.localeCompare(b, 'ko'));
}

/** 제품 비중 한 칸. */
export type ProductShare = {
  /** 제품 식별자 */
  readonly key: keyof ProductSpend;
  /** 표 머리글에 쓸 이름 */
  readonly label: string;
  /** 비중. 사용액이 0이면 null */
  readonly share: number | null;
};

/** 제품 열 순서와 이름. 예시 이미지의 순서를 따른다. */
const PRODUCT_COLUMNS: readonly { key: keyof ProductSpend; label: string }[] = [
  { key: 'Chat', label: 'Chat' },
  { key: 'Cowork', label: 'Cowork' },
  { key: 'ClaudeCode', label: 'Code' },
  { key: 'ClaudeDesign', label: 'Design' },
  { key: 'Other', label: '기타' },
];

/** 표 머리글에 쓸 제품 열 정의. */
export const PRODUCT_COLUMN_DEFS = PRODUCT_COLUMNS;

/**
 * 한 사람의 제품별 비중을 계산한다.
 *
 * 분모를 `spendUsd`가 아니라 **제품 금액의 합**으로 쓰는 이유: 둘이 어긋날 수 있다.
 * 제품 분류에 없는 값이 생기면 `기타`로 가지만, 집계 시점이 다르면 총액과 미세하게
 * 달라질 수 있다. 비중의 합이 100%가 되는 쪽을 택한다.
 * @param products 제품별 금액
 * @param requests 제품별 요청수. 금액이 전부 0일 때만 쓴다
 * @returns 열 순서대로의 비중. 합이 0이면 전부 null
 */
export function calculateProductShares(
  products: ProductSpend,
  requests?: ProductSpend,
): ProductShare[] {
  const spendTotal = PRODUCT_COLUMNS.reduce((sum, column) => sum + products[column.key], 0);

  /*
    금액 비중이 전부 0이면 **요청수로 재다** (Q-22가 차트에 쓴 규칙).
    선결제 구독은 좌석 요금이 곧 비용이라 제품별 금액이 전부 0이고 (Q-20),
    금액만 보면 비중 칸이 **통째로 `—`가 된다** — 쓴 기록은 분명히 있는데도.
    요청수로 재면 제품 편중은 그대로 읽힌다.

    비율대로 금액을 배분하지 **않는다** — 그러면 청구서에 없는 숫자가 생긴다.
    기준을 바로 전환하지 않고 금액을 먼저 보는 이유는, 후결제 구독에서는 금액이
    더 직접적인 지표이기 때문이다.
  */
  const basis = spendTotal > 0 || requests === undefined ? products : requests;
  const total = PRODUCT_COLUMNS.reduce((sum, column) => sum + basis[column.key], 0);

  return PRODUCT_COLUMNS.map((column) => ({
    key: column.key,
    label: column.label,
    share: total > 0 ? basis[column.key] / total : null,
  }));
}

/**
 * 제품 비중을 **무엇으로** 재고 있는지 알려준다.
 *
 * 화면이 기준을 밝혀야 하는 이유: 같은 표에서 어떤 행은 금액 비율이고 어떤
 * 행은 요청수 비율이면, 밝히지 않을 때 두 숫자를 같은 뜻으로 읽게 된다.
 * @param products 제품별 금액
 * @param requests 제품별 요청수
 * @returns `spend` 또는 `requests`. 둘 다 0이면 `none`
 */
export function resolveShareBasis(
  products: ProductSpend,
  requests?: ProductSpend,
): 'spend' | 'requests' | 'none' {
  const spendTotal = PRODUCT_COLUMNS.reduce((sum, column) => sum + products[column.key], 0);
  if (spendTotal > 0) return 'spend';
  if (requests === undefined) return 'none';

  const requestTotal = PRODUCT_COLUMNS.reduce((sum, column) => sum + requests[column.key], 0);
  return requestTotal > 0 ? 'requests' : 'none';
}

/**
 * **검토 필요 이상**인 행인지. 한도의 80% 이상을 쓴 사람이다 (Q-43).
 *
 * `limitUsd`가 `null`이면 false인 이유: 그건 "한도 0"이 아니라 **무제한·미배정**이다.
 * 0으로 접어 비율을 만들면 무제한인 사람이 전부 초과로 보인다.
 * @param person 개인 집계 행
 * @returns 검토 필요 이상이면 true
 * @example
 * isReviewTarget({ spendUsd: 45, limitUsd: 50, ... }); // true (90%)
 */
export function isReviewTarget(person: PersonUsage): boolean {
  if (person.limitUsd === null || !(person.limitUsd > 0)) return false;
  return person.spendUsd / person.limitUsd >= LIMIT_REVIEW_THRESHOLD;
}

/**
 * 퇴사자라 화면에서 가려진 행의 수를 센다.
 *
 * 세서 보여주는 이유: 가리기만 하면 합계가 대시보드 총액과 어긋나는데
 * 그 이유가 화면 어디에도 없다. 숫자가 안 맞는 것은 괜찮으나
 * **왜 안 맞는지 모르는 것**은 괜찮지 않다.
 * @param people 서버가 준 전체 행
 * @returns 퇴사자 행 수
 */
export function countResigned(people: readonly PersonUsage[]): number {
  return people.filter((person) => person.isResigned === true).length;
}

/**
 * 명부에서 못 찾아 가려진 행의 수를 센다.
 * @param people 서버가 준 전체 행
 * @returns 미매칭 행 수
 */
export function countUnmatched(people: readonly PersonUsage[]): number {
  return people.filter((person) => person.isUnmatched === true).length;
}
