import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { MyUsagePage } from './MyUsagePage';
import { fetchMyUsage } from '../../api/usage';
import type { MyUsageResult, PersonUsage } from '../../types/usage';

vi.mock('../../api/usage');

/** 제품별 금액이 필요 없는 테스트의 빈 값. */
const NO_PRODUCTS = { Chat: 0, ClaudeCode: 0, ClaudeDesign: 0, Cowork: 0, Other: 0 };

/**
 * 개인 집계 한 행을 만든다.
 * @param over 바꿀 칸
 * @returns 개인 집계 행
 */
function person(over: Partial<PersonUsage>): PersonUsage {
  return {
    month: '2026-12',
    subscriptionKey: 'claude-ent',
    email: 'a@thesmc.co.kr',
    name: '홍길동',
    position: '책임',
    company: '소셜엠씨',
    division: '경영본부',
    department: '총무팀',
    spendUsd: 0,
    limitUsd: null,
    requests: 0,
    products: NO_PRODUCTS,
    ...over,
  };
}

/**
 * 실제로 났던 상황: Claude Enterprise 한도 $50인 사람이 Claude Team 좌석도 가지고 있다.
 * 좌석 요금 $125는 **사용액에만** 섞이고 한도에는 안 섞여 남은 한도가 음수가 됐다.
 */
const MIXED: MyUsageResult = {
  month: '2026-12',
  email: 'a@thesmc.co.kr',
  spendUsd: 175,
  headline: {
    label: 'Claude Enterprise',
    subscriptionKeys: ['claude-ent'],
    hasRows: true,
    spendUsd: 50,
    limitUsd: 200,
    isUnlimited: false,
  },
  subscriptions: [
    person({
      subscriptionKey: 'claude-ent',
      label: 'Claude Enterprise',
      spendUsd: 50,
      limitUsd: 200,
      requests: 120,
      previousSpendUsd: 40,
      products: { Chat: 20, ClaudeCode: 30, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    }),
    person({
      // 선결제는 제품별 금액이 전부 0이라 비중을 **요청수**로 잰다 (Q-63).
      subscriptionKey: 'claude-team-premium',
      label: 'Claude Team Premium',
      spendUsd: 125,
      limitUsd: null,
      previousSpendUsd: 0,
      productRequests: { Chat: 300, ClaudeCode: 100, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    }),
  ],
};

describe('MyUsagePage', () => {
  beforeEach(() => {
    vi.mocked(fetchMyUsage).mockResolvedValue(MIXED);
  });

  it('타일은 맞춤한도 구독만 반영한다 — 선결제 좌석 요금을 사용액에 섞지 않는다', async () => {
    renderWithProviders(<MyUsagePage />);

    // 전 구독 합계($175)가 아니라 Claude Enterprise 몫($50)이 나와야 한다.
    const spendTile = (await screen.findByText('이번 달 사용액')).closest('div');
    expect(spendTile).toHaveTextContent('$50.00');
    expect(spendTile).not.toHaveTextContent('$175');

    // 남은 한도는 $200 - $50 = $150. 전 구독 합계로 빼면 $25가 되어 틀린다.
    const limitTile = screen.getByText('남은 한도').closest('div');
    expect(limitTile).toHaveTextContent('$150.00');
  });

  it('어느 구독 기준인지 타일에 적는다 — 표 합계와 어긋난 것으로 읽히지 않게', async () => {
    renderWithProviders(<MyUsagePage />);
    await waitFor(() => {
      expect(screen.getAllByText('Claude Enterprise 기준').length).toBeGreaterThan(0);
    });
  });

  it('표에는 선결제 좌석도 그대로 남는다 — 타일에서 뺀 것은 숨기려는 게 아니다', async () => {
    renderWithProviders(<MyUsagePage />);
    // 구독 이름은 서버가 준다 (`label`). 화면이 `claude-team-premium` 같은 키를 짓지 않는다.
    expect(await screen.findByRole('button', { name: /Claude Team Premium/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Claude Enterprise/ })).toBeInTheDocument();
  });

  it('그 구독 기록이 없으면 $0이 아니라 —를 보여준다', async () => {
    vi.mocked(fetchMyUsage).mockResolvedValue({
      ...MIXED,
      headline: { ...MIXED.headline!, hasRows: false, spendUsd: 0, limitUsd: null },
    });
    renderWithProviders(<MyUsagePage />);

    // `$0`으로 찍으면 좌석이 없는 사람이 "쓰지 않았다"로 읽는다 (§9.8 — null은 0이 아니다).
    const spendTile = (await screen.findByText('이번 달 사용액')).closest('div');
    expect(spendTile).not.toHaveTextContent('$0.00');
    expect(spendTile).toHaveTextContent('—');
  });

  it('무제한은 미상과 다르게 보여준다', async () => {
    vi.mocked(fetchMyUsage).mockResolvedValue({
      ...MIXED,
      headline: { ...MIXED.headline!, limitUsd: null, isUnlimited: true },
    });
    renderWithProviders(<MyUsagePage />);

    const limitTile = (await screen.findByText('남은 한도')).closest('div');
    expect(limitTile).toHaveTextContent('무제한');
  });

  it('서버가 headline을 안 보내면 화면이 뜨되 이유를 적는다', async () => {
    // GAS는 "붙여넣기 ≠ 배포"라 구버전 백엔드가 살아 있을 수 있다 (§9.2).
    vi.mocked(fetchMyUsage).mockResolvedValue({ ...MIXED, headline: undefined });
    renderWithProviders(<MyUsagePage />);

    expect(await screen.findByText(/GAS 재배포 필요/)).toBeInTheDocument();
  });

  it('조회 월 목록에 당월이 들어가고 기본 선택도 당월이다', async () => {
    vi.setSystemTime(new Date(2026, 11, 14));
    renderWithProviders(<MyUsagePage />);

    const picker = await screen.findByLabelText('조회 월');
    const options = Array.from(picker.querySelectorAll('option')).map((o) => o.value);
    expect(options).toContain('2026-12');
    // 기본 선택도 당월이다 (Q-99) — 전월로 두면 늘 지난달이 떠 있고 그게 최신인 줄 안다.
    expect((picker as HTMLSelectElement).value).toBe('2026-12');
  });
  it('구독 이름을 눌러 전월대비·제품 비중을 펼친다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyUsagePage />);

    const toggle = await screen.findByRole('button', { name: /Claude Enterprise/ });
    // 기본은 접힘이다 — 구독 수만큼 한꺼번에 펼쳐지면 위의 요약 타일이 밀린다.
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('전월대비')).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const detail = screen.getByText('전월대비').closest<HTMLElement>('.me__detail-grid');
    if (detail === null) throw new Error('상세 블록을 찾지 못했습니다');
    // $40 → $50 = +25%
    expect(detail).toHaveTextContent('+25.0%');
    // 제품 비중: Chat $20 / 전체 $50 = 40%, Code 60%
    expect(within(detail).getByText('Chat').parentElement).toHaveTextContent('40%');
    expect(within(detail).getByText('Code').parentElement).toHaveTextContent('60%');
    expect(detail).toHaveTextContent('사용금액');
  });

  it('선결제 구독의 비중은 요청수로 재고 그 사실을 적는다', async () => {
    /*
      선결제는 제품별 금액이 전부 0이라 금액으로는 분모가 0이 된다 (Q-63).
      요청수로 재되 **무엇으로 쟀는지 화면에 적는다** — 같은 표에서 기준이
      섞이는데 밝히지 않으면 두 숫자를 같은 뜻으로 읽는다.
    */
    const user = userEvent.setup();
    renderWithProviders(<MyUsagePage />);

    await user.click(await screen.findByRole('button', { name: /Claude Team Premium/ }));

    const detail = screen
      .getByText(/선결제 구독이라 제품별 금액이 없습니다/)
      .closest<HTMLElement>('.me__detail-grid');
    if (detail === null) throw new Error('상세 블록을 찾지 못했습니다');
    expect(detail).toHaveTextContent('요청수');
    // 요청 300 / 400 = 75%
    expect(within(detail).getByText('Chat').parentElement).toHaveTextContent('75%');
  });

  it('전월에 그 구독 행이 없으면 `신규`로 적는다', async () => {
    // 0에서 늘어난 비율은 정의되지 않는다. 임의로 +100%를 만들면 처음 도입한
    // 구독이 전부 급증으로 보인다.
    const user = userEvent.setup();
    renderWithProviders(<MyUsagePage />);

    await user.click(await screen.findByRole('button', { name: /Claude Team Premium/ }));

    expect(screen.getByText('전월대비').parentElement).toHaveTextContent('신규');
  });

  it('구버전 백엔드가 이름을 안 보내면 구독 키를 그대로 쓴다', async () => {
    // 스키마가 통째로 실패해 화면이 안 뜨는 것보다 낫다 (Q-71).
    vi.mocked(fetchMyUsage).mockResolvedValue({
      ...MIXED,
      subscriptions: [person({ subscriptionKey: 'claude-ent', spendUsd: 50 })],
    });
    renderWithProviders(<MyUsagePage />);

    expect(await screen.findByRole('button', { name: /claude-ent/ })).toBeInTheDocument();
  });
});
