import type { ReactNode } from 'react';
import { hasRole } from '../../lib/roles';
import type { Role } from '../../types/auth';
import { ChangePasswordForm } from './ChangePasswordForm';
import { LoginForm } from './LoginForm';
import { useAuth } from './use-auth';
import './auth.css';

/** `RequireAuth`의 입력. */
type RequireAuthProps = {
  /** 접근에 필요한 최소 역할. 생략하면 로그인만 요구한다 */
  readonly requiredRole?: Role;
  /** 접근이 허용될 때 보여줄 내용 */
  readonly children: ReactNode;
};

/**
 * 보호 라우트. 로그인·비밀번호 변경·권한을 차례로 확인한 뒤 자식을 렌더링한다.
 *
 * ⚠️ **이것은 화면 전환일 뿐 보안 장치가 아니다.** 실제 차단은 GAS가 action마다 수행한다
 * (`gas/main.gs`의 `authorize_`). 프론트 가드만 믿으면 API를 직접 호출해 우회할 수 있다
 * (CLAUDE.md 5절 3항).
 *
 * 순서가 중요한 이유: 비밀번호 변경 확인을 권한 확인보다 **먼저** 해야 한다.
 * 임시 비밀번호 상태의 관리자가 대시보드를 먼저 보게 되면 강제 변경이 무력화된다.
 * @param props 컴포넌트 입력
 * @param props.requiredRole 접근에 필요한 최소 역할. 생략하면 로그인만 요구한다
 * @param props.children 접근이 허용될 때 보여줄 내용
 * @returns 상태에 맞는 화면
 */
export function RequireAuth({ requiredRole, children }: RequireAuthProps) {
  const { status, user } = useAuth();

  if (status === 'loading') {
    return (
      <div className="auth-shell">
        <p className="auth-loading" role="status">
          세션을 확인하는 중…
        </p>
      </div>
    );
  }

  /*
    임시 공개가 열려 있으면 로그인 없이 통과시킨다. 여기서 막으면 서버는
    허용하는데 화면만 막는 상태가 된다.
    권한 검사(`requiredRole`)를 건너뛰는 것이 **위험하지 않은 이유**: 손님은
    서버가 `guestReadable`로 표시한 조회 라우트만 부를 수 있다. 나머지는 화면이
    들여보내도 GAS가 `UNAUTHORIZED`를 돌려준다 (CLAUDE.md §5.3).
  */
  if (status === 'guest') {
    return <>{children}</>;
  }

  if (status === 'anonymous' || user === null) {
    return <LoginForm />;
  }

  if (user.mustChangePassword) {
    return <ChangePasswordForm isForced />;
  }

  if (requiredRole !== undefined && !hasRole(user.role, requiredRole)) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <h1 className="auth-card__title">접근 권한 없음</h1>
          <p className="auth-card__subtitle">
            이 화면은 총무팀 관리자만 볼 수 있습니다. 권한이 필요하면 총무팀에 문의하세요.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
