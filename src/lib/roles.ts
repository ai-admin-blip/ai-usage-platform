import type { Role } from '../types/auth';

/**
 * 역할 권한 등급. 큰 값이 상위 역할이다.
 *
 * ⚠️ 서버(`gas/auth/guard.gs`의 `ROLE_RANK`)와 **같은 값이어야 한다.**
 * 여기서의 판정은 **화면 전환용(UX)일 뿐**이고, 실제 차단은 서버가 한다.
 * 프론트 판정만으로 접근을 막는 구조는 금지돼 있다 (CLAUDE.md 5절 3항).
 *
 * 숫자 등급으로 둔 이유: 보류 중인 `MANAGER`(D-3)를 나중에 추가할 때
 * 비교 코드를 고치지 않고 숫자만 부여하면 되도록 하기 위함이다.
 */
export const ROLE_RANK: Readonly<Record<Role, number>> = {
  ADMIN: 100,
  EMPLOYEE: 10,
};

/**
 * 역할이 요구 등급 이상인지 판정한다.
 * @param role 사용자의 역할
 * @param required 요구 역할
 * @returns 요구 등급을 충족하면 true
 * @example
 * hasRole('ADMIN', 'EMPLOYEE'); // true — 상위 역할은 하위 권한을 포함한다
 * hasRole('EMPLOYEE', 'ADMIN'); // false
 */
export function hasRole(role: Role, required: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

/**
 * 역할을 사람이 읽을 수 있는 이름으로 바꾼다.
 * @param role 사용자의 역할
 * @returns 화면에 표시할 역할 이름
 */
export function formatRole(role: Role): string {
  return role === 'ADMIN' ? '관리자' : '임직원';
}
