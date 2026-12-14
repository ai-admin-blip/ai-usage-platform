import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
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
    person({ subscriptionKey: 'claude-ent', spendUsd: 50, limitUsd: 200, requests: 120 }),
    person({ subscriptionKey: 'claude-team-premium', spendUsd: 125, limitUsd: null }),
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
    expect(await screen.findByText('claude-team-premium')).toBeInTheDocument();
    expect(screen.getByText('claude-ent')).toBeInTheDocument();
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

  it('조회 월 목록에 당월이 들어간다 — 전월에서 끊기지 않는다', async () => {
    vi.setSystemTime(new Date(2026, 11, 14));
    renderWithProviders(<MyUsagePage />);

    const picker = await screen.findByLabelText('조회 월');
    const options = Array.from(picker.querySelectorAll('option')).map((o) => o.value);
    expect(options).toContain('2026-12');
    // 기본 선택은 전월이다 (Q-27) — 달 초의 빈 화면을 막는다.
    expect((picker as HTMLSelectElement).value).toBe('2026-11');
  });
});
