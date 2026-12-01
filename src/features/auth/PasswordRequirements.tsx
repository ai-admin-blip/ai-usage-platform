import { checkPassword, PASSWORD_RULES } from '../../lib/password-policy';
import './auth.css';

/** `PasswordRequirements`의 입력. */
type PasswordRequirementsProps = {
  /** 현재 입력된 비밀번호 */
  readonly password: string;
};

/**
 * 비밀번호 조건 체크리스트를 보여준다.
 *
 * 입력 중 충족 여부를 실시간으로 보여주는 이유: 제출 후에야 "조건 미달"을 알려주면
 * 사용자가 여러 번 왕복한다. 특히 **임시 비밀번호를 강제로 바꿔야 하는 최초 로그인**에서
 * 막히면 로그인 자체를 못 한다.
 *
 * `aria-live`를 쓰는 이유: 스크린 리더 사용자도 조건이 충족되는 순간을 알 수 있어야 한다.
 * @param props 컴포넌트 입력
 * @param props.password 현재 입력된 비밀번호
 * @returns 조건 목록 엘리먼트
 */
export function PasswordRequirements({ password }: PasswordRequirementsProps) {
  const { unmetRuleIds } = checkPassword(password);

  return (
    <ul className="password-rules" aria-live="polite">
      {PASSWORD_RULES.map((rule) => {
        const isMet = password.length > 0 && !unmetRuleIds.includes(rule.id);
        return (
          <li
            key={rule.id}
            className={isMet ? 'password-rules__item is-met' : 'password-rules__item'}
          >
            {/* 색만으로 상태를 구분하지 않는다. 기호를 함께 둬야 색각 이상에서도 읽힌다. */}
            <span aria-hidden="true">{isMet ? '✓' : '·'}</span>
            <span>{rule.label}</span>
            <span className="visually-hidden">{isMet ? ' 충족' : ' 미충족'}</span>
          </li>
        );
      })}
    </ul>
  );
}
