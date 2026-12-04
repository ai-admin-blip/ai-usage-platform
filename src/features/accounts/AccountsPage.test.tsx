import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render-with-providers';
import { AccountsPage } from './AccountsPage';
import {
  createAccount,
  fetchAccounts,
  resetPassword,
  setAccountRole,
  unlockAccount,
} from '../../api/accounts';
import type { AccountList } from '../../types/account';

vi.mock('../../api/accounts');

/** 로그인한 사람. 화면이 prop으로 받으므로 테스트가 직접 정한다. */
const SELF = 'hoon2@thesmc.co.kr';

const ACCOUNTS: AccountList = {
  accounts: [
    {
      email: SELF,
      role: 'ADMIN',
      mustChangePassword: false,
      failCount: 0,
      lockedUntil: null,
      lastLoginAt: '2026-12-04T01:00:00.000Z',
      passwordChangedAt: '2026-12-01T01:00:00.000Z',
    },
    {
      email: 'staff@thesmc.co.kr',
      role: 'EMPLOYEE',
      mustChangePassword: true,
      failCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      passwordChangedAt: null,
    },
    {
      // 잠긴 계정 — 해제 버튼이 떠야 한다.
      email: 'locked@thesmc.co.kr',
      role: 'EMPLOYEE',
      mustChangePassword: false,
      failCount: 3,
      lockedUntil: '2099-01-01T00:00:00.000Z',
      lastLoginAt: null,
      passwordChangedAt: null,
    },
  ],
  adminCount: 1,
};

describe('AccountsPage', () => {
  beforeEach(() => {
    vi.mocked(fetchAccounts).mockResolvedValue(ACCOUNTS);
    vi.mocked(createAccount).mockResolvedValue({
      email: 'new@thesmc.co.kr',
      tempPassword: 'Ab3-Xy9-Qw',
      role: 'EMPLOYEE',
      isInMemberSheet: true,
    });
    vi.mocked(resetPassword).mockResolvedValue({
      email: 'staff@thesmc.co.kr',
      tempPassword: 'Zz1-Kk4-Mn',
    });
    vi.mocked(setAccountRole).mockResolvedValue({
      email: 'staff@thesmc.co.kr',
      role: 'ADMIN',
      previousRole: 'EMPLOYEE',
    });
    vi.mocked(unlockAccount).mockResolvedValue({
      email: 'locked@thesmc.co.kr',
      unlocked: true,
    });
  });

  it('계정 목록과 관리자 수를 보여준다', async () => {
    renderWithProviders(<AccountsPage currentEmail={SELF} />);

    expect(await screen.findByText('계정 3개')).toBeInTheDocument();
    expect(screen.getByText('관리자 1명')).toBeInTheDocument();
  });

  describe('관리자 추가', () => {
    it('역할을 관리자로 골라 발급할 수 있다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      await user.type(screen.getByLabelText('사내 이메일'), 'new@thesmc.co.kr');
      await user.selectOptions(screen.getByLabelText('역할'), 'ADMIN');
      await user.click(screen.getByRole('button', { name: '발급' }));

      await waitFor(() => {
        expect(vi.mocked(createAccount)).toHaveBeenCalledWith('new@thesmc.co.kr', 'ADMIN');
      });
    });

    it('기존 계정도 관리자로 올릴 수 있다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      const row = screen.getByRole('row', { name: /staff@thesmc.co.kr/ });
      await user.click(within(row).getByRole('button', { name: '관리자로' }));

      await waitFor(() => {
        expect(vi.mocked(setAccountRole)).toHaveBeenCalledWith('staff@thesmc.co.kr', 'ADMIN');
      });
    });
  });

  describe('임시 비밀번호는 한 번만 보인다', () => {
    it('발급하면 화면에 남고 복사할 수 있다', async () => {
      // 서버는 해시만 저장한다. 목록을 새로 고치며 지워 버리면 초기화를 다시 해야 한다.
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      await user.type(screen.getByLabelText('사내 이메일'), 'new@thesmc.co.kr');
      await user.click(screen.getByRole('button', { name: '발급' }));

      const notice = await screen.findByRole('alert');
      expect(within(notice).getByText('Ab3-Xy9-Qw')).toBeInTheDocument();
      expect(within(notice).getByText(/지금 한 번만/)).toBeInTheDocument();
      expect(within(notice).getByRole('button', { name: '복사' })).toBeInTheDocument();
    });

    it('닫기 전까지 사라지지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      await user.type(screen.getByLabelText('사내 이메일'), 'new@thesmc.co.kr');
      await user.click(screen.getByRole('button', { name: '발급' }));
      await screen.findByRole('alert');

      await user.click(screen.getByRole('button', { name: /전달했습니다/ }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('파괴적 액션은 확인을 거친다 (§5.4)', () => {
    it('초기화 버튼만 눌러서는 호출하지 않는다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      const row = screen.getByRole('row', { name: /staff@thesmc.co.kr/ });
      await user.click(within(row).getByRole('button', { name: '비밀번호 초기화' }));

      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(vi.mocked(resetPassword)).not.toHaveBeenCalled();
    });

    it('확인 창에서 실행해야 초기화된다', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      const row = screen.getByRole('row', { name: /staff@thesmc.co.kr/ });
      await user.click(within(row).getByRole('button', { name: '비밀번호 초기화' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: '실행' }));

      await waitFor(() => {
        expect(vi.mocked(resetPassword)).toHaveBeenCalledWith('staff@thesmc.co.kr');
      });
    });
  });

  describe('스스로를 잠그지 않게 막는다', () => {
    it('자기 계정에는 초기화 버튼이 없다', async () => {
      // 자기 비밀번호를 초기화하면 그 자리에서 세션이 끊긴다.
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      const row = screen.getByRole('row', { name: new RegExp(SELF) });
      expect(
        within(row).queryByRole('button', { name: '비밀번호 초기화' }),
      ).not.toBeInTheDocument();
      expect(within(row).getByText('나')).toBeInTheDocument();
    });

    it('마지막 관리자는 강등 버튼이 아예 없다', async () => {
      // 유일한 관리자가 자기 자신이라 `관리자 해제` 버튼 자체가 뜨지 않는다.
      renderWithProviders(<AccountsPage currentEmail={SELF} />);
      await screen.findByText('계정 3개');

      expect(screen.queryByRole('button', { name: '관리자 해제' })).not.toBeInTheDocument();
    });
  });

  it('잠긴 계정에만 잠금 해제가 뜬다', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountsPage currentEmail={SELF} />);
    await screen.findByText('계정 3개');

    const locked = screen.getByRole('row', { name: /locked@thesmc.co.kr/ });
    expect(within(locked).getByText('잠김')).toBeInTheDocument();

    const normal = screen.getByRole('row', { name: /staff@thesmc.co.kr/ });
    expect(within(normal).queryByRole('button', { name: '잠금 해제' })).not.toBeInTheDocument();

    await user.click(within(locked).getByRole('button', { name: '잠금 해제' }));
    await waitFor(() => {
      expect(vi.mocked(unlockAccount)).toHaveBeenCalledWith('locked@thesmc.co.kr');
    });
  });

  it('서버 오류를 그대로 보여준다', async () => {
    vi.mocked(createAccount).mockRejectedValue(new Error('이미 등록된 계정입니다'));

    const user = userEvent.setup();
    renderWithProviders(<AccountsPage currentEmail={SELF} />);
    await screen.findByText('계정 3개');

    await user.type(screen.getByLabelText('사내 이메일'), 'dup@thesmc.co.kr');
    await user.click(screen.getByRole('button', { name: '발급' }));

    expect(await screen.findByRole('status')).toHaveTextContent('이미 등록된 계정입니다');
  });
});
