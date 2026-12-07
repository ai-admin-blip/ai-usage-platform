import { useState } from 'react';
import { DashboardPage } from '../dashboard/DashboardPage';
import { UsageAnalysisPage } from '../usage/UsageAnalysisPage';
import { LicensesPage } from '../licenses/LicensesPage';
import { AccountsPage } from '../accounts/AccountsPage';
import { AuditPage } from '../audit/AuditPage';
import { OrgMappingPage } from '../org-mapping/OrgMappingPage';
import { RequireAuth } from '../auth/RequireAuth';
import { useAuth } from '../auth/use-auth';
import { formatRole } from '../../lib/roles';
import { CurrencyToggle } from '../currency/CurrencyToggle';
import { SideNav } from './SideNav';
import './shell.css';

/**
 * 로그인 후 기본 화면. 좌측 네비 + 본문 구조다.
 *
 * 라우터를 아직 두지 않은 이유: 구현된 화면이 대시보드 하나뿐이라 URL로 나눌 것이 없다.
 * 화면이 늘어나면(스텝 8~10) 도입한다. 그때 `activeId`가 그대로 경로가 된다.
 * @returns 앱 셸 엘리먼트
 */
export function AppShell() {
  const { user, signOut } = useAuth();
  const [activeId, setActiveId] = useState('dashboard');
  // 모바일 햄버거. 1024px 이상에서는 CSS가 항상 펼쳐두므로 이 상태를 무시한다.
  const [isNavOpen, setIsNavOpen] = useState(false);

  if (user === null) return null;

  return (
    <div className="shell">
      <SideNav
        role={user.role}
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
              {user.email} · {formatRole(user.role)}
            </span>
          </div>
          <div className="shell__actions">
            {/* 통화 토글은 항상 오른쪽 위에 있어야 해서 헤더를 상단 고정으로 둔다. */}
            <CurrencyToggle />
            <button className="shell__logout" type="button" onClick={() => void signOut()}>
              로그아웃
            </button>
          </div>
        </header>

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
          <RequireAuth requiredRole="ADMIN">{renderScreen(activeId, user.email)}</RequireAuth>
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
    case 'org-mapping':
      return <OrgMappingPage />;
    default:
      return <DashboardPage />;
  }
}
