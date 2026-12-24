import { VideoBackground } from './components/VideoBackground';
import { AuthProvider } from './features/auth/AuthProvider';
import { RequireAuth } from './features/auth/RequireAuth';
import { CurrencyProvider } from './features/currency/CurrencyProvider';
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
    <>
      {/*
        배경 영상은 **인증 바깥**에 둔다. 로그인 화면과 앱 화면이 같은 엘리먼트를
        써야 로그인 순간에 영상이 끊겼다 다시 시작하지 않는다 — 안쪽에 두면
        `RequireAuth`가 자식을 갈아 끼울 때 `<video>`가 언마운트된다.
      */}
      <VideoBackground />
      <AuthProvider>
        <RequireAuth>
          {/*
            통화 프로바이더를 인증 **안쪽**에 둔 이유: 환율 조회가 로그인된 세션을 요구한다.
            로그인 화면에서 호출하면 매번 UNAUTHORIZED가 난다.
          */}
          <CurrencyProvider>
            <AppShell />
          </CurrencyProvider>
        </RequireAuth>
      </AuthProvider>
    </>
  );
}
