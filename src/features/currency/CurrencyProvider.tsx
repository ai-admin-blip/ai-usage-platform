import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { fetchExchangeRate } from '../../api/usage';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatAmount, type Currency } from '../../lib/format';
import { CurrencyContext, type CurrencyContextValue } from './currency-context';
import { readCurrency, writeCurrency } from './currency-storage';

/** `CurrencyProvider`의 입력. */
type CurrencyProviderProps = {
  /** 통화 컨텍스트를 사용할 하위 트리 */
  readonly children: ReactNode;
};

/**
 * 표시 통화와 환율을 하위 트리에 제공한다.
 *
 * 환율을 **여기서 한 번만** 받는 이유: 토글이 화면 상단에 고정돼 어느 페이지보다 먼저
 * 떠야 하고, 페이지마다 따로 받으면 같은 값을 여러 번 조회하게 된다.
 *
 * 조회에 실패해도 화면은 뜬다. 그 경우 `rateKrwPerUsd`가 `null`이라 원화 표시가 `—`가
 * 되고, 토글이 그 사실을 알린다 — 달러 숫자를 원화인 척 보여주지 않는다.
 * @param props 컴포넌트 입력
 * @param props.children 통화 컨텍스트를 사용할 하위 트리
 * @returns 컨텍스트 프로바이더
 */
export function CurrencyProvider({ children }: CurrencyProviderProps) {
  const [currency, setCurrency] = useState<Currency>(readCurrency);
  // 페이지가 조회 월을 알려주면 **그 달의 환율**로 환산한다.
  // 11월 사용액을 오늘 환율로 바꾸면 틀리기 때문이다.
  const [rateMonth, setRateMonth] = useState('');

  const load = useCallback(() => fetchExchangeRate(rateMonth), [rateMonth]);
  const rate = useAsyncData(load, 'exchange-rate');

  const toggleCurrency = useCallback(() => {
    setCurrency((current) => {
      const next: Currency = current === 'USD' ? 'KRW' : 'USD';
      writeCurrency(next);
      return next;
    });
  }, []);

  const rateKrwPerUsd = rate.data?.rateKrwPerUsd ?? null;

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      rateKrwPerUsd,
      rateSource: rate.data?.source ?? '조회 중',
      appliedMonth: rate.data?.appliedMonth ?? '',
      isMonthlyRate: rate.data?.isMonthly ?? false,
      toggleCurrency,
      setRateMonth,
      formatMoney: (amountUsd, options) =>
        formatAmount(amountUsd, currency, rateKrwPerUsd, options),
    }),
    [
      currency,
      rateKrwPerUsd,
      rate.data?.source,
      rate.data?.appliedMonth,
      rate.data?.isMonthly,
      toggleCurrency,
    ],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}
