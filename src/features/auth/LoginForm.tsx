import { useState, type FormEvent } from 'react';
import { useAuth } from './use-auth';
import './auth.css';

/**
 * 로그인 화면.
 *
 * 비밀번호 찾기를 두지 않은 이유: 초기 비밀번호는 **관리자가 발급**하고(D-1),
 * 분실 시에도 관리자가 초기화한다. 자동 재설정 메일 경로를 만들면 평문 비밀번호가
 * 메일함에 남는 전달 경로가 하나 더 생긴다.
 * @returns 로그인 폼 엘리먼트
 */
export function LoginForm() {
  const { signIn, error, isSubmitting, clearError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void signIn(email, password);
  };

  const isDisabled = isSubmitting || email.trim().length === 0 || password.length === 0;

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={handleSubmit} noValidate>
        <h1 className="auth-card__title">AI 사용량 관리</h1>
        <p className="auth-card__subtitle">사내 계정으로 로그인하세요.</p>

        <label className="auth-field" htmlFor="login-email">
          <span className="auth-field__label">사내 이메일</span>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (error !== null) clearError();
            }}
            disabled={isSubmitting}
          />
        </label>

        <label className="auth-field" htmlFor="login-password">
          <span className="auth-field__label">비밀번호</span>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error !== null) clearError();
            }}
            disabled={isSubmitting}
          />
        </label>

        {/* role="alert"로 오류를 즉시 읽어준다. 잠금 안내는 남은 시간이 중요해 놓치면 안 된다. */}
        {error !== null && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        <button className="auth-submit" type="submit" disabled={isDisabled}>
          {isSubmitting ? '확인 중…' : '로그인'}
        </button>

        <p className="auth-hint">
          계정이 없거나 비밀번호를 잊으셨다면 총무팀에 문의해 재발급받으세요.
        </p>
      </form>
    </div>
  );
}
