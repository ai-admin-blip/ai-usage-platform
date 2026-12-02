import { convertUsdToKrw } from './usage-metrics';

/**
 * 표시용 포맷터.
 *
 * **여기가 "계산 불가(null)"를 문구로 바꾸는 유일한 지점이다.**
 * `usage-metrics.ts`는 비율을 계산할 수 없을 때 `null`을 돌려준다(0이 아니다).
 * 그 구분을 화면까지 가져가려면 포맷터가 `null`을 숫자로 뭉개지 않아야 한다.
 * 0으로 바꾸면 "한도를 다 쓴 사람"과 "무제한인 사람"이 똑같이 `0%`로 보인다.
 *
 * 로케일을 `ko-KR`로 고정한 이유: 브라우저 로케일에 맡기면 같은 화면을 보는 두 사람이
 * 다른 자릿수 구분을 보게 되어, 캡처를 주고받을 때 숫자가 달라 보인다.
 */

/** 값을 계산할 수 없을 때 표시하는 기호. */
export const NOT_AVAILABLE = '—';

/** 금액·수량 포맷에 쓰는 로케일. */
const LOCALE = 'ko-KR';

/**
 * USD 금액을 표시한다.
 *
 * 소수 둘째 자리까지 두는 이유: 개인 사용액이 $0.37처럼 작은 경우가 많아
 * 반올림하면 "0"으로 보인다. 합계가 큰 자리에서는 `maximumFractionDigits`로 줄인다.
 * @param amountUsd 금액 (USD). null이면 계산 불가로 표시한다
 * @param options 표시 옵션
 * @param options.compact true면 소수점을 버리고 천 단위 구분만 쓴다 (KPI 카드용)
 * @returns 표시 문자열 (예: `$18,297.71`)
 */
export function formatUsd(
  amountUsd: number | null | undefined,
  options: { compact?: boolean } = {},
): string {
  if (amountUsd === null || amountUsd === undefined || !Number.isFinite(amountUsd)) {
    return NOT_AVAILABLE;
  }
  const digits = options.compact === true ? 0 : 2;
  return `$${amountUsd.toLocaleString(LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

/**
 * 원화 금액을 표시한다. 만 단위로 줄여 KPI 카드에 넣는다.
 *
 * ⚠️ 이 값은 **환율로 환산한 참고값**이다. 실제 청구 금액이 아니다 (Q-9).
 * 화면에서도 그렇게 읽히도록 호출 측이 라벨을 붙여야 한다.
 * @param amountKrw 금액 (원). null이면 계산 불가
 * @returns 표시 문자열 (예: `₩2,424만`)
 */
export function formatKrwCompact(amountKrw: number | null | undefined): string {
  if (amountKrw === null || amountKrw === undefined || !Number.isFinite(amountKrw)) {
    return NOT_AVAILABLE;
  }
  if (Math.abs(amountKrw) >= 100000000) {
    return `₩${(amountKrw / 100000000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}억`;
  }
  if (Math.abs(amountKrw) >= 10000) {
    return `₩${Math.round(amountKrw / 10000).toLocaleString(LOCALE)}만`;
  }
  return `₩${Math.round(amountKrw).toLocaleString(LOCALE)}`;
}

/**
 * 비율을 백분율로 표시한다.
 *
 * `null`을 받으면 `—`를 돌려준다. **0%로 바꾸지 않는다** (위 머리말 참고).
 * @param ratio 비율 (1 = 100%). null이면 계산 불가
 * @param fractionDigits 소수 자릿수 (기본 1)
 * @returns 표시 문자열 (예: `59.0%`)
 */
export function formatPercent(ratio: number | null | undefined, fractionDigits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return NOT_AVAILABLE;
  return `${(ratio * 100).toLocaleString(LOCALE, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}%`;
}

/**
 * 개수를 표시한다.
 * @param count 개수. null이면 계산 불가
 * @param unit 단위 (예: `명`, `석`)
 * @returns 표시 문자열 (예: `333명`)
 */
export function formatCount(count: number | null | undefined, unit = ''): string {
  if (count === null || count === undefined || !Number.isFinite(count)) return NOT_AVAILABLE;
  return `${Math.round(count).toLocaleString(LOCALE)}${unit}`;
}

/** 증감 표시. 색과 기호를 함께 정하기 위해 방향을 분리해 돌려준다. */
export type ChangeDisplay = {
  /** 화면에 찍을 문구 */
  readonly text: string;
  /** 증감 방향. `none`이면 비교할 수 없거나 변화가 없다 */
  readonly direction: 'up' | 'down' | 'none';
};

/**
 * 전기간 대비 증감을 표시한다.
 *
 * 비교 불가(지난 기간이 0)일 때 **`신규`** 로 표시하는 이유:
 * `+100%`로 찍으면 처음 도입한 구독이 전부 급증처럼 보여 실제 급증과 섞인다.
 * @param changeRatio 증감률 (1 = +100%). null이면 비교 불가
 * @returns 문구와 방향
 */
export function formatChange(changeRatio: number | null | undefined): ChangeDisplay {
  if (changeRatio === null || changeRatio === undefined || !Number.isFinite(changeRatio)) {
    return { text: '신규', direction: 'none' };
  }
  if (changeRatio === 0) return { text: '변화 없음', direction: 'none' };

  const percent = formatPercent(Math.abs(changeRatio));
  return changeRatio > 0
    ? { text: `+${percent}`, direction: 'up' }
    : { text: `-${percent}`, direction: 'down' };
}

/**
 * `YYYY-MM`을 사람이 읽는 형태로 바꾼다.
 * @param month `YYYY-MM`
 * @returns 표시 문자열 (예: `2026년 11월`). 형식이 다르면 입력을 그대로 돌려준다
 */
export function formatMonthLabel(month: string): string {
  const matched = /^(\d{4})-(\d{2})$/.exec(month);
  if (matched === null) return month;
  return `${matched[1] ?? ''}년 ${Number(matched[2])}월`;
}

/**
 * 추이 차트 가로축에 쓸 짧은 월 표기.
 * @param month `YYYY-MM`
 * @returns 표시 문자열 (예: `11월`). 1월은 연도를 함께 보여 연 경계를 알 수 있게 한다
 */
export function formatMonthTick(month: string): string {
  const matched = /^(\d{4})-(\d{2})$/.exec(month);
  if (matched === null) return month;

  const monthNumber = Number(matched[2]);
  // 1월에 연도를 붙이는 이유: 가로축이 해를 넘어갈 때 어디서 넘어갔는지 보이지 않으면
  // 12개월 추이가 한 해처럼 읽힌다.
  return monthNumber === 1 ? `${matched[1] ?? ''}년 1월` : `${String(monthNumber)}월`;
}

/** 표시 통화. */
export const CURRENCIES = ['USD', 'KRW'] as const;

/** 표시 통화 유니온. */
export type Currency = (typeof CURRENCIES)[number];

/**
 * 금액을 선택된 통화로 표시한다.
 *
 * **환율을 모르면 USD로 되돌리지 않고 `—`를 돌려주는 이유**: 사용자가 원화를 보려고
 * 토글을 눌렀는데 달러 숫자가 그대로 보이면 **그 숫자를 원화로 읽는다.** 1,300배 틀린
 * 값을 믿게 만드는 것보다 "값을 모른다"가 낫다. 토글 쪽에서 환율 없음을 따로 알린다.
 * @param amountUsd 금액 (USD). null이면 계산 불가
 * @param currency 표시 통화
 * @param rateKrwPerUsd 환율 (원/달러). 원화 표시에만 쓰인다
 * @param options 표시 옵션
 * @param options.compact true면 자릿수를 줄인다 (KPI 카드용)
 * @returns 표시 문자열
 * @example
 * formatAmount(100, 'KRW', 1324.49); // '₩132,449'
 * formatAmount(100, 'KRW', null);    // '—'
 */
export function formatAmount(
  amountUsd: number | null | undefined,
  currency: Currency,
  rateKrwPerUsd: number | null,
  options: { compact?: boolean } = {},
): string {
  if (currency === 'USD') return formatUsd(amountUsd, options);

  if (amountUsd === null || amountUsd === undefined || !Number.isFinite(amountUsd)) {
    return NOT_AVAILABLE;
  }
  // 환산을 직접 곱하지 않고 `convertUsdToKrw`를 쓰는 이유: 환율 유효성 판정(0·음수 거부)이
  // 두 군데로 갈라지면 한쪽만 고쳐질 수 있다. 계산 규칙은 `usage-metrics`가 기준이다.
  const amountKrw = convertUsdToKrw(amountUsd, rateKrwPerUsd ?? 0);
  if (amountKrw === null) return NOT_AVAILABLE;

  if (options.compact === true) return formatKrwCompact(amountKrw);

  // 원화는 소수점을 쓰지 않는다. 1원 미만은 회계상 의미가 없다.
  return `₩${Math.round(amountKrw).toLocaleString(LOCALE)}`;
}
