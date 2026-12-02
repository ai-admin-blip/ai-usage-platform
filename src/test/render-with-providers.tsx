import type { ReactElement } from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { CurrencyProvider } from '../features/currency/CurrencyProvider';

/**
 * 통화 프로바이더로 감싸 렌더링한다.
 *
 * 금액을 찍는 화면은 `useCurrency()`를 쓰는데, 그 훅은 프로바이더 밖에서 **일부러 던진다**
 * (기본값을 넣어 두면 "달러 고정"으로 조용히 동작해 토글이 먹지 않는 화면이 생긴다).
 * 그래서 테스트도 실제와 같은 트리로 감싸야 한다.
 *
 * 환율 조회는 호출 측이 `vi.mock('../../api/usage')`로 이미 가로채고 있으므로 여기서
 * 따로 다루지 않는다. 환율을 못 받으면 `rateKrwPerUsd`가 `null`이 되는데,
 * 달러 표시는 환율과 무관하게 동작하므로 대부분의 테스트에 영향이 없다.
 * @param ui 렌더링할 엘리먼트
 * @returns Testing Library 렌더 결과
 */
export function renderWithProviders(ui: ReactElement): RenderResult {
  return render(<CurrencyProvider>{ui}</CurrencyProvider>);
}
