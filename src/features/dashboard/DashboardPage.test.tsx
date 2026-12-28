import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { DashboardPage } from './DashboardPage';
import {
  fetchSpendByDivision,
  fetchSpendByModel,
  fetchSpendByProduct,
  fetchSpendBySubscription,
  fetchSpendTrend,
  fetchUsageSummary,
} from '../../api/usage';
import { GasRequestError } from '../../api/gas-client';
import type { UsageSummary } from '../../types/usage';

vi.mock('../../api/usage');

/** 실제 집계에서 나온 값을 축약한 샘플 (2026-11). */
/** Claude Enterprise — 후결제이고 사람마다 맞춤한도가 있는 유일한 그룹. */
const POSTPAID_GROUP = {
  groupKey: 'claude-ent',
  label: 'Claude Enterprise',
  provider: 'anthropic',
  company: 'hq',
  billingMode: 'postpaid',
  hasCustomLimit: true,
  detailAxes: { product: true, model: true, requests: true },
} as const;

/** Claude Team — 선결제라 한도 개념이 없다. */
const PREPAID_GROUP = {
  groupKey: 'claude-team',
  label: 'Claude Team',
  provider: 'anthropic',
  company: 'hq',
  billingMode: 'prepaid',
  hasCustomLimit: false,
  detailAxes: { product: true, model: true, requests: true },
} as const;

/** ChatGPT Enterprise — OpenAI 내보내기가 계정별 금액만 준다 (Q-25). */
const SPEND_ONLY_GROUP = {
  groupKey: 'chatgpt-ent',
  label: 'ChatGPT Enterprise',
  provider: 'openai',
  company: 'hq',
  billingMode: 'prepaid',
  hasCustomLimit: false,
  detailAxes: { product: false, model: false, requests: false },
} as const;

const SUMMARY: UsageSummary = {
  month: '2026-11',
  previousMonth: '2026-10',
  groupKey: '',
  groups: [POSTPAID_GROUP, PREPAID_GROUP, SPEND_ONLY_GROUP],
  spendUsd: 18297.71,
  previousSpendUsd: 0,
  requests: 179441,
  tokens: 9_804_000_000,
  activeUserCount: 333,
  seatTotal: 564,
  // 배정 좌석 합계 — claude-ent가 420→407이라 13석 적다.
  seatAssignedTotal: 551,
  overLimitCount: 115,
  exchangeRateKrwPerUsd: 1324.49,
  subscriptions: [
    {
      key: 'claude-ent',
      groupKey: 'claude-ent',
      label: 'Claude Enterprise',
      provider: 'anthropic',
      company: 'hq',
      tier: 'none',
      billingMode: 'postpaid',
      seatTotal: 420,
      /*
        설정 420석 중 명부 좌석은 407석 — **차이가 있는 값으로 고정한다.**
        둘이 같으면 도입률이 100%라 분모가 설정인지 배정인지 구분되지 않는다
        (Q-96에서 같은 함정을 한 번 밟았다). 운영 실값과는 다를 수 있다.
      */
      seatAssigned: 407,
      seatReason: '',
      activeUserCount: 333,
      personCount: 407,
      limitUsd: 50,
    },
    {
      key: 'claude-team-premium',
      groupKey: 'claude-team',
      label: 'Claude Team Premium',
      provider: 'anthropic',
      company: 'hq',
      tier: 'premium',
      billingMode: 'prepaid',
      seatTotal: 30,
      /*
        2026-12-22 실측값이다. 설정 30석인데 명부에는 29명뿐이라 **잔여가 1석**이다.
        전에는 `API연동`에 할당 항목이 없다고 설정 좌석(30)으로 되돌아가, 배정도 30석으로
        찍혀 **그 1석이 화면에서 사라졌다.** 이제 서버가 명부 좌석 수를 보낸다.
      */
      seatAssigned: 29,
      seatReason: '',
      activeUserCount: 29,
      personCount: 29,
      limitUsd: 125,
    },
    {
      // 좌석수를 못 찾은 경우 — `0석`이 아니라 `설정 없음`으로 보여야 한다.
      key: 'claude-team-standard',
      groupKey: 'claude-team',
      label: 'Claude Team Standard',
      provider: 'anthropic',
      company: 'hq',
      tier: 'standard',
      billingMode: 'prepaid',
      seatTotal: null,
      // 설정 좌석만 못 찾았다. 배정은 명부에서 세므로 `API연동`이 어긋나도 알 수 있다.
      seatAssigned: 1,
      seatReason: '그룹 없음: `Claude Team Premium`',
      activeUserCount: 1,
      personCount: 1,
      limitUsd: null,
    },
  ],
  billing: { rows: [], totalUsd: null, totalKrw: null, hasData: false },
};

/**
 * 모든 조회를 성공으로 고정한다.
 * @returns 없음
 */
function givenAllSucceed(): void {
  vi.mocked(fetchUsageSummary).mockResolvedValue(SUMMARY);
  vi.mocked(fetchSpendTrend).mockResolvedValue([
    { month: '2026-10', spendUsd: 0, requests: 0 },
    { month: '2026-11', spendUsd: 18297.71, requests: 179441 },
  ]);
  vi.mocked(fetchSpendByDivision).mockResolvedValue([
    { label: '경영본부', spendUsd: 3500.64, requests: 30000 },
    { label: '데이드', spendUsd: 2961.21, requests: 25000 },
  ]);
  vi.mocked(fetchSpendByModel).mockResolvedValue([
    { label: 'claude-opus-5-5', spendUsd: 11425.64, requests: 90000 },
  ]);
  vi.mocked(fetchSpendByProduct).mockResolvedValue([
    { label: 'Claude Code', spendUsd: 12000, requests: 100000 },
  ]);
  vi.mocked(fetchSpendBySubscription).mockResolvedValue([
    { label: 'claude-ent', spendUsd: 14230, requests: 120000 },
  ]);
}

describe('DashboardPage', () => {
  beforeEach(() => {
    givenAllSucceed();
  });

  it('제목과 부제를 보여준다', async () => {
    renderWithProviders(<DashboardPage />);

    expect(screen.getByRole('heading', { name: 'AI 사용량 대시보드' })).toBeInTheDocument();
    expect(screen.getByText('AI 구독의 사용량 및 결과(제품수)')).toBeInTheDocument();

    // 조회가 끝나기를 기다린다. 기다리지 않으면 테스트 종료 뒤 상태가 갱신돼 act() 경고가 난다.
    await screen.findByText('$18,298');
  });

  describe('KPI', () => {
    it('실제 집계 값을 포맷해 보여준다', async () => {
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText('$18,298')).toBeInTheDocument();
      /*
        설정 좌석을 **아는 구독만** 더한다 (Q-106): claude-ent 407/420 +
        Team Premium 29/30 = 436/450. Team Standard는 설정 좌석이 `null`이라
        분모에 못 들어가므로 보유 1명도 분자에서 뺀다 — 섞으면 서로 다른
        모집단의 비가 된다.
      */
      expect(screen.getByText('436 / 450')).toBeInTheDocument();
      // 잔여석은 줄일지 더 나눠줄지를 정하는 조치 대상이라 작게 함께 둔다.
      expect(screen.getByText('잔여 14석')).toBeInTheDocument();
      // `333명`은 좌석 현황 표에도 나오므로 KPI 카드 안으로 좁혀 본다.
      const activeCard = screen.getByText('활성 사용자').closest('div');
      expect(activeCard).not.toBeNull();
      expect(within(activeCard as HTMLElement).getByText('333명')).toBeInTheDocument();
    });

    it('도입률을 계산해 보여준다', async () => {
      renderWithProviders(<DashboardPage />);

      /*
        436/450 = 96.9% (Q-106). **설정 좌석 대비 보유 인원**이다.
        분모를 `배정`으로 두면 배정과 보유가 같은 값이라(Q-98) 언제나 100%가 되고,
        분자를 `사용 인원`으로 두면 **안 나눠준 좌석과 받고도 안 쓴 사람이 한
        숫자에 섞여** 어느 쪽을 손봐야 하는지 알 수 없다.
        실제 사용은 `활성 사용자` 카드와 좌석 현황 표의 `사용 인원`이 말한다.
      */
      expect(await screen.findByText(/도입률 96\.9%/)).toBeInTheDocument();
    });

    it('한도 초과자 카드를 띄우지 않는다', async () => {
      // 선결제 구독에는 한도가 없어 전 구독 합산 초과자는 뜻이 없다.
      renderWithProviders(<DashboardPage />);

      await screen.findByText(/도입률 96\.9%/);
      expect(screen.queryByText('한도 초과자')).not.toBeInTheDocument();
    });

    it('요청수를 주지 않는 구독은 토큰을 대신 보여준다', async () => {
      // ChatGPT 2종은 제공사가 요청수를 주지 않는다 (Q-25). `요청 0건`은 "안 썼다"가
      // 아니라 "모른다"이므로, 아는 숫자인 토큰으로 바꿔 센다.
      vi.mocked(fetchUsageSummary).mockResolvedValue({
        ...SUMMARY,
        requests: 0,
        tokens: 1_259_065_288,
      });
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText(/토큰 1,259,065,288/)).toBeInTheDocument();
      expect(screen.queryByText('요청 0건')).not.toBeInTheDocument();
    });

    it('요청수가 있으면 그대로 요청수를 보여준다', async () => {
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText(/요청 179,441건/)).toBeInTheDocument();
    });

    it('전월이 0이면 증감을 `신규`로 표시한다', async () => {
      // +100%로 찍으면 처음 도입한 구독이 전부 급증처럼 보인다.
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText('신규')).toBeInTheDocument();
    });

    it('실청구 미입력을 숨기지 않고 알린다', async () => {
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText('실청구 미입력')).toBeInTheDocument();
    });
  });

  describe('위젯 상태 (스텝 7 DoD)', () => {
    it('조회 중에는 로딩을 보여준다', () => {
      // 일부만 대기시키면 나머지가 테스트 종료 뒤 끝나 act() 경고가 난다. 전부 묶어 세운다.
      const pending = <T,>(): Promise<T> =>
        new Promise(() => {
          /* 영원히 대기 */
        });
      vi.mocked(fetchUsageSummary).mockReturnValue(pending());
      vi.mocked(fetchSpendTrend).mockReturnValue(pending());
      vi.mocked(fetchSpendByDivision).mockReturnValue(pending());
      vi.mocked(fetchSpendByModel).mockReturnValue(pending());
      vi.mocked(fetchSpendByProduct).mockReturnValue(pending());
      vi.mocked(fetchSpendBySubscription).mockReturnValue(pending());

      renderWithProviders(<DashboardPage />);

      expect(screen.getAllByText('불러오는 중…').length).toBeGreaterThan(0);
    });

    it('오류가 나면 메시지와 다시 시도를 보여준다', async () => {
      vi.mocked(fetchSpendByModel).mockRejectedValue(
        new GasRequestError('INTERNAL_ERROR', '서버 처리 중 오류가 발생했습니다.'),
      );
      renderWithProviders(<DashboardPage />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('서버 처리 중 오류가 발생했습니다.');
      expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    });

    it('다시 시도를 누르면 재조회한다', async () => {
      const user = userEvent.setup();
      vi.mocked(fetchSpendByModel).mockRejectedValueOnce(
        new GasRequestError('NETWORK_ERROR', '서버에 연결하지 못했습니다.'),
      );
      renderWithProviders(<DashboardPage />);

      await user.click(await screen.findByRole('button', { name: '다시 시도' }));

      await waitFor(() => {
        expect(vi.mocked(fetchSpendByModel).mock.calls.length).toBeGreaterThan(1);
      });
    });

    it('집계가 없으면 무엇을 해야 하는지 알려준다', async () => {
      vi.mocked(fetchSpendByDivision).mockResolvedValue([]);
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText('표시할 데이터가 없습니다.')).toBeInTheDocument();
    });

    it('집계된 달이 1개뿐이면 추세를 읽을 수 없다고 알린다', async () => {
      vi.mocked(fetchSpendTrend).mockResolvedValue([
        { month: '2026-11', spendUsd: 18297.71, requests: 179441 },
      ]);
      renderWithProviders(<DashboardPage />);

      expect(
        await screen.findByText(/집계된 달이 1개뿐이라 추세를 읽을 수 없습니다/),
      ).toBeInTheDocument();
    });
  });

  describe('실청구 (Q-44)', () => {
    /** 시트에는 원화만 적혀 있고 USD 칸은 비어 있다 — 서버가 환산해 채운다. */
    const WITH_BILLING: UsageSummary = {
      ...SUMMARY,
      billing: {
        rows: [
          {
            subscriptionKey: 'claude-ent',
            label: 'Claude Enterprise',
            billedUsd: 25547.41,
            billedKrw: 39557216,
            isUsdDerived: true,
            isKrwDerived: false,
            note: '할인적용',
          },
        ],
        totalUsd: 25547.41,
        totalKrw: 39557216,
        hasData: true,
      },
    };

    it('입력이 없으면 무엇을 해야 하는지 알린다', async () => {
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByText(/실청구가 아직 입력되지 않았습니다/)).toBeInTheDocument();
    });

    it('구독별로 보여준다', async () => {
      vi.mocked(fetchUsageSummary).mockResolvedValue(WITH_BILLING);
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const row = await screen.findByRole('row', { name: /Claude Enterprise.*할인적용/ });
      expect(within(row).getByText(/25,547/)).toBeInTheDocument();
    });

    it('환산한 값은 `환산`이라고 밝힌다', async () => {
      // 청구서 금액처럼 보여주면, 환율이 바뎀 뒤 같은 달을 다시 열 때 숫자가 달라져
      // "청구액이 바뀐" 것으로 읽힌다.
      vi.mocked(fetchUsageSummary).mockResolvedValue(WITH_BILLING);
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(await screen.findByText('환산')).toBeInTheDocument();
    });

    it('실청구는 사용액 막대에 섞지 않는다', async () => {
      // Q-9: 표시 전용이다. 같은 막대에 섞으면 어느 쪽이 계산에 쓰이는지 모른다.
      vi.mocked(fetchUsageSummary).mockResolvedValue(WITH_BILLING);
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByRole('heading', { name: '실청구' })).toBeInTheDocument();
      expect(screen.queryByText(/수기 입력/)).not.toBeInTheDocument();
    });
  });

  describe('좌석 현황', () => {
    it('등급별로 좌석과 사용 인원을 보여준다', async () => {
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const row = screen.getByRole('row', { name: /Claude Team Premium/ });
      expect(within(row).getByText('프리미엄')).toBeInTheDocument();
      // 보유 인원과 사용 인원이 둘 다 29명이다 — 좌석을 받은 사람이 전부 썼다.
      expect(within(row).getAllByText('29명')).toHaveLength(2);
      // 29/30 = 96.7%. **설정 좌석 대비 보유 인원**이다 (Q-106) — 배정으로 나누면
      // 보유와 같은 값이라 언제나 100%가 되어 아무것도 말하지 않는다.
      expect(within(row).getByText('96.7%')).toBeInTheDocument();
    });

    it('할당 항목이 없는 구독도 배정과 잔여를 따로 보여준다', async () => {
      /*
        **이 테스트가 없어서 한 번 놓쳤다** (2026-12-22). 등급별 구독은 배정 좌석이
        설정 좌석으로 되돌아가, 아직 아무에게도 주지 않은 좌석이 **배정된 것처럼**
        찍혔다. 두 칸이 늘 같은 값이라 잔여석이 영원히 0이 된다.

        스탠다드가 맞아 보였던 것은 고쳐져서가 아니라 **그 등급엔 차이가 없었기**
        때문이다. 그래서 차이가 있는 등급으로 고정한다.
      */
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const row = screen.getByRole('row', { name: /Claude Team Premium/ });
      // 배정 29석 · 잔여 1석 (설정 30 − 배정 29). 전에는 배정도 30석이라 잔여가 0이었다.
      expect(within(row).getByText('29석')).toBeInTheDocument();
      expect(within(row).getByText('1석')).toBeInTheDocument();
    });

    it('배정 좌석과 잔여 좌석을 나란히 보여준다', async () => {
      // 미배정 좌석도 돈이 나가는 자리다. 배정만 보이면 도입률이 낮을 때
      // 안 쓰는 사람 탓인지 안 나눠준 좌석 탓인지 가려진다.
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const row = screen.getByRole('row', { name: /Claude Enterprise/ });
      expect(within(row).getByText('407석')).toBeInTheDocument();
      // 설정 420 − 배정 407 = 잔여 13석. 설정 좌석은 둘을 더하면 나온다.
      expect(within(row).getByText('13석')).toBeInTheDocument();
      expect(within(row).queryByText('420석')).not.toBeInTheDocument();
      // 407/420 = 96.9% — 보유 인원 / 설정 좌석 (Q-106). 사용 인원(333명)은
      // 같은 행의 제 칸에 그대로 남아 있다.
      expect(within(row).getByText('96.9%')).toBeInTheDocument();
      expect(within(row).getByText('333명')).toBeInTheDocument();
    });

    it('명부에 좌석이 없어 사용 인원에서 뺀 사람을 수로 적는다', async () => {
      /*
        Q-105: 분모(배정 좌석)는 명부에서 오고 분자는 로우데이터에서 왔다. 퇴사자와
        명부에 없는 자회사 사람이 섞여 **도입률이 102.3%**로 찍혔다. 이제 분자를
        명부 집합으로 거르는데, 그러면 "왜 사용 인원이 줄었지"가 된다 — 수로 적는다.
      */
      vi.mocked(fetchUsageSummary).mockResolvedValue({ ...SUMMARY, offRosterActiveCount: 9 });
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByText(/명부에 좌석이 없는 9명/)).toBeInTheDocument();
    });

    it('명부 밖 인원이 없으면 그 줄을 적지 않는다', async () => {
      // 늘 떠 있으면 배경이 되어 정작 있을 때 아무도 안 읽는다 (Q-89).
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.queryByText(/명부에 좌석이 없는/)).not.toBeInTheDocument();
    });

    it('당월은 좌석 수가 콘솔 실측이라고 밝힌다', async () => {
      /*
        Q-107: 한 칸에 출처가 둘이다. 밝히지 않으면 11월과 12월 숫자의 성격이
        다르다는 것을 알 수 없고 「왜 지난달은 콘솔과 안 맞지」가 된다.
      */
      vi.mocked(fetchUsageSummary).mockResolvedValue({
        ...SUMMARY,
        subscriptions: SUMMARY.subscriptions.map((item) =>
          item.key === 'claude-ent'
            ? { ...item, seatSource: 'api' as const, seatAssigned: 400, personCount: 400 }
            : item,
        ),
      });
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByText(/당월의/)).toHaveTextContent('콘솔 실측');
      const row = screen.getByRole('row', { name: /Claude Enterprise/ });
      // 400/420 = 95.2% · 잔여 20석 — 콘솔과 같은 숫자다.
      expect(within(row).getByText('95.2%')).toBeInTheDocument();
      expect(within(row).getByText('20석')).toBeInTheDocument();
    });

    it('실측과 명부가 다르면 차이를 적는다', async () => {
      // 숫자만 맞춰 놓고 차이를 숨기면 명부는 영영 안 채워진다.
      vi.mocked(fetchUsageSummary).mockResolvedValue({
        ...SUMMARY,
        subscriptions: SUMMARY.subscriptions.map((item) =>
          item.key === 'claude-ent'
            ? {
                ...item,
                seatSource: 'api' as const,
                seatAssigned: 400,
                personCount: 400,
                rosterSeatCount: 397,
              }
            : item,
        ),
      });
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const note = screen.getByText(/실측 400석/);
      expect(note).toHaveTextContent('명부 397석');
      expect(note).toHaveTextContent('수락 대기 중인 초대');
    });

    it('과거 달의 설정 좌석이 명부면 그렇다고 적는다', async () => {
      /*
        2026-12-28: `API연동`의 좌석수는 **현재 값 하나**라 과거 달에 쓰면 11월
        칸에 12월 숫자가 들어간다. 좌석을 필요할 때 더하는 구독은 과거 달에
        명부로 되돌아가는데, 그러면 설정 = 배정이라 **도입률이 늘 100%**가 된다.
        측정이 아니라 가정이라 적지 않으면 지표가 고장난 것으로 읽힌다.
      */
      vi.mocked(fetchUsageSummary).mockResolvedValue({
        ...SUMMARY,
        subscriptions: SUMMARY.subscriptions.map((item) =>
          item.key === 'claude-team-premium'
            ? {
                ...item,
                seatTotalSource: 'roster' as const,
                seatTotal: 18,
                seatAssigned: 18,
                personCount: 18,
              }
            : item,
        ),
      });
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByText(/지난달의/)).toHaveTextContent('기록이 없어');

      const row = screen.getByRole('row', { name: /Claude Team Premium/ });
      // 18 / 18 = 100% · 잔여 0석. 그 달에 부여된 좌석만큼 있었다고 본다.
      expect(within(row).getByText('100.0%')).toBeInTheDocument();
      expect(within(row).getByText('0석')).toBeInTheDocument();
    });

    it('설정 좌석이 시트 값이면 그 안내를 적지 않는다', async () => {
      // 계약 수량이 정해진 구독은 과거 달에도 계약 좌석 그대로다 (Q-95).
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.queryByText(/지난달의/)).not.toBeInTheDocument();
    });

    it('과거 달이면 실측 안내를 적지 않는다', async () => {
      // 늘 떠 있으면 배경이 되어 정작 당월에 아무도 안 읽는다 (Q-89).
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.queryByText(/콘솔 실측/)).not.toBeInTheDocument();
    });

    it('좌석수를 못 찾으면 0석이 아니라 설정 없음으로 알린다', async () => {
      // `API연동` 그룹 헤더가 바뀌면 조용히 null이 된다. 0석을 사실로 믿게 두면 안 된다.
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const row = screen.getByRole('row', { name: /Claude Team Standard/ });
      // 설정 칸만 `설정 없음`이다. 배정은 명부에서 세므로 `API연동`이 어긋나도 남는다 —
      // 두 칸의 출처가 다르다는 것이 여기서 드러난다.
      expect(within(row).getAllByText('설정 없음')).toHaveLength(1);
      expect(within(row).queryByText('0석')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent('API연동');
    });
  });

  describe('구독별 현황', () => {
    it('계약 상한 대비 사용률을 보여준다', async () => {
      // 420석 × $50 = $21,000 상한, $14,230 사용 → 68%
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText(/상한 \$21,000의 68%/)).toBeInTheDocument();
    });

    it('레지스트리에 없는 키는 등급 미상으로 따로 알린다', async () => {
      // 등급을 가리지 못한 사용량은 그룹 키로 들어온다 (Q-15).
      vi.mocked(fetchSpendBySubscription).mockResolvedValue([
        { label: 'claude-ent', spendUsd: 14230, requests: 120000 },
        { label: 'claude-team', spendUsd: 3500, requests: 20000 },
      ]);
      renderWithProviders(<DashboardPage />);

      expect(await screen.findByText(/등급을 가리지 못한 사용액/)).toBeInTheDocument();
    });
  });

  describe('구독 그룹 탭', () => {
    it('서버가 내려준 그룹으로 탭을 그린다', async () => {
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
      // 프론트에 5개를 박아두면 구독이 늘 때 갈리므로 서버 레지스트리로 그린다.
      expect(tabs).toEqual(['전체', 'Claude Enterprise', 'Claude Team', 'ChatGPT Enterprise']);
    });

    it('기본 선택은 전체다', async () => {
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByRole('tab', { name: '전체' })).toHaveAttribute('aria-selected', 'true');
    });

    it('탭을 바꾸면 그 구독으로 KPI를 다시 조회한다', async () => {
      // 좌석 총 시트와 사용 시트가 계정마다 다르므로 KPI의 분모도 탭마다 달라져야 한다.
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      // 기본 월은 실행 시점의 당월이라 하드코딩하면 달이 바뀔 때 테스트가 깨진다.
      const selected = screen.getByLabelText<HTMLSelectElement>('조회 월').value;

      await user.click(screen.getByRole('tab', { name: 'Claude Enterprise' }));

      await waitFor(() => {
        expect(vi.mocked(fetchUsageSummary)).toHaveBeenLastCalledWith(selected, 'claude-ent');
      });
      expect(vi.mocked(fetchSpendByDivision)).toHaveBeenLastCalledWith(selected, 'claude-ent');
      expect(vi.mocked(fetchSpendByModel)).toHaveBeenLastCalledWith(selected, 'claude-ent');
    });

    it('추이 차트도 그 구독으로 다시 조회한다', async () => {
      // 추이만 전사로 남으면 한 화면에 범위가 다른 두 숫자가 놓인다.
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      await user.click(screen.getByRole('tab', { name: 'Claude Enterprise' }));

      await waitFor(() => {
        expect(vi.mocked(fetchSpendTrend)).toHaveBeenLastCalledWith(
          expect.any(Number),
          'claude-ent',
        );
      });
    });
  });

  describe('제공사가 주지 않는 축 (Q-25)', () => {
    /**
     * 빈 차트를 그리지 않는 이유: "데이터가 없다"와 "값이 0이다"가 화면에서 같아 보인다.
     * ChatGPT Enterprise는 OpenAI가 계정별 금액 한 칸만 주므로 모델·제품으로 나눌 수 없다.
     */
    it('축이 없는 탭에서는 모델·제품 패널을 숨긴다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      expect(screen.getByText(/모델별/)).toBeInTheDocument();

      await user.click(screen.getByRole('tab', { name: 'ChatGPT Enterprise' }));

      await waitFor(() => {
        expect(screen.queryByText(/모델별/)).not.toBeInTheDocument();
      });
      expect(screen.queryByText(/제품별/)).not.toBeInTheDocument();
    });

    it('숨긴 이유를 화면에 적는다', async () => {
      // 패널만 사라지면 사람은 집계가 깨진 줄 안다. 왜 없는지가 같이 있어야 한다.
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      await user.click(screen.getByRole('tab', { name: 'ChatGPT Enterprise' }));

      // `role="note"`는 좌석 현황 경고에도 쓰여 둘이 잡힌다. 문구로 집은 뒤 문단까지 올라간다
      // (`계정별 금액만`이 `<strong>`으로 감싸여 있어 그 요소만 잡히기 때문).
      const emphasis = await screen.findByText(/계정별 금액만/);
      const note = emphasis.closest('p');
      expect(note).not.toBeNull();
      expect(note).toHaveTextContent('좌석 요금');
      expect(screen.getByText('상세 분해 없음')).toBeInTheDocument();
    });

    it('축이 있는 탭에서는 그대로 그린다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      await user.click(screen.getByRole('tab', { name: 'Claude Team' }));

      await waitFor(() => {
        // 선결제라 요청수 축이지만 패널 자체는 남는다 (Q-22).
        expect(screen.getByText('모델별 요청수')).toBeInTheDocument();
      });
      expect(screen.getByText('제품별 요청수')).toBeInTheDocument();
    });
  });

  describe('월 선택', () => {
    it('월을 바꾸면 그 월로 다시 조회한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const select = screen.getByLabelText('조회 월');
      const options = screen.getAllByRole('option');
      const earlier = options[1]?.getAttribute('value') ?? '';
      await user.selectOptions(select, earlier);

      await waitFor(() => {
        // 구독 그룹이 인자로 더해졌다. 전체 탭이면 빈 문자열이다.
        expect(vi.mocked(fetchUsageSummary)).toHaveBeenCalledWith(earlier, '');
      });
    });

    it('월을 바꿔도 선택지 목록이 그대로다', async () => {
      // 목록을 선택값 기준으로 만들면 고를 때마다 밀려 더 최근 달이 사라진다.
      // 그러면 뒤로만 갈 수 있고 되돌아올 수 없다.
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const before = screen.getAllByRole('option').map((option) => option.getAttribute('value'));
      const newest = before[0];
      const earlier = before[3] ?? '';

      await user.selectOptions(screen.getByLabelText('조회 월'), earlier);

      const after = screen.getAllByRole('option').map((option) => option.getAttribute('value'));
      expect(after).toEqual(before);
      // 가장 최근 달이 여전히 선택지에 있어야 되돌아올 수 있다.
      expect(after).toContain(newest);
    });

    it('더 과거로 두 번 이동해도 되돌아올 수 있다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const options = screen.getAllByRole('option').map((option) => option.getAttribute('value'));
      const newest = options[0] ?? '';
      const select = screen.getByLabelText('조회 월');

      await user.selectOptions(select, options[5] ?? '');
      await user.selectOptions(select, options[9] ?? '');
      await user.selectOptions(select, newest);

      await waitFor(() => {
        expect(vi.mocked(fetchUsageSummary)).toHaveBeenLastCalledWith(newest, '');
      });
    });

    it('당월보다 미래 달은 선택지에 없다', async () => {
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const values = screen.getAllByRole('option').map((option) => option.getAttribute('value'));
      const now = new Date();
      const currentMonth = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      expect(values.every((value) => (value ?? '') <= currentMonth)).toBe(true);
    });

    it('당월도 고를 수 있다', async () => {
      // 선택지의 최신 월까지 전월로 끊으면 **이번 달 집계를 아예 볼 수 없다.**
      // 트리거가 당월을 매일 다시 집계하므로 데이터는 있다.
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const now = new Date();
      const currentMonth = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const values = screen.getAllByRole('option').map((option) => option.getAttribute('value'));

      expect(values).toContain(currentMonth);
    });

    it('기본 선택은 당월이다', async () => {
      /*
        전에는 전월이었다 (Q-27). 달 초의 빈 화면을 막으려던 것인데, 그 대가로
        달의 나머지 29일 동안 **지난달이 최신인 줄 알고 보는** 사고가 났다 (Q-99).
        빈 화면은 월을 한 번 고르면 되돌아오지만, 틀린 달을 보고 있다는 것은
        화면이 말해주지 않는다.
      */
      renderWithProviders(<DashboardPage />);
      await screen.findByText('$18,298');

      const now = new Date();
      const currentMonth = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      expect(screen.getByLabelText<HTMLSelectElement>('조회 월').value).toBe(currentMonth);
    });
  });
});

describe('등급이 갈린 선결제 탭', () => {
  beforeEach(() => {
    givenAllSucceed();
  });

  it('다른 탭과 **같은 카드 세 장**을 보여준다', async () => {
    /*
      전에는 좌석 카드 두 장을 숨겼다 — 프리미엄·스탠다드가 따로 계약돼 합치면
      어느 등급이 남는지 모른다는 이유였다. 그런데 **`전체` 탭은 구독 8개를 이미
      합쳐 보여준다.** 거기서 괜찮은 합산이 한 그룹 안에서만 문제일 이유가 없고,
      등급별 내역은 바로 아래 좌석 현황 표에 그대로 남아 있다.
      탭마다 카드 장수가 달라지면 **탭을 옮길 때 화면이 흔들려** 같은 지표를
      비교하기 어렵다 (2026-12-22).
    */
    const user = userEvent.setup();
    renderWithProviders(<DashboardPage />);
    await screen.findByText('$18,298');

    await user.click(screen.getByRole('tab', { name: 'Claude Team' }));

    await waitFor(() => {
      expect(screen.getByText('활성 사용자')).toBeInTheDocument();
    });
    expect(screen.getByText('월 사용액')).toBeInTheDocument();
    // 좌석 현황 **표**도 그대로다 — 등급별 내역은 거기서 본다.
    expect(screen.getByRole('columnheader', { name: '보유 인원' })).toBeInTheDocument();
  });

  it('전체 탭에서는 그대로 보여준다', async () => {
    renderWithProviders(<DashboardPage />);
    await screen.findByText('$18,298');

    expect(screen.getByText('활성 사용자')).toBeInTheDocument();
    // `좌석 현황`은 카드와 표 캐션 양쪽에 나온다. 카드 쌄로 좁혀 본다.
    expect(screen.getAllByText('좌석 현황').length).toBeGreaterThan(0);
  });
});
