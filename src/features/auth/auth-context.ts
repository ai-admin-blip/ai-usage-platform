import { createContext } from 'react';
import type { SessionUser } from '../../types/auth';

/**
 * 인증 상태.
 *
 * `loading`을 별도 상태로 두는 이유: 새로고침 직후에는 저장된 토큰이 아직 유효한지 모른다.
 * 이때 `anonymous`로 취급하면 **로그인 화면이 한 번 깜빡였다가** 사라져 불쾌하고,
 * `authenticated`로 취급하면 만료된 세션으로 화면을 그리게 된다.
 */
export type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

/** 인증 컨텍스트가 제공하는 값. */
export type AuthContextValue = {
  /** 현재 인증 상태 */
  readonly status: AuthStatus;
  /** 로그인한 사용자. 비로그인 상태면 null */
  readonly user: SessionUser | null;
  /** 마지막 인증 작업의 오류 메시지. 없으면 null */
  readonly error: string | null;
  /** 로그인·비밀번호 변경 요청이 진행 중인지 */
  readonly isSubmitting: boolean;
  /**
   * 로그인한다.
   * @param email 사내 이메일
   * @param password 비밀번호
   * @returns 완료 Promise (실패 시 `error`에 메시지가 담긴다)
   */
  readonly signIn: (email: string, password: string) => Promise<void>;
  /**
   * 로그아웃한다.
   * @returns 완료 Promise
   */
  readonly signOut: () => Promise<void>;
  /**
   * 비밀번호를 변경한다. 성공하면 새 토큰으로 교체된다.
   * @param currentPassword 현재 비밀번호
   * @param newPassword 새 비밀번호
   * @returns 완료 Promise (실패 시 `error`에 메시지가 담긴다)
   */
  readonly submitNewPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /**
   * 오류 메시지를 지운다.
   * @returns 없음
   */
  readonly clearError: () => void;
};

/**
 * 인증 컨텍스트.
 *
 * 기본값을 `null`로 두고 `useAuth`에서 던지는 이유: 기본 객체를 넣어 두면
 * `<AuthProvider>` 밖에서 쓴 실수가 "로그인 안 된 상태"로 조용히 동작한다.
 */
export const AuthContext = createContext<AuthContextValue | null>(null);
