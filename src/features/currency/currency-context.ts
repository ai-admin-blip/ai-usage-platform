import { createContext } from 'react';
import type { Currency } from '../../lib/format';

/** 통화 컨텍스트가 제공하는 값. */
export type CurrencyContextValue = {
  /** 현재 표시 통화 */
  readonly currency: Currency;
  /** 환율 (원/달러). 아직 받지 못했거나 유효한 값이 없으면 null */
  readonly rateKrwPerUsd: number | null;
  /** 환율 출처 설명 (화면에 근거를 밝히기 위함) */
  readonly rateSource: string;
  /**
   * 통화를 전환한다.
   * @returns 없음
   */
  readonly toggleCurrency: () => void;
  /**
   * 금액을 현재 통화로 표시한다.
   * @param amountUsd 금액 (USD). null이면 계산 불가
   * @param options 표시 옵션
   * @param options.compact true면 자릿수를 줄인다
   * @returns 표시 문자열
   */
  readonly formatMoney: (
    amountUsd: number | null | undefined,
    options?: { compact?: boolean },
  ) => string;
};

/**
 * 통화 컨텍스트.
 *
 * 기본값을 `null`로 두고 `useCurrency`에서 던지는 이유: 기본 객체를 넣어 두면
 * `<CurrencyProvider>` 밖에서 쓴 실수가 **"달러 고정"으로 조용히 동작**한다.
 * 토글을 눌러도 안 바뀌는 화면이 생기는 것보다 즉시 터지는 편이 낫다.
 */
export const CurrencyContext = createContext<CurrencyContextValue | null>(null);
