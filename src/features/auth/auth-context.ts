import { createContext } from 'react';
import type { SessionUser } from '../../types/auth';

/**
 * 인증 상태.
 *
 * `guest`는 **임시 공개**가 열려 있어 로그인 없이 들어온 상태다. `authenticated`와
 * 섞지 않는 이유: 그 둘은 **할 수 있는 일이 다르다.** 손님은 조회만 되고,
 * 서버도 그렇게 막는다 — 한 값으로 묶으면 화면이 쓸 수 없는 메뉴를 보여주게 된다.
 *
 * `loading`을 별도 상태로 두는 이유: 새로고침 직후에는 저장된 토큰이 아직 유효한지 모른다.
 * 이때 `anonymous`로 취급하면 **로그인 화면이 한 번 깜빡였다가** 사라져 불쾌하고,
 * `authenticated`로 취급하면 만료된 세션으로 화면을 그리게 된다.
 */
export type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'guest';

/** 인증 컨텍스트가 제공하는 값. */
export type AuthContextValue = {
  /** 현재 인증 상태 */
  readonly status: AuthStatus;
  /** 로그인한 사용자. 비로그인·손님 상태면 null */
  readonly user: SessionUser | null;
  /**
   * 임시 공개가 열려 있으면 남은 시간(분). 닫혀 있으면 `null`.
   *
   * 로그인한 관리자에게도 채워 준다 — 열린 줄 모르고 둔 것이 가장 위험하므로
   * 어느 화면에서든 배너를 띄울 수 있어야 한다.
   */
  readonly guestMinutesLeft: number | null;
  /** 마지막 인증 작업의 오류 메시지. 없으면 null */
  readonly error: string | null;
  /** 로그인·비밀번호 변경 요청이 진행 중인지 */
  readonly isSubmitting: boolean;
  /**
   * 로그인한다.
   * @param email 사내 이메일
   * @param password 비밀번호
   * @returns 성공하면 `true`. 실패하면 `false`이고 `error`에 메시지가 담긴다
   */
  readonly signIn: (email: string, password: string) => Promise<boolean>;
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
  /**
   * 임시 공개 상태를 서버에 다시 묻는다.
   * @returns 완료 Promise
   */
  readonly refreshGuestAccess: () => Promise<void>;
  /**
   * 손님 상태를 나와 로그인 화면으로 간다.
   *
   * 임시 공개를 끔지는 않는다 — 이 브라우저가 로그인하고 싶을 뿐이고,
   * 스위치는 관리자가 설정에서 닫는다.
   * @returns 없음
   */
  readonly exitGuest: () => void;
};

/**
 * 인증 컨텍스트.
 *
 * 기본값을 `null`로 두고 `useAuth`에서 던지는 이유: 기본 객체를 넣어 두면
 * `<AuthProvider>` 밖에서 쓴 실수가 "로그인 안 된 상태"로 조용히 동작한다.
 */
export const AuthContext = createContext<AuthContextValue | null>(null);
