/**
 * 비밀번호 정책 — 이 파일이 **기준**이다.
 *
 * 같은 규칙이 `gas/auth/password.gs`의 `auth_checkPasswordPolicy()`에도 있다.
 * 여기(프론트)는 **입력 중 즉시 피드백**용이고, 최종 판정은 항상 서버가 한다.
 * 프론트 검사만 믿으면 API를 직접 호출해 정책을 우회할 수 있다 (CLAUDE.md 5절 3항).
 *
 * ⚠️ 한쪽만 고치면 "화면에서는 통과인데 저장이 거부되는" 상태가 된다.
 *    규칙을 바꿀 때는 두 파일을 같이 고치고, 단위 테스트는 이 파일 쪽에 추가한다.
 */

/**
 * 사용자가 직접 정하는 비밀번호의 최소 길이.
 *
 * 10자인 이유: GAS에서는 PBKDF2 반복 횟수를 수천 회까지밖에 올릴 수 없어
 * (`gas/auth/password.gs` 머리말) 해시 강도로 벌충하기 어렵다. 그 몫을 길이로 넘긴다.
 */
export const PASSWORD_MIN_LENGTH = 10;

/**
 * 최대 길이.
 *
 * 상한을 두는 이유: 길이에 비례해 해시 계산 시간이 늘어나므로, 극단적으로 긴 입력은
 * 서버 응답을 느리게 만드는 수단이 될 수 있다.
 */
export const PASSWORD_MAX_LENGTH = 128;

/** 비밀번호 규칙 하나. 화면에 체크리스트로 그대로 보여줄 수 있는 형태다. */
export type PasswordRule = {
  /** 규칙 식별자 */
  readonly id: string;
  /** 사용자에게 보여줄 문구 */
  readonly label: string;
  /** 규칙 충족 여부를 판정하는 함수 */
  readonly isSatisfiedBy: (password: string) => boolean;
};

/**
 * 비밀번호 규칙 목록.
 *
 * 배열로 두는 이유: 로그인 화면이 이 목록을 그대로 체크리스트로 렌더링하므로,
 * 규칙을 추가해도 화면 코드를 고칠 필요가 없다.
 */
export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    id: 'length',
    label: `${String(PASSWORD_MIN_LENGTH)}자 이상`,
    isSatisfiedBy: (password) =>
      password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH,
  },
  {
    id: 'letter',
    label: '영문자 포함',
    isSatisfiedBy: (password) => /[A-Za-z]/.test(password),
  },
  {
    id: 'digit',
    label: '숫자 포함',
    isSatisfiedBy: (password) => /[0-9]/.test(password),
  },
  {
    id: 'no-space',
    label: '공백 없음',
    isSatisfiedBy: (password) => !/\s/.test(password),
  },
];

/** 비밀번호 검사 결과. */
export type PasswordCheckResult = {
  /** 모든 규칙을 통과했는지 */
  readonly isValid: boolean;
  /** 충족하지 못한 규칙의 식별자 */
  readonly unmetRuleIds: readonly string[];
};

/**
 * 비밀번호가 정책을 만족하는지 검사한다.
 *
 * 첫 위반에서 멈추지 않고 **전부 모으는** 이유: 입력 중 체크리스트를 보여주려면
 * 어떤 규칙이 남았는지 한꺼번에 알아야 한다. 한 건씩 알려주면 사용자가 여러 번 왕복한다.
 * @param password 검사할 비밀번호
 * @returns 통과 여부와 충족하지 못한 규칙 목록
 * @example
 * checkPassword('abc'); // { isValid: false, unmetRuleIds: ['length', 'digit'] }
 */
export function checkPassword(password: string): PasswordCheckResult {
  const unmetRuleIds = PASSWORD_RULES.filter((rule) => !rule.isSatisfiedBy(password)).map(
    (rule) => rule.id,
  );
  return { isValid: unmetRuleIds.length === 0, unmetRuleIds };
}

/**
 * 새 비밀번호가 변경 가능한 값인지 검사한다. (현재 비밀번호와 같으면 거부)
 * @param newPassword 새 비밀번호
 * @param currentPassword 현재 비밀번호
 * @returns 사용할 수 없는 사유. 문제가 없으면 null
 */
export function findPasswordChangeProblem(
  newPassword: string,
  currentPassword: string,
): string | null {
  if (!checkPassword(newPassword).isValid) return '비밀번호 조건을 모두 만족해야 합니다.';
  if (newPassword === currentPassword) return '이전과 다른 비밀번호를 사용하세요.';
  return null;
}
