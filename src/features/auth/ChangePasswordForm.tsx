import { useState, type FormEvent } from 'react';
import { findPasswordChangeProblem } from '../../lib/password-policy';
import { PasswordRequirements } from './PasswordRequirements';
import { useAuth } from './use-auth';
import './auth.css';

/** `ChangePasswordForm`의 입력. */
type ChangePasswordFormProps = {
  /**
   * 강제 변경 모드인지.
   *
   * 임시 비밀번호로 로그인한 직후에는 **취소할 수 없다.** 변경하지 않고 빠져나가면
   * 임시 비밀번호가 계속 유효한 채로 남는다 (D-1).
   */
  readonly isForced?: boolean;
};

/**
 * 비밀번호 변경 화면. 최초 로그인 시 강제 변경 플로우에도 쓰인다.
 * @param props 컴포넌트 입력
 * @param props.isForced 임시 비밀번호 상태라 취소 없이 변경해야 하는지
 * @returns 비밀번호 변경 폼 엘리먼트
 */
export function ChangePasswordForm({ isForced = false }: ChangePasswordFormProps) {
  const { submitNewPassword, signOut, error, isSubmitting, clearError } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // 서버가 돌려준 오류와 구분하기 위해 클라이언트 검증 결과는 별도로 계산한다.
  const policyProblem = findPasswordChangeProblem(newPassword, currentPassword);
  const isMismatched = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitNewPassword(currentPassword, newPassword);
  };

  const isDisabled =
    isSubmitting ||
    currentPassword.length === 0 ||
    policyProblem !== null ||
    newPassword !== confirmPassword;

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={handleSubmit} noValidate>
        <h1 className="auth-card__title">비밀번호 변경</h1>
        <p className="auth-card__subtitle">
          {isForced
            ? '최초 로그인입니다. 임시 비밀번호를 본인만 아는 값으로 바꿔주세요.'
            : '새 비밀번호를 입력하세요.'}
        </p>

        <label className="auth-field" htmlFor="current-password">
          <span className="auth-field__label">{isForced ? '임시 비밀번호' : '현재 비밀번호'}</span>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
              if (error !== null) clearError();
            }}
            disabled={isSubmitting}
          />
        </label>

        <label className="auth-field" htmlFor="new-password">
          <span className="auth-field__label">새 비밀번호</span>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              if (error !== null) clearError();
            }}
            disabled={isSubmitting}
          />
        </label>

        <PasswordRequirements password={newPassword} />

        <label className="auth-field" htmlFor="confirm-password">
          <span className="auth-field__label">새 비밀번호 확인</span>
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={isMismatched}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </label>

        {isMismatched && (
          <p className="auth-error" role="alert">
            새 비밀번호가 서로 다릅니다.
          </p>
        )}
        {!isMismatched && newPassword.length > 0 && policyProblem !== null && (
          <p className="auth-error" role="alert">
            {policyProblem}
          </p>
        )}
        {error !== null && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        <button className="auth-submit" type="submit" disabled={isDisabled}>
          {isSubmitting ? '변경 중…' : '비밀번호 변경'}
        </button>

        <p className="auth-hint">변경하면 다른 기기에서 로그인된 세션은 모두 종료됩니다.</p>

        {/* 강제 변경 중에도 로그아웃은 열어둔다. 계정을 잘못 받은 경우의 유일한 탈출구다. */}
        {isForced && (
          <button
            className="auth-secondary"
            type="button"
            onClick={() => void signOut()}
            disabled={isSubmitting}
          >
            로그아웃
          </button>
        )}
      </form>
    </div>
  );
}
