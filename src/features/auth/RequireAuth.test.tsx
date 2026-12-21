import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from './AuthProvider';
import { RequireAuth } from './RequireAuth';
import { changePassword, fetchCurrentUser, login, logout } from '../../api/auth';
import { GasRequestError } from '../../api/gas-client';
import type { Role } from '../../types/auth';

import { fetchGuestAccess } from '../../api/guest-access';

vi.mock('../../api/auth');
vi.mock('../../api/guest-access');

/** 닫힌 상태의 임시 공개 응답. */
const LOCKED = { isOpen: false, untilIso: '', remainingMinutes: 0, maxMinutes: 240 };

const SECRET = '관리자 전용 내용';

/**
 * 세션 복원 응답을 지정한 사용자로 고정한다.
 * @param role 사용자 역할
 * @param mustChangePassword 강제 변경 대기 여부
 * @returns 없음
 */
function givenStoredSession(role: Role, mustChangePassword = false): void {
  window.sessionStorage.setItem('ai-usage-platform.session-token', 'stored-token');
  vi.mocked(fetchCurrentUser).mockResolvedValue({
    email: 'someone@thesmc.co.kr',
    role,
    mustChangePassword,
  });
}

/**
 * 관리자 전용 영역을 렌더링한다.
 * @returns 없음
 */
function renderAdminArea(): void {
  render(
    <AuthProvider>
      <RequireAuth requiredRole="ADMIN">
        <p>{SECRET}</p>
      </RequireAuth>
    </AuthProvider>,
  );
}

describe('RequireAuth', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(logout).mockResolvedValue({ loggedOut: true });
    // 기본은 잠김이다. 열린 상태를 기본값으로 두면 다른 테스트가 조용히 통과한다.
    vi.mocked(fetchGuestAccess).mockResolvedValue(LOCKED);
  });

  it('토큰이 없으면 로그인 화면을 보여준다', () => {
    renderAdminArea();

    expect(screen.getByLabelText('사내 이메일')).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('세션을 확인하는 동안에는 로그인 화면을 깜빡이지 않는다', async () => {
    givenStoredSession('ADMIN');
    renderAdminArea();

    // 저장된 토큰이 유효한지는 서버만 안다. 확인 전에 로그인 폼을 보여주면
    // 정상 사용자에게 화면이 한 번 번쩍였다가 사라진다.
    expect(screen.getByRole('status')).toHaveTextContent('세션을 확인하는 중');
    expect(screen.queryByLabelText('사내 이메일')).not.toBeInTheDocument();

    // 복원이 끝날 때까지 기다린다. 기다리지 않으면 테스트가 끝난 뒤 상태가 갱신돼
    // React가 act() 경고를 낸다.
    expect(await screen.findByText(SECRET)).toBeInTheDocument();
  });

  it('만료된 토큰이면 버리고 로그인 화면으로 보낸다', async () => {
    window.sessionStorage.setItem('ai-usage-platform.session-token', 'expired-token');
    vi.mocked(fetchCurrentUser).mockRejectedValue(
      new GasRequestError('UNAUTHORIZED', '세션이 만료되었습니다.'),
    );

    renderAdminArea();

    expect(await screen.findByLabelText('사내 이메일')).toBeInTheDocument();
    // 붙들고 있으면 이후 모든 요청이 실패하므로 즉시 폐기해야 한다.
    expect(window.sessionStorage.getItem('ai-usage-platform.session-token')).toBeNull();
  });

  it('관리자 세션이면 보호된 내용을 보여준다', async () => {
    givenStoredSession('ADMIN');
    renderAdminArea();

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
  });

  it('임직원 세션이면 관리자 영역 대신 권한 없음을 보여준다', async () => {
    givenStoredSession('EMPLOYEE');
    renderAdminArea();

    expect(await screen.findByText('접근 권한 없음')).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('임시 비밀번호 상태면 권한과 무관하게 비밀번호 변경을 먼저 요구한다', async () => {
    // 관리자여도 강제 변경이 우선이다. 순서가 뒤집히면 임시 비밀번호로 대시보드를 볼 수 있다.
    givenStoredSession('ADMIN', true);
    renderAdminArea();

    expect(await screen.findByRole('heading', { name: '비밀번호 변경' })).toBeInTheDocument();
    expect(screen.getByLabelText('임시 비밀번호')).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('비밀번호를 변경하면 보호된 내용이 열린다', async () => {
    const user = userEvent.setup();
    givenStoredSession('ADMIN', true);
    vi.mocked(changePassword).mockResolvedValue({
      token: 'fresh-token',
      expiresInSeconds: 21600,
      user: { email: 'someone@thesmc.co.kr', role: 'ADMIN', mustChangePassword: false },
    });

    renderAdminArea();

    await user.type(await screen.findByLabelText('임시 비밀번호'), 'TempPass1234');
    await user.type(screen.getByLabelText('새 비밀번호'), 'MyNewPassword12');
    await user.type(screen.getByLabelText('새 비밀번호 확인'), 'MyNewPassword12');
    await user.click(screen.getByRole('button', { name: '비밀번호 변경' }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    // 서버가 기존 세션을 전부 끊으므로 새 토큰으로 교체돼 있어야 한다.
    expect(window.sessionStorage.getItem('ai-usage-platform.session-token')).toBe('fresh-token');
  });
});

describe('LoginForm', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    // 「아이디 저장」은 `localStorage`에 남는다. 안 비우면 앞 테스트가 뒤 테스트를 채운다.
    window.localStorage.clear();
  });

  it('로그인에 성공하면 토큰을 저장하고 보호된 내용을 보여준다', async () => {
    const user = userEvent.setup();
    vi.mocked(login).mockResolvedValue({
      token: 'new-token',
      expiresInSeconds: 21600,
      user: { email: 'admin@thesmc.co.kr', role: 'ADMIN', mustChangePassword: false },
    });

    renderAdminArea();

    await user.type(screen.getByLabelText('사내 이메일'), 'Admin@thesmc.co.kr');
    await user.type(screen.getByLabelText('비밀번호'), 'MyPassword12');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    // 폼은 입력값을 그대로 넘긴다. 이메일 정규화는 API 계층의 책임이다 (`api/auth.test.ts`).
    expect(vi.mocked(login)).toHaveBeenCalledWith('Admin@thesmc.co.kr', 'MyPassword12');
  });

  it('실패하면 서버 메시지를 그대로 보여주고 로그인 화면에 머문다', async () => {
    const user = userEvent.setup();
    vi.mocked(login).mockRejectedValue(
      new GasRequestError('INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다.'),
    );

    renderAdminArea();

    await user.type(screen.getByLabelText('사내 이메일'), 'admin@thesmc.co.kr');
    await user.type(screen.getByLabelText('비밀번호'), 'WrongPassword1');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    // 사유를 구분해 알려주면 어떤 이메일이 등록돼 있는지 알아낼 수 있다(사용자 열거).
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이메일 또는 비밀번호가 올바르지 않습니다.',
    );
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('잠금 안내는 남은 시간을 그대로 전달한다', async () => {
    const user = userEvent.setup();
    vi.mocked(login).mockRejectedValue(
      new GasRequestError(
        'ACCOUNT_LOCKED',
        '로그인 시도 횟수를 초과했습니다. 15분 후 다시 시도하세요.',
      ),
    );

    renderAdminArea();

    await user.type(screen.getByLabelText('사내 이메일'), 'admin@thesmc.co.kr');
    await user.type(screen.getByLabelText('비밀번호'), 'WrongPassword1');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('15분 후 다시 시도하세요');
  });

  describe('아이디 저장', () => {
    /**
     * 로그인에 성공하는 응답을 고정한다.
     * @returns 없음
     */
    function givenLoginSucceeds(): void {
      vi.mocked(login).mockResolvedValue({
        token: 'new-token',
        expiresInSeconds: 21600,
        user: { email: 'admin@thesmc.co.kr', role: 'ADMIN', mustChangePassword: false },
      });
    }

    it('기본은 꺼져 있다 — 공용 PC에서 남의 이메일이 보이면 안 된다', () => {
      renderAdminArea();

      expect(screen.getByLabelText('아이디 저장')).not.toBeChecked();
      expect(screen.getByLabelText('사내 이메일')).toHaveValue('');
    });

    it('체크하고 로그인에 성공하면 다음 방문에 이메일이 채워진다', async () => {
      const user = userEvent.setup();
      givenLoginSucceeds();

      const { unmount } = render(
        <AuthProvider>
          <RequireAuth requiredRole="ADMIN">
            <p>{SECRET}</p>
          </RequireAuth>
        </AuthProvider>,
      );

      await user.type(screen.getByLabelText('사내 이메일'), 'admin@thesmc.co.kr');
      await user.type(screen.getByLabelText('비밀번호'), 'MyPassword12');
      await user.click(screen.getByLabelText('아이디 저장'));
      await user.click(screen.getByRole('button', { name: '로그인' }));
      expect(await screen.findByText(SECRET)).toBeInTheDocument();

      // 다음 방문: 세션은 끊겼지만 저장한 이메일은 남아 있다.
      unmount();
      window.sessionStorage.clear();
      renderAdminArea();

      expect(await screen.findByLabelText('사내 이메일')).toHaveValue('admin@thesmc.co.kr');
      expect(screen.getByLabelText('아이디 저장')).toBeChecked();
    });

    it('로그인에 실패하면 기억하지 않는다 — 오타가 다음 방문에 채워진다', async () => {
      const user = userEvent.setup();
      vi.mocked(login).mockRejectedValue(
        new GasRequestError('INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다.'),
      );

      renderAdminArea();

      await user.type(screen.getByLabelText('사내 이메일'), 'admim@thesmc.co.kr');
      await user.type(screen.getByLabelText('비밀번호'), 'WrongPassword1');
      await user.click(screen.getByLabelText('아이디 저장'));
      await user.click(screen.getByRole('button', { name: '로그인' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();

      expect(window.localStorage.getItem('ai-usage-platform.remembered-email')).toBeNull();
    });

    it('체크를 풀면 그 자리에서 지운다 — 로그인하지 않고 떠나도 남지 않는다', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem('ai-usage-platform.remembered-email', 'admin@thesmc.co.kr');

      renderAdminArea();
      expect(await screen.findByLabelText('아이디 저장')).toBeChecked();

      await user.click(screen.getByLabelText('아이디 저장'));

      expect(window.localStorage.getItem('ai-usage-platform.remembered-email')).toBeNull();
    });

    it('비밀번호는 어디에도 저장하지 않는다 (§5.5)', async () => {
      const user = userEvent.setup();
      givenLoginSucceeds();

      renderAdminArea();

      await user.type(screen.getByLabelText('사내 이메일'), 'admin@thesmc.co.kr');
      await user.type(screen.getByLabelText('비밀번호'), 'MyPassword12');
      await user.click(screen.getByLabelText('아이디 저장'));
      await user.click(screen.getByRole('button', { name: '로그인' }));
      expect(await screen.findByText(SECRET)).toBeInTheDocument();

      /*
        키 하나만 보지 않고 저장소를 통째로 훑는 이유: 비밀번호가 **어느 칸에**
        새는지는 미리 알 수 없다. 나중에 누가 다른 키에 담아도 여기서 걸린다.
      */
      const everything = [window.localStorage, window.sessionStorage].flatMap((store) =>
        Object.keys(store).map((key) => store.getItem(key) ?? ''),
      );
      expect(everything.join('|')).not.toContain('MyPassword12');
    });
  });

  it('입력이 비어 있으면 제출할 수 없다', async () => {
    const user = userEvent.setup();
    renderAdminArea();

    const submit = screen.getByRole('button', { name: '로그인' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('사내 이메일'), 'admin@thesmc.co.kr');
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('비밀번호'), 'MyPassword12');
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
  });
});

describe('임시 공개', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(logout).mockResolvedValue({ loggedOut: true });
  });

  it('열려 있으면 로그인 없이 들어간다', async () => {
    // 여기서 막으면 서버는 허용하는데 화면만 막는 상태가 된다.
    vi.mocked(fetchGuestAccess).mockResolvedValue({
      isOpen: true,
      untilIso: '2026-12-08T12:00:00Z',
      remainingMinutes: 30,
      maxMinutes: 240,
    });

    renderAdminArea();

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
  });

  it('닫혀 있으면 로그인 화면이다', async () => {
    vi.mocked(fetchGuestAccess).mockResolvedValue(LOCKED);

    renderAdminArea();

    await waitFor(() => {
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    });
  });

  it('상태를 물어보지 못하면 잠긴 것으로 본다', async () => {
    // 모를 때 열린 쪽으로 기울면, 서버가 응답하지 않는 사이에 누구나
    // 들어오는 것처럼 보인다. 실제 차단은 서버가 하지만 거짓말을 하지 않는다.
    vi.mocked(fetchGuestAccess).mockRejectedValue(new Error('network'));

    renderAdminArea();

    await waitFor(() => {
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    });
  });
});
