import { AuthProvider } from './features/auth/AuthProvider';
import { RequireAuth } from './features/auth/RequireAuth';
import { AppShell } from './features/shell/AppShell';

/**
 * 애플리케이션 루트.
 *
 * 라우터를 아직 두지 않은 이유: 스텝 4에는 화면이 셋(로그인·비밀번호 변경·셸)뿐이고
 * 전환 조건이 **URL이 아니라 인증 상태**다. 화면이 늘어나는 스텝 7에서 라우터를 도입한다.
 *
 * 최상단을 `RequireAuth`로 감싼 이유: 로그인하지 않은 사용자가 볼 수 있는 화면을
 * **기본적으로 없게** 만들기 위함이다. 공개 화면이 필요하면 그때 예외로 꺼낸다.
 * @returns 루트 엘리먼트
 */
export function App() {
  return (
    <AuthProvider>
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    </AuthProvider>
  );
}
