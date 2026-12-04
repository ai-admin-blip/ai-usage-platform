import type { SpendLimit } from '../types/domain';

/**
 * 사용량 지표 계산 — **이 파일이 기준이다.**
 *
 * 대시보드·내보내기·GAS 집계가 모두 같은 정의를 쓰도록 계산을 한곳에 모은다.
 * 지표 정의가 흔들리면 차트를 다시 만들어야 하므로(로드맵 스텝 6을 7보다 앞에 둔 이유)
 * 경계값까지 여기서 못박는다.
 *
 * **`null`의 의미는 "계산할 수 없음"이다. 0이 아니다.**
 * 분모가 0이거나 한도가 무제한·미배정이면 비율에 의미가 없다. 그때 0을 돌려주면
 * 화면에 "0%"로 찍혀 **한도를 다 쓴 것과 구분되지 않는다.** 그래서 `null`로 구분하고,
 * 표시 계층이 "—"나 "무제한"으로 바꾼다.
 */

/** 월 표기 형식 (`YYYY-MM`). */
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

/** 한도 대비 사용 상태. */
export const LIMIT_USAGE_STATES = [
  /** 한도가 `무제한` 문자열 */
  'unlimited',
  /** 한도 칸이 공백 — 좌석 미배정 */
  'unassigned',
  /** 한도가 0이고 사용액도 0 */
  'zeroLimit',
  /** 한도 안에서 사용 중 */
  'within',
  /** 한도의 80% 이상을 썼다 — **검토 필요** (Q-43) */
  'review',
  /** 한도 초과 (한도 0인데 사용액이 있는 경우 포함) */
  'over',
] as const;

/**
 * **검토 필요** 기준선. 한도의 80%를 넘으면 이 달 안에 초과할 가능성이 높다.
 *
 * 초과(100%)만 보지 않는 이유: 초과한 뒤에는 이미 늦다. 한도를 올릴지 사용을 줄일지
 * 정하려면 **월중에** 알아야 한다. 80%는 월말까지 남은 기간이 짧을수록 더 뾰족해진다.
 *
 * 숫자를 여기 한 번만 두는 이유: 화면·집계·문구가 각자 쓰면 한 곳만 고쳐 어긋난다.
 */
export const LIMIT_REVIEW_THRESHOLD = 0.8;

/** 한도 대비 사용 상태 유니온. */
export type LimitUsageState = (typeof LIMIT_USAGE_STATES)[number];

/** 한도 대비 사용량 계산 결과. */
export type LimitUsage = {
  /** 사용액 (USD) */
  readonly spendUsd: number;
  /** 한도 (USD). 무제한·미배정이면 null */
  readonly limitUsd: number | null;
  /** 한도 대비율 (1 = 100%). 계산할 수 없으면 null */
  readonly ratio: number | null;
  /** 잔여 한도 (USD). 음수면 초과분. 계산할 수 없으면 null */
  readonly remainingUsd: number | null;
  /** 상태 */
  readonly state: LimitUsageState;
};

/**
 * 한도 대비 사용량을 계산한다.
 *
 * `unassigned`(공백)와 `zero`(한도 0)를 끝까지 구분하는 이유는 Q-4 규칙 때문이다.
 * 전자는 **좌석이 없는 사람**, 후자는 **좌석은 있으나 쓸 수 없는 사람**이라
 * 초과 경고를 띄워야 할 대상이 다르다.
 *
 * 한도가 0인데 사용액이 있으면 비율이 무한대가 되므로 `ratio`는 `null`로 두고
 * `state`를 `over`로 알린다. `Infinity`를 그대로 내보내면 JSON 직렬화에서 `null`이 되어
 * "계산 불가"와 구분되지 않는다.
 * @param spendUsd 사용액 (USD)
 * @param limit 한도 (시트 값을 정규화한 것)
 * @returns 한도 대비 사용량
 * @example
 * calculateLimitUsage(30, { kind: 'amount', limitUsd: 50 });
 * // { spendUsd: 30, limitUsd: 50, ratio: 0.6, remainingUsd: 20, state: 'within' }
 */
export function calculateLimitUsage(spendUsd: number, limit: SpendLimit): LimitUsage {
  const spend = Number.isFinite(spendUsd) ? spendUsd : 0;

  if (limit.kind === 'unlimited') {
    return { spendUsd: spend, limitUsd: null, ratio: null, remainingUsd: null, state: 'unlimited' };
  }
  if (limit.kind === 'unassigned') {
    return {
      spendUsd: spend,
      limitUsd: null,
      ratio: null,
      remainingUsd: null,
      state: 'unassigned',
    };
  }

  // 한도 0: 시트의 `0`(kind: zero)과, 방어적으로 amount가 0 이하인 경우를 함께 처리한다.
  const limitUsd = limit.kind === 'zero' ? 0 : limit.limitUsd;
  if (!(limitUsd > 0)) {
    return {
      spendUsd: spend,
      limitUsd: 0,
      ratio: null,
      // `-spend`가 아니라 `0 - spend`인 이유: 사용액이 0이면 `-spend`는 **음의 0**(-0)이 된다.
      // JSON에서는 0으로 보이지만 포매터에 따라 화면에 "-0"으로 찍힌다.
      remainingUsd: 0 - spend,
      state: spend > 0 ? 'over' : 'zeroLimit',
    };
  }

  const ratio = spend / limitUsd;
  return {
    spendUsd: spend,
    limitUsd,
    ratio,
    remainingUsd: limitUsd - spend,
    // 초과 → 검토 필요 → 정상 순으로 가른다. `review`는 아직 초과가 아니라는 점이
    // 중요해서 `over`와 색·기호를 다르게 쓴다.
    state: ratio > 1 ? 'over' : ratio >= LIMIT_REVIEW_THRESHOLD ? 'review' : 'within',
  };
}

/**
 * 좌석 대비 실제 사용자 비율(도입률)을 계산한다.
 *
 * 좌석 수가 0일 때 `null`을 돌려주는 이유: 명부의 구독별 좌석이 전부 비어 있는 상태가
 * 실제로 있었다(Q-15). 그때 0을 돌려주면 "아무도 안 쓴다"로 보이는데,
 * 사실은 **셀 수 없는 것**이다.
 * @param activeUserCount 해당 기간에 실제로 사용한 인원
 * @param seatCount 계약 좌석 수
 * @returns 도입률 (1 = 100%). 좌석 수가 0 이하면 null
 */
export function calculateAdoptionRate(activeUserCount: number, seatCount: number): number | null {
  if (!(seatCount > 0)) return null;
  return activeUserCount / seatCount;
}

/**
 * 전체 대비 비중을 계산한다.
 * @param value 부분 금액 (USD)
 * @param totalValue 전체 금액 (USD)
 * @returns 비중 (1 = 100%). 전체가 0 이하면 null
 */
export function calculateShare(value: number, totalValue: number): number | null {
  if (!(totalValue > 0)) return null;
  return value / totalValue;
}

/** 기간 대비 증감. */
export type PeriodChange = {
  /** 이번 기간 금액 (USD) */
  readonly currentUsd: number;
  /** 지난 기간 금액 (USD) */
  readonly previousUsd: number;
  /** 증감액 (USD). 음수면 감소 */
  readonly deltaUsd: number;
  /** 증감률 (1 = +100%). 지난 기간이 0이면 null */
  readonly changeRatio: number | null;
};

/**
 * 두 기간의 금액을 비교한다.
 *
 * 지난 기간이 0일 때 `null`인 이유: 0에서 늘어난 비율은 정의되지 않는다.
 * 화면에서는 "신규"로 표시하고 퍼센트를 쓰지 않는다. 여기서 임의로 100%를 돌려주면
 * **처음 도입한 구독이 전부 "+100%"로 보여** 실제 급증과 섞인다.
 * @param currentUsd 이번 기간 금액 (USD)
 * @param previousUsd 지난 기간 금액 (USD)
 * @returns 증감 정보
 */
export function comparePeriods(currentUsd: number, previousUsd: number): PeriodChange {
  const current = Number.isFinite(currentUsd) ? currentUsd : 0;
  const previous = Number.isFinite(previousUsd) ? previousUsd : 0;

  return {
    currentUsd: current,
    previousUsd: previous,
    deltaUsd: current - previous,
    changeRatio: previous > 0 ? (current - previous) / previous : null,
  };
}

/**
 * USD 금액을 원화로 환산한다.
 *
 * ⚠️ 이 값은 **참고용 표시**다. 실제 청구 금액은 `_청구` 탭에 수기로 입력한 값을 쓴다 (Q-9).
 * 환산 시점의 환율과 청구 시점의 환율이 다르므로 두 숫자는 일치하지 않는다.
 * @param amountUsd 금액 (USD)
 * @param exchangeRateKrwPerUsd 환율 (원/달러)
 * @returns 원화 금액. 환율이 유효하지 않으면 null
 */
export function convertUsdToKrw(amountUsd: number, exchangeRateKrwPerUsd: number): number | null {
  if (!(exchangeRateKrwPerUsd > 0)) return null;
  return amountUsd * exchangeRateKrwPerUsd;
}

/** 구성 비중 한 조각. */
export type ShareSlice = {
  /** 항목 이름 (모델명·제품명·본부명 등) */
  readonly label: string;
  /** 금액 (USD) */
  /**
   * 비교할 값. **단위를 고정하지 않는다** — 금액(USD)일 수도, 요청수일 수도 있다.
   * 선결제 구독은 좌석 요금이 모델·제품별로 쪼개지지 않아 그 두 차트를 요청수로 그린다.
   * 단위를 아는 것은 호출하는 화면이고, 이 함수는 비중만 계산한다.
   */
  readonly value: number;
  /** 전체 대비 비중. 전체가 0이면 null */
  readonly share: number | null;
};

/** 상위 N개 외 나머지를 모으는 버킷 이름. */
export const OTHER_SLICE_LABEL = '기타';

/**
 * 항목들을 값 내림차순으로 정렬하고, 상위 N개 외는 `기타`로 모아 비중을 계산한다.
 *
 * 여기에 둔 이유: 모델별·제품별·본부별 차트가 전부 같은 처리를 필요로 한다.
 * 차트마다 따로 구현하면 "기타의 기준"이 화면마다 달라진다.
 *
 * 같은 `label`이 여러 번 들어오면 **합산**한다. 사용량 탭은 같은 모델이 제품별로
 * 여러 행에 나뉘어 있어, 합치지 않으면 같은 이름이 여러 조각으로 보인다.
 * @param entries 항목 배열
 * @param maxSlices `기타`를 포함한 최대 조각 수. 0 이하이면 전부 돌려준다
 * @returns 비중이 계산된 조각 배열 (값 내림차순, `기타`는 항상 마지막)
 */
export function toShareSlices(
  entries: readonly { readonly label: string; readonly value: number }[],
  maxSlices = 0,
): ShareSlice[] {
  const merged = new Map<string, number>();
  for (const entry of entries) {
    const label = entry.label === '' ? '미상' : entry.label;
    merged.set(label, (merged.get(label) ?? 0) + entry.value);
  }

  const sorted = [...merged.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  const totalValue = sorted.reduce((sum, item) => sum + item.value, 0);

  // 자르지 않는 경우와, `기타`를 만들 필요가 없는 경우를 함께 처리한다.
  if (maxSlices <= 0 || sorted.length <= maxSlices) {
    return sorted.map((item) => ({ ...item, share: calculateShare(item.value, totalValue) }));
  }

  const head = sorted.slice(0, maxSlices - 1);
  const restValue = sorted.slice(maxSlices - 1).reduce((sum, item) => sum + item.value, 0);

  return [
    ...head.map((item) => ({ ...item, share: calculateShare(item.value, totalValue) })),
    {
      label: OTHER_SLICE_LABEL,
      value: restValue,
      share: calculateShare(restValue, totalValue),
    },
  ];
}

/**
 * `YYYY-MM` 문자열을 연·월로 분해한다.
 * @param month 월 표기
 * @returns 연도와 월(1~12)
 * @throws {Error} 형식이 `YYYY-MM`이 아니거나 월이 1~12를 벗어난 경우
 */
function parseMonth(month: string): { year: number; monthNumber: number } {
  const matched = MONTH_PATTERN.exec(month);
  if (matched === null) {
    throw new Error(`월 표기는 YYYY-MM 형식이어야 합니다: ${month}`);
  }
  const year = Number(matched[1]);
  const monthNumber = Number(matched[2]);
  if (monthNumber < 1 || monthNumber > 12) {
    throw new Error(`월은 01~12 범위여야 합니다: ${month}`);
  }
  return { year, monthNumber };
}

/**
 * 연·월을 `YYYY-MM`으로 조립한다.
 * @param year 연도
 * @param monthNumber 월 (1~12)
 * @returns `YYYY-MM`
 */
function formatMonth(year: number, monthNumber: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthNumber).padStart(2, '0')}`;
}

/**
 * 직전 달을 돌려준다.
 *
 * `Date`를 쓰지 않는 이유: 시간대에 따라 월 경계가 하루씩 밀려 **1월에 전월을 구하면
 * 11월이 나오는** 사고가 난다. 연·월 숫자만으로 계산한다.
 * @param month `YYYY-MM`
 * @returns 직전 달 `YYYY-MM`
 * @throws {Error} 형식이 올바르지 않은 경우
 * @example
 * previousMonth('2026-01'); // '2025-12'
 */
export function previousMonth(month: string): string {
  const { year, monthNumber } = parseMonth(month);
  return monthNumber === 1 ? formatMonth(year - 1, 12) : formatMonth(year, monthNumber - 1);
}

/**
 * 전년 동월을 돌려준다.
 * @param month `YYYY-MM`
 * @returns 전년 동월 `YYYY-MM`
 * @throws {Error} 형식이 올바르지 않은 경우
 */
export function sameMonthLastYear(month: string): string {
  const { year, monthNumber } = parseMonth(month);
  return formatMonth(year - 1, monthNumber);
}

/**
 * 두 달 사이의 모든 달을 오름차순으로 돌려준다 (양끝 포함).
 *
 * 추이 차트에서 **데이터가 없는 달을 건너뛰지 않기 위해** 쓴다. 건너뛰면 가로축 간격이
 * 불규칙해져 추세가 실제보다 완만해 보인다.
 * @param fromMonth 시작 월 `YYYY-MM`
 * @param toMonth 끝 월 `YYYY-MM`
 * @returns 월 배열. 시작이 끝보다 뒤면 빈 배열
 * @throws {Error} 형식이 올바르지 않은 경우
 */
export function monthRange(fromMonth: string, toMonth: string): string[] {
  const from = parseMonth(fromMonth);
  const to = parseMonth(toMonth);

  const months: string[] = [];
  let year = from.year;
  let monthNumber = from.monthNumber;

  while (year < to.year || (year === to.year && monthNumber <= to.monthNumber)) {
    months.push(formatMonth(year, monthNumber));
    if (monthNumber === 12) {
      year += 1;
      monthNumber = 1;
    } else {
      monthNumber += 1;
    }
  }
  return months;
}

/**
 * 조회 기본 월을 정한다. **당월이 아니라 전월**이다.
 *
 * 당월을 기본으로 두지 않는 이유: 사용량 수집이 하루 한 번이라 당월 1~2일에는 데이터가
 * 거의 없다. 그러면 "비어 있는 대시보드"가 첫인상이 되고, 사용자는 집계가 고장난 것으로
 * 받아들인다.
 *
 * `now`를 인자로 받는 이유: 월·연 경계 동작을 테스트로 고정하기 위함이다.
 * @param now 기준 시각 (기본: 현재)
 * @returns `YYYY-MM`
 * @example
 * resolveLatestMonth(new Date(2026, 0, 5)); // '2025-12' — 1월이면 전해 12월
 */
export function resolveLatestMonth(now: Date = new Date()): string {
  const monthNumber = now.getMonth(); // 0-based이므로 그대로 쓰면 전월이 된다
  const year = monthNumber === 0 ? now.getFullYear() - 1 : now.getFullYear();
  return `${String(year)}-${String(monthNumber === 0 ? 12 : monthNumber).padStart(2, '0')}`;
}

/**
 * **당월**을 돌려준다. 조회 선택지의 가장 최근 월이다.
 *
 * `resolveLatestMonth()`(전월)와 나누는 이유: 전월은 **기본 선택값**으로 적절하지만
 * (당월 1~2일에는 데이터가 거의 없어 빈 대시보드가 첫인상이 된다), 선택지에서까지
 * 당월을 빼면 **이번 달 집계를 아예 볼 수 없다.** 트리거가 당월을 매일 다시 집계하므로
 * 데이터는 있다. 그래서 기본값은 전월로 두고 목록에는 당월까지 넣는다.
 *
 * `now`를 인자로 받는 이유: 월·연 경계 동작을 테스트로 고정하기 위함이다.
 * @param now 기준 시각 (기본: 현재)
 * @returns `YYYY-MM`
 * @example
 * resolveCurrentMonth(new Date(2026, 11, 4)); // '2026-12'
 */
export function resolveCurrentMonth(now: Date = new Date()): string {
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
