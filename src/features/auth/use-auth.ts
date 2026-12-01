import { useContext } from 'react';
import { AuthContext, type AuthContextValue } from './auth-context';

/**
 * 인증 상태와 로그인·로그아웃 동작을 가져온다.
 * @returns 인증 컨텍스트 값
 * @throws {Error} `<AuthProvider>` 밖에서 호출한 경우
 * @example
 * const { user, signOut } = useAuth();
 */
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('useAuth()는 <AuthProvider> 안에서만 사용할 수 있습니다.');
  }
  return value;
}
