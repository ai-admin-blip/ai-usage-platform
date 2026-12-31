import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { UsageAnalysisPage } from './UsageAnalysisPage';
import { fetchDrilldown, refreshMonth } from '../../api/usage';
import { GasRequestError } from '../../api/gas-client';
import type { DrilldownResult, PersonUsage } from '../../types/usage';

vi.mock('../../api/usage');

/**
 * 테스트용 개인 집계 행을 만든다.
 * @param overrides 덮어쓸 필드
 * @returns 개인 집계 행
 */
function person(overrides: Partial<PersonUsage>): PersonUsage {
  return {
    month: '2026-11',
    subscriptionKey: 'claude-ent',
    email: 'a@thesmc.co.kr',
    name: '홍길동',
    position: 'P',
    company: '더에스엠씨',
    division: '경영본부',
    department: '총무팀',
    spendUsd: 100,
    limitUsd: 50,
    requests: 10,
    products: { Chat: 100, ClaudeCode: 0, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    previousSpendUsd: 0,
    ...overrides,
  };
}

/** 예시 이미지에서 가져온 축약 샘플. */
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

const PEOPLE: PersonUsage[] = [
  person({
    email: 'sohyunjin@thesmc.co.kr',
    name: '소현진',
    position: 'AM',
    subscriptionKey: 'chatgpt-ent',
    division: '미래전략본부',
    department: '미래전략 비주얼크리에이티브셀',
    spendUsd: 3471.68,
    limitUsd: 50,
    products: { Chat: 16, Cowork: 57, ClaudeCode: 4, ClaudeDesign: 23, Other: 1 },
    previousSpendUsd: 3000,
  }),
  person({
    email: 'yoonjiho@thesmc.co.kr',
    name: '윤지호B',
    position: 'AM',
    subscriptionKey: 'claude-team',
    division: '미래전략본부',
    department: '미래전략 1팀',
    spendUsd: 2629.3,
    limitUsd: 50,
    products: { Chat: 2, Cowork: 14, ClaudeCode: 84, ClaudeDesign: 0, Other: 0 },
    previousSpendUsd: 0,
  }),
  person({
    email: 'kimwoongji@thesmc.co.kr',
    name: '김웅지',
    position: 'D',
    division: '경영본부',
    department: '총무팀',
    spendUsd: 2231.92,
    limitUsd: null,
    products: { Chat: 46, Cowork: 27, ClaudeCode: 16, ClaudeDesign: 0, Other: 10 },
    previousSpendUsd: 2500,
  }),
];

const RESULT: DrilldownResult = {
  month: '2026-11',
  previousMonth: '2026-10',
  groupKey: '',
  division: '',
  groups: [
    POSTPAID_GROUP,
    PREPAID_GROUP,
    {
      groupKey: 'chatgpt-ent',
      label: 'ChatGPT Enterprise',
      provider: 'openai',
      company: 'hq',
      // Q-24: 사용량 탭 금액은 크레딧 추정치라 비용은 좌석 요금에서 온다.
      billingMode: 'prepaid',
      hasCustomLimit: false,
      // Q-25: OpenAI가 계정별 금액만 준다.
      detailAxes: { product: false, model: false, requests: false },
    },
  ],
  people: PEOPLE,
};

describe('UsageAnalysisPage', () => {
  beforeEach(() => {
    vi.mocked(fetchDrilldown).mockResolvedValue(RESULT);
  });

  it('개인별 행을 보여준다', async () => {
    renderWithProviders(<UsageAnalysisPage />);

    expect(await screen.findByText('소현진')).toBeInTheDocument();
    expect(screen.getByText('윤지호B')).toBeInTheDocument();
    expect(screen.getByText('김웅지')).toBeInTheDocument();
  });

  it('이름 아래에 이메일을 함께 보여준다', async () => {
    // 총무팀은 이름으로, 티켓 문의는 이메일로 사람을 특정한다.
    renderWithProviders(<UsageAnalysisPage />);

    expect(await screen.findByText('sohyunjin@thesmc.co.kr')).toBeInTheDocument();
  });

  describe('한도 대비', () => {
    it('한도를 넘으면 금액 칸에 초과 표시를 단다', async () => {
      // 비율 열은 없앤지만 기호는 남긴다 — 없으면 `검토 필요` 필터가 골라낸 행에
      // 왜 골렸는지 흔적이 사라진다 (Q-43).
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      // 기호가 같은 칸 안에 들어 있어 텍스트로 찾지 않는다. 그 사람의 행에서 금액 칸을 집는다.
      const row = screen.getByText('소현진').closest('tr');
      expect(row).not.toBeNull();
      const spend = (row as HTMLElement).querySelector('.usage-table__spend');
      expect(spend?.className).toContain('usage-table__limit--over');
      expect(spend?.textContent).toContain('▲');
    });

    it('한도를 알 수 없으면 미상으로 두고 비율은 비운다', async () => {
      // null은 "한도 없음"이 아니라 알 수 없음이다. 0으로 바꾸면 전원이 초과로 보인다.
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('김웅지');

      expect(screen.getByText('미상')).toBeInTheDocument();
    });
  });

  it('전월이 0이면 증감을 `신규`로 표시한다', async () => {
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('윤지호B');

    expect(screen.getByText('신규')).toBeInTheDocument();
  });

  describe('제품 비중', () => {
    it('예시 이미지 순서대로 열을 둔다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
      expect(headers.slice(-5)).toEqual(['Chat', 'Cowork', 'Code', 'Design', '기타']);
    });

    it('비중의 합이 100%가 되게 계산한다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      const row = (await screen.findByText('윤지호B')).closest('tr');
      expect(row).not.toBeNull();

      // Chat 2 / Cowork 14 / Code 84 → 2% / 14% / 84%
      expect(within(row as HTMLElement).getByText('84%')).toBeInTheDocument();
    });
  });

  describe('구독 그룹 탭', () => {
    it('서버가 내려준 그룹으로 탭을 그린다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
        '전체',
        'Claude Enterprise',
        'Claude Team',
        'ChatGPT Enterprise',
      ]);
    });

    it('탭을 바꾸면 그 구독으로 다시 조회한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const selected = screen.getByLabelText<HTMLSelectElement>('조회 월').value;
      await user.click(screen.getByRole('tab', { name: 'ChatGPT Enterprise' }));

      await waitFor(() => {
        expect(vi.mocked(fetchDrilldown)).toHaveBeenLastCalledWith(selected, 'chatgpt-ent');
      });
    });
  });

  describe('설정한도 열', () => {
    it('한도가 적혀 있으면 설정한도를 보여주고 비율 열은 없다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      expect(screen.getByRole('columnheader', { name: /설정한도/ })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: /한도대비/ })).not.toBeInTheDocument();
    });

    it('한도가 적힐 줄이 없는 탭에서는 열을 그리지 않는다', async () => {
      // 좌석 요금을 한도로 읽지 않는 구독은 전 행이 `—`가 돼 자리만 차지한다.
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      // 좌석 요금을 한도로 읽지 않는 구독은 서버가 한도를 **비워서** 보낸다.
      vi.mocked(fetchDrilldown).mockResolvedValue({
        ...RESULT,
        people: PEOPLE.map((item) => ({ ...item, limitUsd: null })),
      });
      await user.click(screen.getByRole('tab', { name: 'Claude Team' }));

      await waitFor(() => {
        expect(screen.queryByRole('columnheader', { name: /설정한도/ })).not.toBeInTheDocument();
      });
      // 금액 열은 남아 있어야 한다 — 숨기는 것은 한도 열뿐이다.
      expect(screen.getByRole('columnheader', { name: /사용금액/ })).toBeInTheDocument();
    });

    it('숨긴 열로 정렬된 채로 남지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('columnheader', { name: /설정한도/ }));
      await user.click(screen.getByRole('tab', { name: 'Claude Team' }));

      // 기본 정렬(사용금액 내림차순)로 되돌아간다.
      await waitFor(() => {
        expect(screen.getByRole('columnheader', { name: /사용금액/ })).toHaveAttribute(
          'aria-sort',
          'descending',
        );
      });
    });
  });

  describe('필터와 검색', () => {
    it('본부로 거른다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.selectOptions(screen.getByLabelText('본부'), '경영본부');

      expect(screen.getByText('김웅지')).toBeInTheDocument();
      expect(screen.queryByText('소현진')).not.toBeInTheDocument();
    });

    it('본부를 바꾸면 부서 선택지가 그 본부 것만 남는다', async () => {
      // 다른 본부의 부서가 남아 있으면 결과 0건이 되어 필터가 고장난 것처럼 보인다.
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.selectOptions(screen.getByLabelText('본부'), '경영본부');

      const options = within(screen.getByLabelText('부서'))
        .getAllByRole('option')
        .map((option) => option.textContent);
      expect(options).toEqual(['전체', '총무팀']);
    });

    it('이름으로 검색한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.type(screen.getByLabelText('이름 · 이메일 검색'), '김웅');

      expect(screen.getByText('김웅지')).toBeInTheDocument();
      expect(screen.queryByText('소현진')).not.toBeInTheDocument();
    });

    it('이메일로도 검색한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.type(screen.getByLabelText('이름 · 이메일 검색'), 'yoonjiho');

      expect(screen.getByText('윤지호B')).toBeInTheDocument();
      expect(screen.queryByText('김웅지')).not.toBeInTheDocument();
    });

    it('필터 검색은 서버를 다시 때리지 않는다', async () => {
      // 타이핑할 때마다 서버를 호출하면 느리고 GAS 실행 횟수만 늘어난다.
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const before = vi.mocked(fetchDrilldown).mock.calls.length;
      await user.type(screen.getByLabelText('이름 · 이메일 검색'), '김');

      expect(vi.mocked(fetchDrilldown).mock.calls.length).toBe(before);
    });

    it('조건에 맞는 사람이 없으면 필터를 조정하라고 안내한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.type(screen.getByLabelText('이름 · 이메일 검색'), '없는사람');

      expect(
        screen.getByText('조건에 맞는 사용자가 없습니다. 필터를 조정해보세요.'),
      ).toBeInTheDocument();
    });

    it('필터 초기화로 되돌린다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.selectOptions(screen.getByLabelText('본부'), '경영본부');
      await user.click(screen.getByRole('button', { name: '필터 초기화' }));

      expect(screen.getByText('소현진')).toBeInTheDocument();
    });
  });

  describe('퇴사자 포함 (Q-110)', () => {
    /** 퇴사자 한 명을 섞은 응답. */
    const WITH_RESIGNED = {
      ...RESULT,
      people: [
        ...PEOPLE,
        person({
          email: 'gone@thesmc.co.kr',
          name: '박퇴사',
          subscriptionKey: 'claude-ent',
          isResigned: true,
          spendUsd: 42,
        }),
      ],
    };

    it('기본은 가리고 제외했다고 적는다', async () => {
      vi.mocked(fetchDrilldown).mockResolvedValue(WITH_RESIGNED);
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      expect(screen.queryByText('박퇴사')).not.toBeInTheDocument();
      expect(screen.getByText(/퇴사자 1명 제외/)).toBeInTheDocument();
    });

    it('켜면 검색으로 찾을 수 있다', async () => {
      // 과거 달 로우데이터가 있는 사람이라, 가린 채로 두면 기록이 없는 것처럼 보인다.
      const user = userEvent.setup();
      vi.mocked(fetchDrilldown).mockResolvedValue(WITH_RESIGNED);
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('checkbox', { name: /퇴사자/ }));
      await user.type(screen.getByLabelText('이름 · 이메일 검색'), '박퇴사');

      expect(screen.getByText('박퇴사')).toBeInTheDocument();
    });

    it('켜면 그 행에 퇴사 표시를 단다', async () => {
      // 섞여 있으면 한도를 올려 주거나 라이선스를 챙겨 줄 대상으로 읽힌다.
      const user = userEvent.setup();
      vi.mocked(fetchDrilldown).mockResolvedValue(WITH_RESIGNED);
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('checkbox', { name: /퇴사자/ }));

      expect(screen.getByText('퇴사')).toBeInTheDocument();
    });

    it('켜면 제외가 아니라 포함이라고 적는다', async () => {
      // 합계가 달라지는 토글이라 어느 쪽인지가 숫자만큼 중요하다.
      const user = userEvent.setup();
      vi.mocked(fetchDrilldown).mockResolvedValue(WITH_RESIGNED);
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('checkbox', { name: /퇴사자/ }));

      expect(screen.getByText(/퇴사자 1명 포함/)).toBeInTheDocument();
    });
  });

  describe('정렬', () => {
    it('기본은 사용금액 내림차순이다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const names = screen
        .getAllByRole('row')
        .slice(1, 4)
        .map((row) => row.textContent ?? '');
      expect(names[0]).toContain('소현진');
      expect(names[2]).toContain('김웅지');
    });

    it('머리글을 누르면 그 열로 정렬한다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('button', { name: /직급/ }));

      // 직급은 처음에 오름차순 — AM, AM, D
      const rows = screen
        .getAllByRole('row')
        .slice(1, 4)
        .map((row) => row.textContent ?? '');
      expect(rows[2]).toContain('김웅지');
    });

    it('같은 머리글을 다시 누르면 방향이 뒤집힌다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const header = screen.getByRole('button', { name: /사용금액/ });
      await user.click(header);

      const rows = screen
        .getAllByRole('row')
        .slice(1, 4)
        .map((row) => row.textContent ?? '');
      expect(rows[0]).toContain('김웅지');
    });

    it('정렬 상태를 스크린 리더에 알린다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.click(screen.getByRole('button', { name: /설정한도/ }));

      // 정렬 불가 열(제품 비중)은 aria-sort 속성 자체가 없어 null이다.
      // 'none'과 비교하면 그 열들까지 걸려 든다.
      const headers = screen.getAllByRole('columnheader');
      const sorted = headers.filter((cell) => {
        const value = cell.getAttribute('aria-sort');
        return value === 'ascending' || value === 'descending';
      });
      expect(sorted).toHaveLength(1);
      expect(sorted[0]?.textContent).toContain('설정한도');
    });

    it('정렬해도 서버를 다시 때리지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const before = vi.mocked(fetchDrilldown).mock.calls.length;
      await user.click(screen.getByRole('button', { name: /이름/ }));

      expect(vi.mocked(fetchDrilldown).mock.calls.length).toBe(before);
    });
  });

  describe('재집계', () => {
    it('누르면 그 달을 다시 집계하고 화면을 새로 읽는다', async () => {
      // 시트에 수기로 채운 데이터를 즉시 올리는 경로다.
      const user = userEvent.setup();
      vi.mocked(refreshMonth).mockResolvedValue({ month: '2026-11' });
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      const selected = screen.getByLabelText<HTMLSelectElement>('조회 월').value;
      const before = vi.mocked(fetchDrilldown).mock.calls.length;

      await user.click(screen.getByRole('button', { name: '재집계' }));

      await waitFor(() => {
        expect(vi.mocked(refreshMonth)).toHaveBeenCalledWith(selected);
      });
      await waitFor(() => {
        expect(vi.mocked(fetchDrilldown).mock.calls.length).toBeGreaterThan(before);
      });
    });
  });

  describe('합계', () => {
    it('필터 결과의 인원과 총액을 보여준다', async () => {
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      // 3471.68 + 2629.30 + 2231.92 = 8332.90
      expect(screen.getByText('$8,332.90')).toBeInTheDocument();
      expect(screen.getByText('3명')).toBeInTheDocument();
    });

    it('필터를 걸면 합계도 따라 줄어든다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<UsageAnalysisPage />);
      await screen.findByText('소현진');

      await user.selectOptions(screen.getByLabelText('본부'), '경영본부');

      // 남은 사람이 1명이면 그 행의 금액과 합계가 같은 값이 된다.
      // 합계 행으로 범위를 좁히지 않으면 둘 다 매칭돼 단언이 모호해진다.
      const footer = screen.getByText('합계').closest('tr');
      expect(footer).not.toBeNull();
      expect(within(footer as HTMLElement).getByText('$2,231.92')).toBeInTheDocument();
      expect(within(footer as HTMLElement).getByText('1명')).toBeInTheDocument();
    });
  });

  describe('위젯 상태', () => {
    it('오류가 나면 메시지와 다시 시도를 보여준다', async () => {
      vi.mocked(fetchDrilldown).mockRejectedValue(
        new GasRequestError('INTERNAL_ERROR', '서버 처리 중 오류가 발생했습니다.'),
      );
      renderWithProviders(<UsageAnalysisPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '서버 처리 중 오류가 발생했습니다.',
      );
      expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    });

    it('집계가 없으면 무엇을 해야 하는지 알려준다', async () => {
      vi.mocked(fetchDrilldown).mockResolvedValue({ ...RESULT, people: [] });
      renderWithProviders(<UsageAnalysisPage />);

      expect(await screen.findByText(/사전 집계를 먼저 생성해주세요/)).toBeInTheDocument();
    });
  });
});

describe('UsageAnalysisPage — 왜 안 나오는지 (Q-112)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const WITH_HIDDEN = {
    ...RESULT,
    people: [
      ...PEOPLE,
      person({ email: 'yya@thesmc.co.kr', name: '유연아', isResigned: true, spendUsd: 42 }),
      person({
        email: 'ghost@thesmc.co.kr',
        name: '(명부 없음)',
        isUnmatched: true,
        spendUsd: 7,
      }),
    ],
  };

  it('검색 결과가 비면 퇴사자라 가려졌다고 말한다', async () => {
    // 전에는 「조건에 맞는 사용자가 없습니다」라고만 해서, 기록 자체가 없는 것으로 읽혔다.
    const user = userEvent.setup();
    vi.mocked(fetchDrilldown).mockResolvedValue(WITH_HIDDEN);
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('소현진');

    await user.type(screen.getByLabelText('이름 · 이메일 검색'), '유연아');

    expect(screen.getByText(/퇴사자라 가려져 있습니다/)).toBeInTheDocument();
    expect(screen.getByText(/퇴사자 포함/)).toBeInTheDocument();
  });

  it('미매칭은 켜 보라고 하지 않고 재집계를 가리킨다', async () => {
    // 그 행에는 토글이 없다. 「퇴사자 포함」을 켜도 안 나온다.
    const user = userEvent.setup();
    vi.mocked(fetchDrilldown).mockResolvedValue(WITH_HIDDEN);
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('소현진');

    await user.type(screen.getByLabelText('이름 · 이메일 검색'), '명부 없음');

    expect(screen.getByText(/명부에서 찾히지 않아 가려져 있습니다/)).toBeInTheDocument();
  });

  it('정말 없을 때는 예전 문구 그대로다', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchDrilldown).mockResolvedValue(WITH_HIDDEN);
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('소현진');

    await user.type(screen.getByLabelText('이름 · 이메일 검색'), 'zzzz');

    expect(screen.getByText(/조건에 맞는 사용자가 없습니다/)).toBeInTheDocument();
  });

  it('되살린 행에는 재집계 필요 표시와 이유를 적는다', async () => {
    // 이름만 조용히 채우면 본부가 왜 `미지정`인지 알 수 없다.
    vi.mocked(fetchDrilldown).mockResolvedValue({
      ...RESULT,
      people: [
        ...PEOPLE,
        person({ email: 'late@thesmc.co.kr', name: '늦은명부', needsRollup: true }),
      ],
    });
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('늦은명부');

    expect(screen.getByText('재집계 필요')).toBeInTheDocument();
    expect(screen.getByText(/본부·부서는 비어 있습니다/)).toBeInTheDocument();
  });

  it('되살린 행이 없으면 안내도 없다', async () => {
    vi.mocked(fetchDrilldown).mockResolvedValue(RESULT);
    renderWithProviders(<UsageAnalysisPage />);
    await screen.findByText('소현진');

    expect(screen.queryByText('재집계 필요')).not.toBeInTheDocument();
  });
});
