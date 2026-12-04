import { callGas } from './gas-client';
import {
  accountListSchema,
  roleChangeSchema,
  tempPasswordSchema,
  unlockSchema,
  type AccountList,
  type RoleChangeResult,
  type TempPasswordResult,
  type UnlockResult,
} from '../types/account';
import type { Role } from '../types/auth';

/**
 * 계정 관리 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막으므로 화면에서 숨기는 것에 기대지 않는다
 * (CLAUDE.md §5.3).
 *
 * ⚠️ `createAccount`·`resetPassword`가 돌려주는 **임시 비밀번호는 한 번뿐이다.**
 * 서버는 해시만 저장하므로 다시 조회할 수 없다. 호출부는 그 값을 화면에 남겨 두고
 * 사용자가 전달할 때까지 지우지 않아야 한다.
 */

/**
 * 계정 목록을 조회한다. 솔트·해시는 포함되지 않는다.
 * @returns 계정 목록과 관리자 수
 * @throws {GasRequestError} 권한 부족·탭 누락 등
 */
export async function fetchAccounts(): Promise<AccountList> {
  return callGas('listAccounts', {}, accountListSchema);
}

/**
 * 계정을 새로 만든다. 임시 비밀번호가 **한 번만** 돌아온다.
 * @param email 사내 이메일
 * @param role 부여할 역할
 * @returns 임시 비밀번호를 포함한 발급 결과
 * @throws {GasRequestError} `ACCOUNT_EXISTS` 등
 */
export async function createAccount(email: string, role: Role): Promise<TempPasswordResult> {
  return callGas('createAccount', { email, role }, tempPasswordSchema);
}

/**
 * 비밀번호를 임시 비밀번호로 초기화한다. **기존 세션이 모두 끊긴다.**
 * @param email 사내 이메일
 * @returns 임시 비밀번호
 * @throws {GasRequestError} `ACCOUNT_NOT_FOUND` 등
 */
export async function resetPassword(email: string): Promise<TempPasswordResult> {
  return callGas('resetPassword', { email }, tempPasswordSchema);
}

/**
 * 역할을 바꾼다. **강등하면 그 사람의 세션이 즉시 끊긴다.**
 * @param email 사내 이메일
 * @param role 새 역할
 * @returns 변경 전후 역할
 * @throws {GasRequestError} 마지막 관리자를 강등하려는 경우 등
 */
export async function setAccountRole(email: string, role: Role): Promise<RoleChangeResult> {
  return callGas('setAccountRole', { email, role }, roleChangeSchema);
}

/**
 * 로그인 실패로 잠긴 계정을 푼다.
 * @param email 사내 이메일
 * @returns 처리 결과
 * @throws {GasRequestError} `ACCOUNT_NOT_FOUND` 등
 */
export async function unlockAccount(email: string): Promise<UnlockResult> {
  return callGas('unlockAccount', { email }, unlockSchema);
}
