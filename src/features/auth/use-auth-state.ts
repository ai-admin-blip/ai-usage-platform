import { useCallback, useEffect, useState } from 'react';
import { GasRequestError, setTokenProvider } from '../../api/gas-client';
import { changePassword, fetchCurrentUser, login, logout } from '../../api/auth';
import { fetchGuestAccess } from '../../api/guest-access';
import type { SessionUser } from '../../types/auth';
import type { AuthContextValue, AuthStatus } from './auth-context';
import { clearSessionToken, readSessionToken, writeSessionToken } from './session-storage';

// API 계층이 매 요청마다 토큰을 읽어갈 수 있도록 공급자를 등록한다.
// 모듈 로드 시점에 한 번만 실행되므로, 첫 요청 전에 반드시 등록돼 있다.
setTokenProvider(readSessionToken);

/**
 * 오류를 사용자에게 보여줄 문구로 바꾼다.
 *
 * 서버가 준 메시지를 그대로 쓰는 이유: `svc_login`이 이미 "이메일 또는 비밀번호가
 * 올바르지 않습니다"처럼 **사유를 구분하지 않은** 문구를 내려주기 때문이다.
 * 여기서 코드별로 다시 풀어 쓰면 사용자 열거 방어가 무너진다.
 * @param caught 잡은 오류
 * @returns 화면에 보여줄 메시지
 */
function toErrorMessage(caught: unknown): string {
  if (caught instanceof GasRequestError) return caught.message;
  return '처리 중 문제가 발생했습니다. 잠시 후 다시 시도해주세요.';
}

/**
 * 인증 상태를 관리한다.
 *
 * 컴포넌트에서 분리한 이유: `AuthProvider`가 "상태 관리 + 컨텍스트 제공 + 렌더링"을
 * 모두 맡으면 역할이 섞인다 (CLAUDE.md 4.1).
 * @returns 컨텍스트에 그대로 넣을 수 있는 인증 상태와 동작
 */
export function useAuthState(): AuthContextValue {
  const [status, setStatus] = useState<AuthStatus>(() =>
    readSessionToken() === null ? 'anonymous' : 'loading',
  );
  const [user, setUser] = useState<SessionUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [guestMinutesLeft, setGuestMinutesLeft] = useState<number | null>(null);

  /*
    임시 공개 상태를 서버에 묻는다. 실패하면 **닫힌 것으로 본다** —
    모를 때 열린 쪽으로 기울면 서버가 응답하지 않는 사이에 누구나 들어오는 것처럼
    보인다. 실제 차단은 서버가 하므로 화면이 틀려도 데이터가 나가지는 않지만,
    사람에게 거짓말을 하지 않는 편이 낫다.
  */
  const refreshGuestAccess = useCallback(async (): Promise<void> => {
    try {
      const access = await fetchGuestAccess();
      setGuestMinutesLeft(access.isOpen ? access.remainingMinutes : null);
    } catch {
      setGuestMinutesLeft(null);
    }
  }, []);

  // 새로고침 시 저장된 토큰으로 세션을 복원한다.
  // 토큰이 만료됐는지는 서버만 알 수 있으므로 `me`를 한 번 호출해 확인한다.
  useEffect(() => {
    let isCancelled = false;

    const start = async (): Promise<void> => {
      /*
        토큰이 없으면 **임시 공개가 열려 있는지 먼저 묻는다.**
        이걸 안 물으면 열어두고도 로그인 화면이 뜨다 — 서버는 허용하는데
        화면만 막아 "풀었는데 안 들어가지는" 상태가 된다.
      */
      if (readSessionToken() === null) {
        try {
          const access = await fetchGuestAccess();
          if (isCancelled) return;
          setGuestMinutesLeft(access.isOpen ? access.remainingMinutes : null);
          setStatus(access.isOpen ? 'guest' : 'anonymous');
        } catch {
          if (isCancelled) return;
          setStatus('anonymous');
        }
        return;
      }

      try {
        const restored = await fetchCurrentUser();
        if (isCancelled) return;
        setUser(restored);
        setStatus('authenticated');
        // 로그인한 관리자에게도 배너를 보여줄 수 있어야 한다.
        void refreshGuestAccess();
      } catch {
        if (isCancelled) return;
        // 만료·무효 토큰은 붙들고 있어봐야 모든 요청이 실패한다. 즉시 버린다.
        clearSessionToken();
        setUser(null);
        setStatus('anonymous');
      }
    };

    void start();
    return () => {
      isCancelled = true;
    };
  }, [refreshGuestAccess]);

  /*
    성공 여부를 돌려주는 이유: 로그인 화면이 「아이디 저장」을 **성공했을 때만**
    반영해야 한다. 실패한 값을 기억하면 오타 난 이메일이 다음 방문에 그대로
    채워져, 저장 기능이 오히려 로그인을 방해한다.
    `error` 상태로는 알 수 없다 — 호출 직후의 클로저는 갱신 전 값을 본다.
  */
  const signIn = useCallback(async (email: string, password: string): Promise<boolean> => {
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await login(email, password);
      writeSessionToken(result.token);
      setUser(result.user);
      setStatus('authenticated');
      return true;
    } catch (caught) {
      setError(toErrorMessage(caught));
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    try {
      await logout();
    } catch {
      // 서버 호출이 실패해도 로컬 토큰은 버린다. 남겨두면 "로그아웃했는데 들어가진다"가 된다.
    }
    clearSessionToken();
    setUser(null);
    setError(null);
    /*
      로그아웃했는데 임시 공개가 열려 있으면 그대로 손님으로 남는다.
      그게 열어둔 것의 뜻이다 — 여기서 로그인 화면으로 보내면 스위치가 안 먹힌 것처럼 보인다.
    */
    setStatus(guestMinutesLeft === null ? 'anonymous' : 'guest');
  }, [guestMinutesLeft]);

  const submitNewPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      setIsSubmitting(true);
      setError(null);
      try {
        const result = await changePassword(currentPassword, newPassword);
        // 서버가 기존 세션을 전부 끊으므로 **반드시** 새 토큰으로 교체해야 한다.
        writeSessionToken(result.token);
        setUser(result.user);
        setStatus('authenticated');
      } catch (caught) {
        setError(toErrorMessage(caught));
      } finally {
        setIsSubmitting(false);
      }
    },
    [],
  );

  const clearError = useCallback((): void => {
    setError(null);
  }, []);

  const exitGuest = useCallback((): void => {
    setStatus('anonymous');
  }, []);

  return {
    status,
    user,
    guestMinutesLeft,
    error,
    isSubmitting,
    signIn,
    signOut,
    submitNewPassword,
    clearError,
    refreshGuestAccess,
    exitGuest,
  };
}
