import { formatRole } from '../../lib/roles';
import { NOT_AVAILABLE } from '../../lib/format';
import type { AccountSummary } from '../../types/account';
import './accounts.css';

/** `AccountTable`의 입력. */
type AccountTableProps = {
  /** 계정 목록 */
  readonly accounts: readonly AccountSummary[];
  /** 전체 관리자 수. 마지막 관리자의 강등을 막는 데 쓴다 */
  readonly adminCount: number;
  /** 지금 로그인한 사람. 자기 자신에게는 위험한 버튼을 숨긴다 */
  readonly currentEmail: string;
  /** 처리 중이면 버튼을 막는다 */
  readonly isWorking: boolean;
  /** 비밀번호 초기화 요청 */
  readonly onReset: (email: string) => void;
  /** 관리자 → 임직원 */
  readonly onDemote: (email: string) => void;
  /** 임직원 → 관리자 */
  readonly onPromote: (email: string) => void;
  /** 잠금 해제 */
  readonly onUnlock: (email: string) => void;
};

/**
 * 계정 표.
 *
 * **자기 자신에게는 강등·초기화 버튼을 두지 않는다.** 스스로를 강등하면 그 자리에서
 * 화면을 잃고, 다른 관리자가 없으면 시트를 직접 고쳐야 복구된다.
 *
 * **마지막 관리자의 강등도 막는다.** 서버가 거절하지만(§5.3), 눌러 놓고 오류를 보는 것보다
 * 처음부터 못 누르게 하는 편이 낫다 — 왜 못 누르는지 함께 적는다.
 * @param props 컴포넌트 입력
 * @param props.accounts 계정 목록
 * @param props.adminCount 관리자 수
 * @param props.currentEmail 로그인한 사람
 * @param props.isWorking 처리 중 여부
 * @param props.onReset 초기화 요청
 * @param props.onDemote 강등 요청
 * @param props.onPromote 승격 요청
 * @param props.onUnlock 잠금 해제 요청
 * @returns 계정 표
 */
export function AccountTable({
  accounts,
  adminCount,
  currentEmail,
  isWorking,
  onReset,
  onDemote,
  onPromote,
  onUnlock,
}: AccountTableProps) {
  return (
    <table role="table" className="data-table account-table">
      <caption className="visually-hidden">계정 목록과 상태</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            이메일
          </th>
          <th role="columnheader" scope="col">
            역할
          </th>
          <th role="columnheader" scope="col">
            상태
          </th>
          <th role="columnheader" scope="col">
            최근 로그인
          </th>
          <th role="columnheader" scope="col">
            작업
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {accounts.map((account) => {
          const isSelf = account.email === currentEmail;
          const isAdmin = account.role === 'ADMIN';
          const isLocked = isLockedNow(account.lockedUntil);
          const isLastAdmin = isAdmin && adminCount <= 1;

          return (
            <tr role="row" key={account.email}>
              <th role="rowheader" scope="row" className="account-table__email">
                {account.email}
                {isSelf && <span className="account-table__tag">나</span>}
              </th>
              <td role="cell" data-label="역할">
                {formatRole(account.role)}
              </td>
              <td role="cell" data-label="상태">
                {/* 상태를 색이 아니라 글자로 알린다. 여러 개가 겹칠 수 있다. */}
                {isLocked && <span className="account-table__state--locked">잠김</span>}
                {account.mustChangePassword && (
                  <span className="account-table__state">최초 변경 대기</span>
                )}
                {!isLocked && !account.mustChangePassword && <span>정상</span>}
                {account.failCount > 0 && (
                  <span className="account-table__state">실패 {account.failCount}회</span>
                )}
              </td>
              <td role="cell" data-label="최근 로그인" className="account-table__date">
                {formatStamp(account.lastLoginAt)}
              </td>
              <td role="cell" data-label="작업" className="account-table__actions">
                {isLocked && (
                  <button
                    type="button"
                    onClick={() => onUnlock(account.email)}
                    disabled={isWorking}
                  >
                    잠금 해제
                  </button>
                )}

                {!isSelf && (
                  <button type="button" onClick={() => onReset(account.email)} disabled={isWorking}>
                    비밀번호 초기화
                  </button>
                )}

                {isAdmin && !isSelf && (
                  <button
                    type="button"
                    className="account-table__danger"
                    onClick={() => onDemote(account.email)}
                    disabled={isWorking || isLastAdmin}
                    title={isLastAdmin ? '마지막 관리자는 강등할 수 없습니다' : undefined}
                  >
                    관리자 해제
                  </button>
                )}

                {!isAdmin && (
                  <button
                    type="button"
                    onClick={() => onPromote(account.email)}
                    disabled={isWorking}
                  >
                    관리자로
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 지금 잠겨 있는지. **과거 시각이면 이미 풀린 것이다.**
 *
 * 값이 있다고 바로 "잠김"으로 보지 않는 이유: `잠금해제시각`은 지워지지 않고 과거로
 * 남을 수 있다. 그대로 믿으면 멀쩡한 계정이 영영 잠긴 것처럼 보인다.
 * @param lockedUntil 잠금 해제 시각 (ISO) 또는 null
 * @returns 잠겨 있으면 true
 */
function isLockedNow(lockedUntil: string | null): boolean {
  if (lockedUntil === null || lockedUntil === '') return false;
  const until = new Date(lockedUntil).getTime();
  if (Number.isNaN(until)) return false;
  return until > Date.now();
}

/**
 * ISO 시각을 짧게 보여준다.
 * @param iso ISO 문자열 또는 null
 * @returns `2026. 12. 4.` 또는 `—`
 */
function formatStamp(iso: string | null): string {
  if (iso === null || iso === '') return NOT_AVAILABLE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return NOT_AVAILABLE;
  return date.toLocaleDateString('ko-KR');
}
