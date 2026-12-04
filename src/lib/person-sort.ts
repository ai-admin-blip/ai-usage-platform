import type { PersonUsage } from '../types/usage';

/**
 * 개인 사용량 표의 정렬 — **순수 함수만 둔다.**
 *
 * 화면에서 직접 `sort()`를 쓰지 않는 이유: `Array.prototype.sort`는 **원본을 바꾼다.**
 * 조회 결과를 그대로 정렬하면 필터를 풀었을 때 순서가 되돌아오지 않는다.
 * 또 "값을 알 수 없는 행"(한도 미상)을 어디에 둘지 규칙이 화면마다 갈리면 안 된다.
 */

/** 정렬 기준. */
export const SORT_KEYS = [
  'department',
  'name',
  'position',
  'subscriptionKey',
  'limitUsd',
  'spendUsd',
  'limitRatio',
  'changeRatio',
] as const;

/** 정렬 기준 유니온. */
export type SortKey = (typeof SORT_KEYS)[number];

/** 정렬 방향. */
export type SortDirection = 'asc' | 'desc';

/** 정렬 상태. */
export type SortState = {
  /** 정렬 기준 */
  readonly key: SortKey;
  /** 정렬 방향 */
  readonly direction: SortDirection;
};

/** 기본 정렬 — 사용금액 내림차순 (예시 이미지의 "순위별로"). */
export const DEFAULT_SORT: SortState = { key: 'spendUsd', direction: 'desc' };

/**
 * 맞춤한도 열에 딸린 정렬 기준.
 *
 * 선결제 구독은 한도가 없어 이 두 열을 **그리지 않는다.** 그런데 정렬 상태는 탭과 따로
 * 남으므로, 열이 사라진 뒤에도 그 기준으로 줄 세워진 표가 보일 수 있다. 화면이 그걸
 * 되돌리려면 "어떤 기준이 한도 열에 속하는지"를 알아야 하고, 그 사실은 여기에 둔다.
 */
export const LIMIT_SORT_KEYS: ReadonlySet<SortKey> = new Set<SortKey>(['limitUsd', 'limitRatio']);

/** 기준별로 숫자 정렬인지. 문자열은 가나다순, 숫자는 크기순으로 비교한다. */
const NUMERIC_KEYS: ReadonlySet<SortKey> = new Set<SortKey>([
  'limitUsd',
  'spendUsd',
  'limitRatio',
  'changeRatio',
]);

/**
 * 한도 대비율을 구한다.
 *
 * 한도를 알 수 없거나(`null`) 0이면 `null`이다. 0으로 두면 **한도를 하나도 안 쓴 사람**과
 * **한도를 알 수 없는 사람**이 같은 자리에 섞인다.
 * @param person 개인 집계 행
 * @returns 한도 대비율. 계산할 수 없으면 null
 */
function toLimitRatio(person: PersonUsage): number | null {
  if (person.limitUsd === null || person.limitUsd <= 0) return null;
  return person.spendUsd / person.limitUsd;
}

/**
 * 전월 대비 증감률을 구한다.
 *
 * 전월이 0이면 `null`이다(신규). 0으로 두면 **변화가 없는 사람**과 **처음 쓰는 사람**이
 * 섞인다.
 * @param person 개인 집계 행
 * @returns 증감률. 계산할 수 없으면 null
 */
function toChangeRatio(person: PersonUsage): number | null {
  const previous = person.previousSpendUsd ?? 0;
  if (previous <= 0) return null;
  return (person.spendUsd - previous) / previous;
}

/**
 * 정렬에 쓸 값을 꺼낸다.
 * @param person 개인 집계 행
 * @param key 정렬 기준
 * @returns 비교할 값. 알 수 없으면 null
 */
function readSortValue(person: PersonUsage, key: SortKey): string | number | null {
  if (key === 'limitRatio') return toLimitRatio(person);
  if (key === 'changeRatio') return toChangeRatio(person);
  if (key === 'limitUsd') return person.limitUsd;
  if (key === 'spendUsd') return person.spendUsd;
  if (key === 'department') return person.department;
  if (key === 'name') return person.name;
  if (key === 'position') return person.position;
  return person.subscriptionKey;
}

/**
 * 개인 사용량 행을 정렬한다. **원본을 바꾸지 않는다.**
 *
 * 값을 알 수 없는 행(`null`)을 **방향과 무관하게 항상 뒤로** 보내는 이유:
 * 오름차순에서 맨 앞에 "미상"이 몰리면 정렬을 눌렀는데 아무 정보도 안 보인다.
 * 사용자가 정렬로 찾는 것은 양 끝의 **실제 값**이지 빈 칸이 아니다.
 *
 * 2차 기준으로 사용금액을 쓰는 이유: 직급·부서처럼 같은 값이 많은 열로 정렬하면
 * 그 안의 순서가 들쭉날쭉해 보인다. 동점은 금액 큰 쪽을 위로 둔다.
 * @param people 개인 집계 행
 * @param sort 정렬 상태
 * @returns 정렬된 새 배열
 * @example
 * sortPeople(rows, { key: 'position', direction: 'asc' });
 */
export function sortPeople(
  people: readonly PersonUsage[],
  sort: SortState = DEFAULT_SORT,
): PersonUsage[] {
  const isNumeric = NUMERIC_KEYS.has(sort.key);
  const factor = sort.direction === 'asc' ? 1 : -1;

  return [...people].sort((left, right) => {
    const a = readSortValue(left, sort.key);
    const b = readSortValue(right, sort.key);

    // 값을 알 수 없는 행은 방향과 무관하게 뒤로.
    if (a === null && b === null) return right.spendUsd - left.spendUsd;
    if (a === null) return 1;
    if (b === null) return -1;

    const compared = isNumeric ? Number(a) - Number(b) : String(a).localeCompare(String(b), 'ko');

    if (compared !== 0) return compared * factor;
    // 동점은 금액 큰 쪽을 위로. 방향을 곱하지 않아 2차 기준이 뒤집히지 않는다.
    return right.spendUsd - left.spendUsd;
  });
}

/**
 * 같은 열을 다시 누르면 방향을 뒤집고, 다른 열이면 그 열의 기본 방향으로 바꾼다.
 *
 * 숫자 열의 기본을 **내림차순**으로 두는 이유: 금액·사용률은 "많이 쓴 쪽"을 먼저 보려고
 * 누른다. 반대로 이름·부서는 가나다순이 자연스럽다.
 * @param current 현재 정렬 상태
 * @param key 사용자가 누른 열
 * @returns 다음 정렬 상태
 */
export function toggleSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) {
    return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  }
  return { key, direction: NUMERIC_KEYS.has(key) ? 'desc' : 'asc' };
}
