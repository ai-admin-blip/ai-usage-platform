import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrencyProvider } from './CurrencyProvider';
import { CurrencyToggle } from './CurrencyToggle';
import { useCurrency } from './use-currency';
import { fetchExchangeRate } from '../../api/usage';

vi.mock('../../api/usage');

/**
 * 토글과 함께 금액 하나를 보여주는 확인용 화면.
 * @returns 토글과 금액 표시 엘리먼트
 */
function Harness() {
  const { formatMoney } = useCurrency();
  return (
    <div>
      <CurrencyToggle />
      <p data-testid="amount">{formatMoney(18297.71)}</p>
      <p data-testid="compact">{formatMoney(18297.71, { compact: true })}</p>
    </div>
  );
}

/**
 * 프로바이더로 감싸 렌더링한다.
 * @returns 없음
 */
function renderToggle(): void {
  render(
    <CurrencyProvider>
      <Harness />
    </CurrencyProvider>,
  );
}

describe('CurrencyToggle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(fetchExchangeRate).mockResolvedValue({
      rateKrwPerUsd: 1324.49,
      source: 'API연동 탭 · 수기 입력',
      appliedMonth: '',
      isMonthly: false,
    });
  });

  it('두 통화를 모두 보여주고 선택된 쪽을 표시한다', async () => {
    // 버튼 하나에 현재 통화만 쓰면 "지금 보는 통화"인지 "누르면 바뀔 통화"인지 알 수 없다.
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    expect(screen.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'KRW' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('기본은 달러다', async () => {
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    expect(screen.getByTestId('amount')).toHaveTextContent('$18,297.71');
  });

  it('KRW를 누르면 금액이 원화로 바뀐다', async () => {
    const user = userEvent.setup();
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    await user.click(screen.getByRole('button', { name: 'KRW' }));

    // 18297.71 × 1324.49 = 24,235,134 (원화는 소수점 없음)
    expect(screen.getByTestId('amount')).toHaveTextContent('₩24,235,134');
    expect(screen.getByTestId('compact')).toHaveTextContent('₩2,424만');
  });

  it('다시 USD를 누르면 되돌아온다', async () => {
    const user = userEvent.setup();
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    await user.click(screen.getByRole('button', { name: 'KRW' }));
    await user.click(screen.getByRole('button', { name: 'USD' }));

    expect(screen.getByTestId('amount')).toHaveTextContent('$18,297.71');
  });

  it('선택을 기억한다', async () => {
    // 탭을 닫을 때마다 달러로 돌아가면 원화로 보는 사람이 매번 다시 눌러야 한다.
    const user = userEvent.setup();
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    await user.click(screen.getByRole('button', { name: 'KRW' }));

    expect(window.localStorage.getItem('ai-usage-platform.currency')).toBe('KRW');
  });

  describe('환율을 받지 못했을 때', () => {
    beforeEach(() => {
      vi.mocked(fetchExchangeRate).mockResolvedValue({
        rateKrwPerUsd: null,
        source: '없음',
        appliedMonth: '',
        isMonthly: false,
      });
    });

    it('KRW 버튼을 누를 수 없게 하고 사유를 알린다', async () => {
      // 눌러봐야 모든 금액이 `—`가 된다. 누르기 전에 왜 안 되는지 알려주는 편이 낫다.
      renderToggle();

      expect(await screen.findByText('환율 없음')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'KRW' })).toBeDisabled();
    });

    it('달러 표시는 그대로 동작한다', async () => {
      renderToggle();
      await screen.findByText('환율 없음');

      expect(screen.getByTestId('amount')).toHaveTextContent('$18,297.71');
    });
  });

  it('저장된 선택이 KRW면 원화로 시작한다', async () => {
    window.localStorage.setItem('ai-usage-platform.currency', 'KRW');
    renderToggle();

    await waitFor(() => {
      expect(screen.getByTestId('amount')).toHaveTextContent('₩24,235,134');
    });
  });

  it('저장된 값이 손상돼도 달러로 떨어진다', async () => {
    window.localStorage.setItem('ai-usage-platform.currency', 'BTC');
    renderToggle();
    await screen.findByText((content) => content.startsWith('₩1,324.49 / $1'));

    expect(screen.getByTestId('amount')).toHaveTextContent('$18,297.71');
  });
});
