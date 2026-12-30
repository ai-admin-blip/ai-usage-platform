import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { RosterCleanupPage } from './RosterCleanupPage';
import { applyRosterCleanup, fetchResignedInActive } from '../../api/roster';
import type { ResignedInActive } from '../../types/roster';

vi.mock('../../api/roster');

const TARGETS: ResignedInActive = {
  activeCount: 480,
  resignedCount: 12,
  nameMismatchCount: 1,
  // 퇴사일이 아직 오지 않아 **지우지 않는** 사람. 아직 재직 중이다 (Q-104).
  futureCount: 1,
  futureRows: [
    {
      email: 'leaving@thesmc.co.kr',
      name: '이예정',
      activeName: '이예정',
      nameMatches: true,
      activeRowNumbers: [91],
      leftRowNumbers: [5],
      leftDate: '2026-12-31',
      seatKeys: ['claude-ent'],
    },
  ],
  // 퇴사자 명부에는 있는데 재직자 명부에서 못 찾은 수. 대부분은 이미 정리된 사람이다.
  notInActiveCount: 9,
  // 지금 서버는 사람을 골라 지울 수 있다 (Q-87).
  supportsSelection: true,
  rows: [
    {
      email: 'gone@thesmc.co.kr',
      name: '홍길동',
      activeName: '홍길동',
      nameMatches: true,
      activeRowNumbers: [42],
      leftRowNumbers: [3],
      leftDate: '2026. 12. 1',
      // 좌석이 남아 있으면 그게 그대로 매달 나가는 돈이다 (Q-20).
      seatKeys: ['claude-team-premium'],
    },
    {
      email: 'renamed@thesmc.co.kr',
      name: '김주연B',
      activeName: '김주연',
      nameMatches: false,
      activeRowNumbers: [77, 78],
      // 퇴사자 명부에 행이 없다 → 옮길 곳이 없어 지우지도 않는다.
      leftRowNumbers: [],
      leftDate: '',
      seatKeys: [],
    },
  ],
};

describe('RosterCleanupPage', () => {
  beforeEach(() => {
    vi.mocked(fetchResignedInActive).mockResolvedValue(TARGETS);
    vi.mocked(applyRosterCleanup).mockResolvedValue({
      deletedRows: 1,
      people: TARGETS.rows,
      skipped: false,
      movedCells: 12,
      movedRows: 1,
      moveFailures: [
        { email: 'renamed@thesmc.co.kr', name: '김주연B', reason: '퇴사자 명부 행을 찾지 못함' },
      ],
      unmatchedCells: [{ rowNumber: 3, group: 'Claude Team Premium', header: '부여월' }],
    });
  });

  it('이름이 달라도 대상에서 빼지 않고 표시만 단다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    // 맞추는 키는 이메일이다. 이름으로 빼면 개명·오타 하나로 좌석 요금이 계속 쌓인다 (Q-35).
    const row = await screen.findByRole('rowheader', { name: /김주연B/ });
    expect(row).toHaveTextContent('재직자 명부: 김주연');
    expect(screen.getByText(/성명이 다릅니다/)).toBeInTheDocument();
  });

  it('좌석이 남은 사람 수를 맨 위에서 센다 — 그게 매달 나가는 돈이다', async () => {
    renderWithProviders(<RosterCleanupPage />);
    expect(await screen.findByText(/매달 요금이 계상됩니다/)).toBeInTheDocument();
  });

  it('확인을 거치지 않으면 지우지 않는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(applyRosterCleanup).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '취소' }));
    expect(applyRosterCleanup).not.toHaveBeenCalled();
  });

  it('확인하면 지우고 재집계가 필요하다고 알린다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    await waitFor(() => {
      expect(applyRosterCleanup).toHaveBeenCalled();
    });
    // 지우면 과거 달 좌석 요금이 빠진다. 말하지 않으면 숫자가 왜 바뀌었는지 모른다.
    const done = await screen.findByRole('status');
    expect(done).toHaveTextContent('12칸');
    expect(done).toHaveTextContent('재집계해주세요');
  });

  it('지운 뒤 목록을 다시 조회한다 — 옛 목록이 남으면 또 지우려 한다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    await waitFor(() => {
      expect(vi.mocked(fetchResignedInActive).mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('지울 것이 없으면 그렇게 말한다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...TARGETS,
      rows: [],
      nameMismatchCount: 0,
      futureCount: 0,
      futureRows: [],
      notInActiveCount: 0,
    });
    renderWithProviders(<RosterCleanupPage />);

    expect(await screen.findByText(/지울 것이 없습니다/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /옮기고 지우기/ })).not.toBeInTheDocument();
  });

  it('퇴사일이 아직 안 온 사람을 목록으로 보여준다 — 수만 세고 버리지 않는다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    /*
      Q-104: 전에는 수만 세고 사람을 버렸다. 양쪽 명부에 다 있는데 화면 어디에도
      없으면 명부가 틀린 줄 알고 **고칠 수 없는 것을 고치려 한다.**
    */
    expect(await screen.findByRole('rowheader', { name: '이예정' })).toBeInTheDocument();
    expect(screen.getByText('leaving@thesmc.co.kr')).toBeInTheDocument();
    expect(screen.getByText('2026-12-31')).toBeInTheDocument();
  });

  it('퇴사 예정자만 있으면 「지울 것이 없다」로 끝내지 않는다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...TARGETS,
      rows: [],
      nameMismatchCount: 0,
    });
    renderWithProviders(<RosterCleanupPage />);

    // 아래에 사람이 보이는데 위에서 「없다」고 하면 화면이 스스로를 부정한다.
    expect(await screen.findByRole('rowheader', { name: '이예정' })).toBeInTheDocument();
    expect(screen.queryByText(/남아 있지 않습니다/)).not.toBeInTheDocument();
    expect(screen.getByText(/지금 지울 사람은 없습니다/)).toBeInTheDocument();
  });

  it('구버전 백엔드면 퇴사 예정자를 고를 수 없다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    await screen.findByRole('rowheader', { name: '이예정' });
    /*
      그 서버는 이메일을 받고도 후보에 없어 **조용히 버린다** (Q-110). 체크는 되는데
      아무 일도 안 일어나는 것이 되돌릴 수 없는 작업 옆에서 가장 혼란스럽다.
    */
    expect(screen.queryByRole('checkbox', { name: '이예정 선택' })).not.toBeInTheDocument();
    expect(screen.getByText(/퇴사일 전에 미리 정리하려면/)).toBeInTheDocument();
  });

  it('아무도 못 찾았으면 이메일을 대조하라고 말한다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...TARGETS,
      rows: [],
      nameMismatchCount: 0,
      futureCount: 0,
      futureRows: [],
      notInActiveCount: 12,
    });
    renderWithProviders(<RosterCleanupPage />);

    /*
      맞추는 키가 사내이메일 하나라(Q-35), 철자가 다르면 양쪽에 다 있는 사람도
      안 걸린다. 그때 「남아 있지 않습니다」는 사실이 아니라 **못 찾았다는 뜻**이다.
    */
    expect(await screen.findByText(/이메일을 대조해주세요/)).toBeInTheDocument();
  });

  it('옮길 곳이 없는 사람은 행에 표시를 단다 — 지우지 않기 때문이다', async () => {
    renderWithProviders(<RosterCleanupPage />);
    // 옮기지 못한 값을 지우는 것은 "일부만 성공"이 아니라 그냥 데이터 유실이다.
    expect(await screen.findByText('옮길 곳 없음')).toBeInTheDocument();
  });

  it('퇴사일이 미래라 지우지 않는 인원을 알린다', async () => {
    renderWithProviders(<RosterCleanupPage />);
    // 숫자가 안 맞는데 이유가 화면에 없으면 기능이 고장난 줄 안다.
    expect(
      await screen.findByRole('heading', { name: /퇴사일이 아직 오지 않은 사람/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/아래에 따로/)).toBeInTheDocument();
  });

  it('퇴사일을 못 읽어도 제외하지 않고 미상으로 적는다', async () => {
    renderWithProviders(<RosterCleanupPage />);
    // 빈 칸 하나가 사람을 조용히 숨기면 안 된다.
    expect(await screen.findByRole('rowheader', { name: /김주연B/ })).toBeInTheDocument();
    expect(screen.getByText('미상')).toBeInTheDocument();
  });

  it('옮기지 못한 사람과 통하지 않은 칸을 결과에 남긴다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    // 조용히 버리면 한도 값이 어디로 갔는지 모른 채 사라진다.
    expect(await screen.findByText(/재직자 명부에 그대로/)).toBeInTheDocument();
    expect(screen.getByText(/Claude Team Premium · 부여월/)).toBeInTheDocument();
  });

  it('자동으로 지워지지 않는다는 것을 화면에 적는다', async () => {
    renderWithProviders(<RosterCleanupPage />);
    // 자동으로 지워지는 줄 알면 이 화면을 안 열고, 안 열면 요금이 계속 쌓인다.
    expect(await screen.findByText(/직접 눌러야 합니다/)).toBeInTheDocument();
  });
});

describe('RosterCleanupPage — 선택 (Q-87)', () => {
  beforeEach(() => {
    vi.mocked(fetchResignedInActive).mockResolvedValue(TARGETS);
    vi.mocked(applyRosterCleanup).mockResolvedValue({
      deletedRows: 1,
      people: TARGETS.rows,
      skipped: false,
      movedCells: 12,
      movedRows: 1,
      selectedCount: 1,
    });
  });

  it('아무도 고르지 않으면 지울 수 없다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    // 전부 아니면 아무것도가 아니다 — 고른 사람만 지운다.
    expect(await screen.findByRole('button', { name: /옮기고 지우기/ })).toBeDisabled();
  });

  it('고른 사람만 서버로 보낸다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    await waitFor(() => {
      expect(applyRosterCleanup).toHaveBeenCalledWith(['gone@thesmc.co.kr']);
    });
  });

  it('확인 창에 고른 사람의 이름을 적는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));
    await user.click(screen.getByRole('button', { name: /옮기고 지우기/ }));

    // 숫자만 적으면 체크를 잘못 눌렀을 때 되돌아볼 자리가 없다 (§5.4).
    expect(screen.getByRole('alertdialog')).toHaveTextContent('홍길동');
  });

  it('옮길 곳이 없는 사람은 고를 수 없다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    // 서버도 지우지 않으므로 눌러 놓고 실패를 보게 하지 않는다 (Q-41).
    expect(await screen.findByRole('checkbox', { name: '김주연B 선택' })).toBeDisabled();
  });

  it('구버전 백엔드면 체크박스를 숨기고 전원이 지워진다고 적는다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...TARGETS,
      supportsSelection: undefined,
    });
    renderWithProviders(<RosterCleanupPage />);

    // 고른 척하고 전원이 지워지는 것이 가장 나쁘다 — 말과 결과를 맞춘다.
    expect(await screen.findByText(/위 목록 전원/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: '홍길동 선택' })).not.toBeInTheDocument();
  });

  it('구버전 백엔드에는 고른 목록을 보내지 않는다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...TARGETS,
      supportsSelection: undefined,
    });
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('button', { name: /옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    // 구버전은 `emails`를 모르고 전원을 지운다. 보내면 말과 결과가 어긋난다.
    await waitFor(() => {
      expect(applyRosterCleanup).toHaveBeenCalledWith(undefined);
    });
  });
});

describe('RosterCleanupPage — 퇴사 예정자 선택 (Q-110)', () => {
  /** 퇴사 예정자도 골라 지울 수 있는 서버. */
  const WITH_FUTURE: ResignedInActive = { ...TARGETS, supportsFutureSelection: true };

  beforeEach(() => {
    vi.mocked(fetchResignedInActive).mockResolvedValue(WITH_FUTURE);
    vi.mocked(applyRosterCleanup).mockResolvedValue({
      deletedRows: 1,
      people: WITH_FUTURE.futureRows ?? [],
      skipped: false,
      movedCells: 8,
      movedRows: 1,
      selectedCount: 1,
      futureDeletedCount: 1,
    });
  });

  it('서버가 받아주면 퇴사 예정자도 고를 수 있다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    expect(await screen.findByRole('checkbox', { name: '이예정 선택' })).toBeEnabled();
  });

  it('아무도 고르지 않으면 누를 수 없다', async () => {
    renderWithProviders(<RosterCleanupPage />);

    expect(await screen.findByRole('button', { name: /미리 옮기고 지우기/ })).toBeDisabled();
  });

  it('고른 사람만 서버로 보낸다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '이예정 선택' }));
    await user.click(screen.getByRole('button', { name: /미리 옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    // 위 목록의 사람이 섞여 들어가면 두 표 사이의 선이 무너진다 (Q-104).
    await waitFor(() => {
      expect(applyRosterCleanup).toHaveBeenCalledWith(['leaving@thesmc.co.kr']);
    });
  });

  it('확인 창이 퇴사일이 안 왔다는 것과 비용이 빠진다는 것을 적는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '이예정 선택' }));
    await user.click(screen.getByRole('button', { name: /미리 옮기고 지우기/ }));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('이예정');
    expect(dialog).toHaveTextContent(/퇴사일이 아직 오지\s*않았습니다/);
    expect(dialog).toHaveTextContent(/이번 달 비용에서도 빠집니다/);
  });

  it('누르기 전에 비용이 빠진다는 것을 적는다', async () => {
    // 결과에서 알게 하면 이미 되돌릴 수 없다.
    renderWithProviders(<RosterCleanupPage />);

    expect(await screen.findByText(/이번 달 비용 집계에서 빠집니다/)).toBeInTheDocument();
  });

  it('앞당겨 지운 인원을 결과에도 적는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '이예정 선택' }));
    await user.click(screen.getByRole('button', { name: /미리 옮기고 지우기/ }));
    await user.click(screen.getByRole('button', { name: '옮기고 지운다' }));

    // 금액이 줄어든 뒤 「왜 줄었나」를 되짚는 자리는 여기다.
    expect(await screen.findByText(/퇴사일이 아직 오지 않은 사람입니다/)).toBeInTheDocument();
  });

  it('옮길 곳이 없는 퇴사 예정자는 고를 수 없다', async () => {
    vi.mocked(fetchResignedInActive).mockResolvedValue({
      ...WITH_FUTURE,
      futureRows: [{ ...(WITH_FUTURE.futureRows ?? [])[0]!, leftRowNumbers: [] }],
    });
    renderWithProviders(<RosterCleanupPage />);

    // 서버도 옮기지 못한 사람은 지우지 않는다 (Q-41과 같은 판단).
    expect(await screen.findByRole('checkbox', { name: '이예정 선택' })).toBeDisabled();
  });

  it('두 표의 선택이 서로 섞이지 않는다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RosterCleanupPage />);

    await user.click(await screen.findByRole('checkbox', { name: '홍길동 선택' }));

    // 위를 골랐다고 아래 버튼이 살아나면, 어느 표가 지워지는지 화면이 말해주지 못한다.
    expect(screen.getByRole('button', { name: /미리 옮기고 지우기/ })).toBeDisabled();
  });
});
