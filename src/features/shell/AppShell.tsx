import { lazy, Suspense, useState } from 'react';
import { DashboardPage } from '../dashboard/DashboardPage';

/*
  대시보드만 바로 넣고 나머지 화면은 **누를 때 받는다.**
  화면이 10개가 되면서 처음 들어올 때 **안 볼 화면까지 전부** 받고 있었다.
  대시보드를 빼두는 이유: 로그인 직후 반드시 보는 화면이라 쪼개면 오히려
  빈 화면을 한 번 더 거친다.
  첫 클릭 때 청크를 받지만 그 시간은 GAS 호출(1~3초)에 묻히고, 그다음부터는
  브라우저가 가지고 있다.
*/
const UsageAnalysisPage = lazy(() =>
  import('../usage/UsageAnalysisPage').then((m) => ({ default: m.UsageAnalysisPage })),
);
const LicensesPage = lazy(() =>
  import('../licenses/LicensesPage').then((m) => ({ default: m.LicensesPage })),
);
const AccountsPage = lazy(() =>
  import('../accounts/AccountsPage').then((m) => ({ default: m.AccountsPage })),
);
const AuditPage = lazy(() => import('../audit/AuditPage').then((m) => ({ default: m.AuditPage })));
const OrgMappingPage = lazy(() =>
  import('../org-mapping/OrgMappingPage').then((m) => ({ default: m.OrgMappingPage })),
);
const MyUsagePage = lazy(() =>
  import('../me/MyUsagePage').then((m) => ({ default: m.MyUsagePage })),
);
const ExportsPage = lazy(() =>
  import('../exports/ExportsPage').then((m) => ({ default: m.ExportsPage })),
);
const LimitsPage = lazy(() =>
  import('../limits/LimitsPage').then((m) => ({ default: m.LimitsPage })),
);
const SettingsPage = lazy(() =>
  import('../settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const RosterCleanupPage = lazy(() =>
  import('../roster/RosterCleanupPage').then((m) => ({ default: m.RosterCleanupPage })),
);
import { RequireAuth } from '../auth/RequireAuth';
import { useAuth } from '../auth/use-auth';
import { formatRole } from '../../lib/roles';
import { CurrencyToggle } from '../currency/CurrencyToggle';
import { GUEST_NAV_IDS, roleForScreen } from './nav-items';
import { SideNav } from './SideNav';
import '../settings/settings.css';
import './shell.css';

/**
 * 로그인 후 기본 화면. 좌측 네비 + 본문 구조다.
 *
 * 라우터를 아직 두지 않은 이유: 구현된 화면이 대시보드 하나뿐이라 URL로 나눌 것이 없다.
 * 화면이 늘어나면(스텝 8~10) 도입한다. 그때 `activeId`가 그대로 경로가 된다.
 * @returns 앱 셸 엘리먼트
 */
export function AppShell() {
  const { user, guestMinutesLeft, signOut, exitGuest } = useAuth();
  const [activeId, setActiveId] = useState('dashboard');
  /*
    로그인하지 않았는데 여기까지 왔다면 **임시 공개로 들어온 손님**이다
    (`RequireAuth`가 그 경우에만 통과시킨다).
  */
  const isGuest = user === null;
  // 모바일 햄버거. 1024px 이상에서는 CSS가 항상 펼쳐두므로 이 상태를 무시한다.
  const [isNavOpen, setIsNavOpen] = useState(false);

  return (
    <div className="shell">
      <SideNav
        role={user === null ? 'ADMIN' : user.role}
        allowedIds={isGuest ? GUEST_NAV_IDS : undefined}
        activeId={activeId}
        isOpen={isNavOpen}
        onSelect={(id) => {
          setActiveId(id);
          // 고르고 나면 닫는다. 열린 채로 두면 모바일에서 본문이 가려 결과가 안 보인다.
          setIsNavOpen(false);
        }}
      />

      <div className="shell__main-area">
        <header className="shell__header no-print">
          <button
            className="shell__hamburger"
            type="button"
            aria-expanded={isNavOpen}
            aria-controls="app-nav"
            onClick={() => setIsNavOpen((open) => !open)}
          >
            {/* 닫힌 상태에서도 이름을 읽을 수 있게 라벨을 둔다 (아이콘만 있으면 스크린 리더가 못 읽는다). */}
            <span aria-hidden="true">{isNavOpen ? '✕' : '☰'}</span>
            <span className="visually-hidden">메뉴 {isNavOpen ? '닫기' : '열기'}</span>
          </button>

          <div className="shell__identity">
            <strong>AI 사용량 관리</strong>
            <span className="shell__user">
              {user === null
                ? '로그인 안 됨 · 임시 공개'
                : `${user.email} · ${formatRole(user.role)}`}
            </span>
          </div>
          <div className="shell__actions">
            {/* 통화 토글은 항상 오른쪽 위에 있어야 해서 헤더를 상단 고정으로 둔다. */}
            <CurrencyToggle />
            {user === null ? (
              <button className="shell__logout" type="button" onClick={exitGuest}>
                로그인
              </button>
            ) : (
              <button className="shell__logout" type="button" onClick={() => void signOut()}>
                로그아웃
              </button>
            )}
          </div>
        </header>

        {/*
          열려 있다는 사실을 **모든 화면 위에** 둔다. 설정에 들어가야 보이면
          열어둔 것을 잊는다 — 잊는 것이 이 기능의 가장 큰 위험이다.
        */}
        {guestMinutesLeft !== null && (
          <p className="guest-banner" role="status">
            <span className="guest-banner__label">🔓 임시 공개 중</span>
            <span>
              로그인 없이 조회할 수 있는 상태입니다 · 약 {guestMinutesLeft}분 뒤 자동으로 잠깁니다
            </span>
            {!isGuest && (
              <button
                type="button"
                className="guest-banner__action"
                onClick={() => setActiveId('settings')}
              >
                설정에서 잠그기
              </button>
            )}
          </p>
        )}

        {/*
          사용량 분석은 열이 14개라 1200px 상한에 가두면 가로 스크롤만 길어진다.
          그 화면만 폭 제한을 풀어 창을 꽉 쓰게 한다.
        */}
        <main
          className={
            activeId === 'usage' ? 'shell__main shell__main--wide' : 'container shell__main'
          }
        >
          {/*
            관리자 전용 화면은 여기서도 한 번 더 감싼다. 서버가 action마다 막고 있지만,
            임직원이 들어왔을 때 **빈 화면 대신 사유**를 보여주기 위함이다.
          */}
          {/*
            필요한 역할을 **화면별로** 가져온다. 전에는 전부 `ADMIN`으로 감쌀는데,
            그러면 임직원은 `내 사용량`에도 **자기 데이터를 못 본다** — 메뉴는
            보이는데 들어가면 `접근 권한 없음`이 뜨는 상태가 된다.
            서버도 `myUsage`를 `EMPLOYEE`로 열어 두고 대상 이메일을 세션에서 강제한다.
          */}
          <RequireAuth requiredRole={roleForScreen(activeId)}>
            {/*
              청크를 받는 동안 보여줄 것. 큰 스피너를 두지 않는 이유는
              보통 수백 밀리초안에 끝나 **깜빡임만 남기기** 때문이다.
            */}
            <Suspense
              fallback={
                <p className="shell__loading" role="status">
                  화면을 불러오는 중…
                </p>
              }
            >
              {renderScreen(activeId, user === null ? '' : user.email)}
            </Suspense>
          </RequireAuth>
        </main>
      </div>
    </div>
  );
}

/**
 * 화면 식별자를 컴포넌트로 바꾼다.
 *
 * `switch`로 둔 이유: 삼항을 겹치면 화면이 늘 때마다 읽기 어려워진다. 라우터를 넣으면
 * 이 함수가 그대로 경로 테이블이 된다.
 * @param activeId 선택된 화면 식별자
 * @param currentEmail 로그인한 사람의 이메일 (계정 관리 화면이 쓴다)
 * @returns 그릴 화면
 */
function renderScreen(activeId: string, currentEmail: string) {
  switch (activeId) {
    case 'usage':
      return <UsageAnalysisPage />;
    case 'licenses':
      return <LicensesPage />;
    case 'accounts':
      return <AccountsPage currentEmail={currentEmail} />;
    case 'audit':
      return <AuditPage />;
    case 'settings':
      return <SettingsPage />;
    case 'limits':
      return <LimitsPage />;
    case 'exports':
      return <ExportsPage />;
    case 'my-usage':
      return <MyUsagePage />;
    case 'org-mapping':
      return <OrgMappingPage />;
    case 'roster':
      return <RosterCleanupPage />;
    default:
      return <DashboardPage />;
  }
}
