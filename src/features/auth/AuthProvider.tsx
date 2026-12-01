import type { ReactNode } from 'react';
import { AuthContext } from './auth-context';
import { useAuthState } from './use-auth-state';

/** `AuthProvider`의 입력. */
type AuthProviderProps = {
  /** 인증 컨텍스트를 사용할 하위 트리 */
  readonly children: ReactNode;
};

/**
 * 인증 상태를 하위 트리에 제공한다.
 *
 * 상태 로직을 `useAuthState`로 빼둔 이유는 CLAUDE.md 4.1(컴포넌트는 한 역할만) 때문이다.
 * 이 컴포넌트는 **연결만** 한다.
 * @param props 컴포넌트 입력
 * @param props.children 인증 컨텍스트를 사용할 하위 트리
 * @returns 컨텍스트 프로바이더
 */
export function AuthProvider({ children }: AuthProviderProps) {
  const value = useAuthState();
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
