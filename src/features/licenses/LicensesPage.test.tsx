import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { LicensesPage } from './LicensesPage';
import { applyLicenseChanges, fetchLicenseCandidates } from '../../api/licenses';
import type { LicenseCandidates } from '../../types/license';

vi.mock('../../api/licenses');

/** 실제 실측 모양을 축약한 샘플. */
const CANDIDATES: LicenseCandidates = {
  toRevoke: [
    {
      email: 'left1@socialmc.co.kr',
      name: '김주연B',
      division: '소셜기획본부',
      department: '기획 1실 2팀',
      leftAt: '2026. 9. 30',
      role: 'user',
    },
    {
      // 관리 역할은 API로 해지할 수 없다 — 체크 자체를 막아야 한다.
      email: 'boss@thesmc.co.kr',
      name: '관리자',
      division: '경영본부',
      department: '총무팀',
      leftAt: '2026. 11. 30',
      role: 'owner',
    },
  ],
  toGrant: [
    {
      email: 'new1@thesmc.co.kr',
      name: '신입',
      division: 'AI Labs',
      department: 'AI Labs팀',
    },
  ],
  pendingInvites: [
    {
      inviteId: 'invite_1',
      email: 'waiting@thesmc.co.kr',
      role: 'user',
      status: 'pending',
      invitedAt: '',
    },
  ],
  memberCount: 399,
};

describe('LicensesPage', () => {
  beforeEach(() => {
    vi.mocked(fetchLicenseCandidates).mockResolvedValue(CANDIDATES);
    vi.mocked(applyLicenseChanges).mockResolvedValue({ done: 1, failed: [], skipped: false });
  });

  it('해지 대상과 부여 대상을 나눠 보여준다', async () => {
    renderWithProviders(<LicensesPage />);

    expect(await screen.findByText('해지 대상 2명')).toBeInTheDocument();
    expect(screen.getByText('부여 대상 1명')).toBeInTheDocument();
  });

  it('대기 중인 초대가 좌석을 차지한다고 알린다', async () => {
    // Q-38: 수락 전에도 좌석을 먹는다. 모르면 좌석수가 안 맞는 이유를 못 찾는다.
    renderWithProviders(<LicensesPage />);

    expect(await screen.findByText('대기 중인 초대 1건')).toBeInTheDocument();
    expect(screen.getByText('수락 전에도 좌석을 차지합니다')).toBeInTheDocument();
  });

  describe('체크는 선택일 뿐 실행이 아니다 (§5.4)', () => {
    it('체크만 해서는 아무것도 호출하지 않는다', async () => {
      // 기존 GAS는 체크박스 한 번에 조직 멤버가 삭제됐다. 그 사고를 되풀이하지 않는다.
      const user = userEvent.setup();
      renderWithProviders(<LicensesPage />);
      await screen.findByText('해지 대상 2명');

      await user.click(screen.getByLabelText('김주연B 선택'));

      expect(vi.mocked(applyLicenseChanges)).not.toHaveBeenCalled();
    });

    it('실행 버튼을 눌러도 확인 단계를 한 번 더 거친다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<LicensesPage />);
      await screen.findByText('해지 대상 2명');

      await user.click(screen.getByLabelText('김주연B 선택'));
      await user.click(screen.getByRole('button', { name: /선택한 1명 해지/ }));

      // 확인 창이 떴을 뿐 아직 호출되지 않았다.
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(vi.mocked(applyLicenseChanges)).not.toHaveBeenCalled();
    });

    it('확인 창에서 실행을 눌러야 호출된다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<LicensesPage />);
      await screen.findByText('해지 대상 2명');

      await user.click(screen.getByLabelText('김주연B 선택'));
      await user.click(screen.getByRole('button', { name: /선택한 1명 해지/ }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: '실행' }));

      await waitFor(() => {
        expect(vi.mocked(applyLicenseChanges)).toHaveBeenCalledWith('revoke', [
          'left1@socialmc.co.kr',
        ]);
      });
    });

    it('취소하면 호출하지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<LicensesPage />);
      await screen.findByText('해지 대상 2명');

      await user.click(screen.getByLabelText('김주연B 선택'));
      await user.click(screen.getByRole('button', { name: /선택한 1명 해지/ }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: '취소' }));

      expect(vi.mocked(applyLicenseChanges)).not.toHaveBeenCalled();
    });
  });

  it('API로 해지할 수 없는 역할은 체크를 막고 사유를 적는다', async () => {
    // 눌러 놓고 실패를 보는 것보다 처음부터 못 고르게 하는 편이 낫다.
    renderWithProviders(<LicensesPage />);
    await screen.findByText('해지 대상 2명');

    expect(screen.getByLabelText('관리자 선택')).toBeDisabled();
    expect(screen.getByText(/콘솔에서 처리/)).toBeInTheDocument();
  });

  it('초대가 좌석 등급을 고를 수 없다는 것을 알린다', async () => {
    // Q-39: 화면에서 기대를 만들지 않는다.
    renderWithProviders(<LicensesPage />);
    await screen.findByText('부여 대상 1명');

    expect(screen.getByText(/남는 좌석 중 가장 낮은 등급/)).toBeInTheDocument();
  });

  it('처리 후 목록을 다시 조회한다', async () => {
    // 화면에서 행만 지우면 실패한 사람도 사라져 다시 시도할 수 없다.
    const user = userEvent.setup();
    renderWithProviders(<LicensesPage />);
    await screen.findByText('해지 대상 2명');

    await user.click(screen.getByLabelText('김주연B 선택'));
    await user.click(screen.getByRole('button', { name: /선택한 1명 해지/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: '실행' }));

    await waitFor(() => {
      expect(vi.mocked(fetchLicenseCandidates).mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('일부 실패하면 사유를 그대로 보여준다', async () => {
    vi.mocked(applyLicenseChanges).mockResolvedValue({
      done: 0,
      failed: [{ email: 'left1@socialmc.co.kr', reason: 'HTTP 400 · scim_managed' }],
      skipped: false,
    });

    const user = userEvent.setup();
    renderWithProviders(<LicensesPage />);
    await screen.findByText('해지 대상 2명');

    await user.click(screen.getByLabelText('김주연B 선택'));
    await user.click(screen.getByRole('button', { name: /선택한 1명 해지/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: '실행' }));

    expect(await screen.findByRole('status')).toHaveTextContent('scim_managed');
  });
});
