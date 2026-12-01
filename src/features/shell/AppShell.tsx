import { ConnectionCheck } from '../health/ConnectionCheck';
import { RequireAuth } from '../auth/RequireAuth';
import { useAuth } from '../auth/use-auth';
import { formatRole } from '../../lib/roles';
import './shell.css';

/**
 * 로그인 후 기본 화면.
 *
 * 스텝 4 범위에서는 **인증이 동작하는지 확인할 수 있는 최소 화면**만 둔다.
 * 대시보드(스텝 7)·임직원 포털(스텝 10)이 이 자리에 들어온다.
 * @returns 앱 셸 엘리먼트
 */
export function AppShell() {
  const { user, signOut } = useAuth();
  if (user === null) return null;

  return (
    <div className="shell">
      <header className="shell__header no-print">
        <div className="shell__identity">
          <strong>AI 사용량 관리</strong>
          <span className="shell__user">
            {user.email} · {formatRole(user.role)}
          </span>
        </div>
        <button className="shell__logout" type="button" onClick={() => void signOut()}>
          로그아웃
        </button>
      </header>

      <main className="container shell__main">
        <section>
          <h1 className="shell__title">로그인되었습니다</h1>
          <p className="shell__note">
            대시보드는 스텝 7에서 추가됩니다. 현재는 인증·권한 동작 확인 단계입니다.
          </p>
        </section>

        {/* 관리자에게만 보이는 영역. 서버도 같은 action을 ADMIN으로 막고 있다. */}
        <RequireAuth requiredRole="ADMIN">
          <section className="shell__admin">
            <h2 className="shell__subtitle">관리자 영역</h2>
            <ConnectionCheck />
          </section>
        </RequireAuth>
      </main>
    </div>
  );
}
