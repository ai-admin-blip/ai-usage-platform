import { useContext } from 'react';
import { CurrencyContext, type CurrencyContextValue } from './currency-context';

/**
 * 표시 통화와 금액 포맷터를 가져온다.
 * @returns 통화 컨텍스트 값
 * @throws {Error} `<CurrencyProvider>` 밖에서 호출한 경우
 * @example
 * const { formatMoney } = useCurrency();
 * formatMoney(18297.71, { compact: true });
 */
export function useCurrency(): CurrencyContextValue {
  const value = useContext(CurrencyContext);
  if (value === null) {
    throw new Error('useCurrency()는 <CurrencyProvider> 안에서만 사용할 수 있습니다.');
  }
  return value;
}
