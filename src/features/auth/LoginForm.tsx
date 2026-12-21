import { useState, type FormEvent } from 'react';
import { useAuth } from './use-auth';
import {
  clearRememberedEmail,
  readRememberedEmail,
  writeRememberedEmail,
} from './remembered-email';
import './auth.css';

/**
 * 로그인 화면.
 *
 * 비밀번호 찾기를 두지 않은 이유: 초기 비밀번호는 **관리자가 발급**하고(D-1),
 * 분실 시에도 관리자가 초기화한다. 자동 재설정 메일 경로를 만들면 평문 비밀번호가
 * 메일함에 남는 전달 경로가 하나 더 생긴다.
 *
 * **비밀번호 저장은 브라우저에 맡긴다** (§5.5). 이 폼은 비밀번호 관리자가 알아보는
 * 모양을 갖추고 있다 — 진짜 `<form>`, `autocomplete="username"`·`"current-password"`,
 * `type="submit"` 버튼. 우리가 직접 담으면 같은 기기를 쓰는 누구나 개발자도구로
 * 꺼내 볼 수 있다. 여기서 기억하는 것은 **사내 이메일뿐**이다.
 * @returns 로그인 폼 엘리먼트
 */
export function LoginForm() {
  const { signIn, error, isSubmitting, clearError } = useAuth();
  /*
    초기값을 함수로 넘기는 이유: 저장소 읽기는 렌더마다 할 일이 아니다.
    저장된 값이 있으면 그 자체가 「아이디 저장」을 켜 둔 표시다 — 켜짐 여부를
    따로 저장하면 둘이 어긋나 **체크는 켜져 있는데 칸은 비어 있는** 상태가 난다.
  */
  const [remembered] = useState(() => readRememberedEmail());
  const [email, setEmail] = useState(remembered ?? '');
  const [password, setPassword] = useState('');
  const [shouldRemember, setShouldRemember] = useState(remembered !== null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void signIn(email, password).then((succeeded) => {
      // 실패한 값은 기억하지 않는다 — 오타가 다음 방문에 그대로 채워진다.
      if (succeeded && shouldRemember) writeRememberedEmail(email);
    });
  };

  const handleRememberChange = (checked: boolean): void => {
    setShouldRemember(checked);
    /*
      체크를 푸는 즉시 지운다. 「다음 로그인 때 지운다」로 두면, 끄고 그냥
      자리를 뜬 사람의 이메일이 **그대로 남는다.** 끈다는 말의 뜻과 다르다.
    */
    if (!checked) clearRememberedEmail();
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

        <label className="auth-remember">
          <input
            type="checkbox"
            checked={shouldRemember}
            onChange={(event) => {
              handleRememberChange(event.target.checked);
            }}
            disabled={isSubmitting}
          />
          <span>아이디 저장</span>
        </label>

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
