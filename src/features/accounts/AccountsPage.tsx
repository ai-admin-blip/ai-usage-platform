import { useCallback, useState } from 'react';
import {
  createAccount,
  fetchAccounts,
  resetPassword,
  setAccountRole,
  unlockAccount,
} from '../../api/accounts';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount } from '../../lib/format';
import { ROLES, type Role } from '../../types/auth';
import type { TempPasswordResult } from '../../types/account';
import { AccountTable } from './AccountTable';
import { TempPasswordNotice } from './TempPasswordNotice';
import './accounts.css';

/** 확인이 필요한 동작. */
type PendingAction =
  | { readonly kind: 'reset'; readonly email: string }
  | { readonly kind: 'demote'; readonly email: string };

/** `AccountsPage`의 입력. */
type AccountsPageProps = {
  /**
   * 지금 로그인한 사람의 이메일.
   *
   * `useAuth()`를 안에서 부르지 않고 **prop으로 받는** 이유: 이 화면에 필요한 건 이메일
   * 하나뿐인데 컨텍스트에 묶으면 테스트가 인증 트리 전체를 세워야 한다. 셸이 이미
   * 사용자를 쥐고 있으므로 거기서 내려준다.
   */
  readonly currentEmail: string;
};

/**
 * 계정 관리 화면.
 *
 * 발급·초기화 결과인 **임시 비밀번호를 화면에 남겨 두는** 것이 이 화면의 핵심이다.
 * 서버는 해시만 저장하므로 다시 조회할 수 없다 — 목록을 새로 고치면서 지워 버리면
 * 초기화를 다시 해야 하고, 그 사이 당사자는 계속 못 들어온다.
 *
 * 초기화·강등에 확인 단계를 두는 이유: 둘 다 **그 사람의 세션을 즉시 끊는다.**
 * 초기화는 비밀번호까지 바꿔 버려 되돌릴 방법이 없다 (CLAUDE.md §5.4).
 * @param props 컴포넌트 입력
 * @param props.currentEmail 지금 로그인한 사람의 이메일
 * @returns 계정 관리 화면
 */
export function AccountsPage({ currentEmail }: AccountsPageProps) {
  const load = useCallback(() => fetchAccounts(), []);
  const accounts = useAsyncData(load);

  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('EMPLOYEE');
  const [issued, setIssued] = useState<TempPasswordResult | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  /**
   * 서버 호출을 감싸 오류·로딩·목록 갱신을 한 자리에서 처리한다.
   * @param run 실제 호출
   * @returns 없음
   */
  const execute = useCallback(
    async (run: () => Promise<string>): Promise<void> => {
      setIsWorking(true);
      setMessage(null);
      try {
        setMessage(await run());
        accounts.reload();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '처리하지 못했습니다.');
      } finally {
        setIsWorking(false);
        setPending(null);
      }
    },
    [accounts],
  );

  const submitNew = useCallback(
    (event: React.FormEvent): void => {
      event.preventDefault();
      void execute(async () => {
        const result = await createAccount(newEmail.trim(), newRole);
        setIssued(result);
        setNewEmail('');
        return `${result.email} 계정을 만들었습니다.`;
      });
    },
    [execute, newEmail, newRole],
  );

  const runPending = useCallback((): void => {
    if (pending === null) return;
    void execute(async () => {
      if (pending.kind === 'reset') {
        const result = await resetPassword(pending.email);
        setIssued(result);
        return `${result.email} 비밀번호를 초기화했습니다. 기존 세션이 끊겼습니다.`;
      }
      const result = await setAccountRole(pending.email, 'EMPLOYEE');
      return `${result.email}을(를) 임직원으로 바꿨습니다. 세션이 끊겼습니다.`;
    });
  }, [execute, pending]);

  const data = accounts.data;

  return (
    <div className="accounts">
      <header className="accounts__header">
        <div>
          <h1 className="accounts__title">계정 관리</h1>
          <p className="accounts__subtitle">
            로그인 계정 발급·역할 변경·비밀번호 초기화 · 모든 변경은 감사 로그에 남습니다
          </p>
        </div>
        <button type="button" onClick={accounts.reload} disabled={accounts.isLoading}>
          다시 조회
        </button>
      </header>

      {/* 임시 비밀번호는 목록보다 위에 둔다. 아래에 있으면 스크롤 밖에서 놓친다. */}
      {issued !== null && <TempPasswordNotice result={issued} onDismiss={() => setIssued(null)} />}

      {message !== null && (
        <p className="accounts__message" role="status">
          {message}
        </p>
      )}

      <Panel title="계정 발급" description="관리자를 추가하려면 역할을 `관리자`로 고릅니다">
        <form className="accounts__form" onSubmit={submitNew}>
          <label className="accounts__field" htmlFor="account-email">
            <span>사내 이메일</span>
            <input
              id="account-email"
              type="email"
              required
              placeholder="name@thesmc.co.kr"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
            />
          </label>

          <label className="accounts__field" htmlFor="account-role">
            <span>역할</span>
            <select
              id="account-role"
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as Role)}
            >
              <option value="EMPLOYEE">임직원 (본인 사용량만)</option>
              <option value="ADMIN">관리자 (전체 조회·변경)</option>
            </select>
          </label>

          <button type="submit" disabled={isWorking || newEmail.trim() === ''}>
            발급
          </button>
        </form>
        <p className="accounts__hint">
          임시 비밀번호가 발급되고 <strong>최초 로그인 시 변경이 강제</strong>됩니다 (D-1).
        </p>
      </Panel>

      <Panel
        title={`계정 ${formatCount(data?.accounts.length ?? 0, '개')}`}
        description={`관리자 ${formatCount(data?.adminCount ?? 0, '명')}`}
      >
        <DataState
          isLoading={accounts.isLoading}
          error={accounts.error}
          isEmpty={(data?.accounts ?? []).length === 0}
          emptyMessage="계정이 없습니다."
          onRetry={accounts.reload}
        >
          <AccountTable
            accounts={data?.accounts ?? []}
            adminCount={data?.adminCount ?? 0}
            currentEmail={currentEmail}
            isWorking={isWorking}
            onReset={(email) => setPending({ kind: 'reset', email })}
            onDemote={(email) => setPending({ kind: 'demote', email })}
            onPromote={(email) =>
              void execute(async () => {
                const result = await setAccountRole(email, ROLES[0]);
                return `${result.email}을(를) 관리자로 바꿨습니다.`;
              })
            }
            onUnlock={(email) =>
              void execute(async () => {
                const result = await unlockAccount(email);
                return `${result.email} 잠금을 풀었습니다.`;
              })
            }
          />
        </DataState>
      </Panel>

      {pending !== null && (
        <div className="accounts__confirm" role="alertdialog" aria-labelledby="account-confirm">
          <div className="accounts__confirm-box">
            <h2 id="account-confirm">
              {pending.kind === 'reset' ? '비밀번호를 초기화합니다' : '관리자 권한을 내립니다'}
            </h2>
            <p>
              대상 <strong>{pending.email}</strong>
            </p>
            <p>
              {pending.kind === 'reset'
                ? '기존 비밀번호가 사라지고 기존 세션이 모두 끊깁니다. 되돌릴 수 없습니다.'
                : '그 사람의 세션이 즉시 끊기고 관리 화면을 쓸 수 없게 됩니다.'}
            </p>
            <div className="accounts__confirm-actions">
              <button type="button" onClick={() => setPending(null)} disabled={isWorking}>
                취소
              </button>
              <button
                type="button"
                className="accounts__danger"
                onClick={runPending}
                disabled={isWorking}
              >
                {isWorking ? '처리 중…' : '실행'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
