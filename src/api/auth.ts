import { callGas } from './gas-client';
import {
  authResultSchema,
  currentUserSchema,
  logoutResultSchema,
  type AuthResult,
  type SessionUser,
} from '../types/auth';

/**
 * 로그인한다.
 *
 * 이메일을 소문자로 정규화해 보내는 이유: 시트의 `사내이메일` 표기가 혼재해 있어
 * 서버도 정규화해 비교한다. 클라이언트에서도 맞춰두면 "대문자로 입력하면 로그인이 안 된다"는
 * 혼란을 줄일 수 있다.
 * @param email 사내 이메일
 * @param password 비밀번호
 * @returns 세션 토큰과 사용자 정보
 * @throws {GasRequestError} `INVALID_CREDENTIALS` / `ACCOUNT_LOCKED` 등
 */
export async function login(email: string, password: string): Promise<AuthResult> {
  return callGas('login', { email: email.trim().toLowerCase(), password }, authResultSchema);
}

/**
 * 로그아웃한다. 서버에서 토큰이 즉시 무효화된다.
 * @returns 처리 결과
 * @throws {GasRequestError} 서버 오류
 */
export async function logout(): Promise<{ loggedOut: boolean }> {
  return callGas('logout', {}, logoutResultSchema);
}

/**
 * 저장된 토큰으로 현재 사용자를 조회한다. (새로고침 시 세션 복원)
 * @returns 사용자 정보
 * @throws {GasRequestError} 토큰이 만료되었으면 `UNAUTHORIZED`
 */
export async function fetchCurrentUser(): Promise<SessionUser> {
  const result = await callGas('me', {}, currentUserSchema);
  return result.user;
}

/**
 * 비밀번호를 변경한다.
 *
 * 응답에 **새 토큰**이 담기는 이유: 서버가 변경 시점에 해당 사용자의 모든 세션을 끊기 때문에
 * (다른 기기 차단 목적) 지금 쓰던 토큰도 함께 무효가 된다. 호출한 쪽은 반드시 새 토큰으로 교체해야 한다.
 * @param currentPassword 현재 비밀번호
 * @param newPassword 새 비밀번호
 * @returns 새 세션 토큰과 사용자 정보
 * @throws {GasRequestError} `INVALID_CREDENTIALS` / `PASSWORD_POLICY`
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<AuthResult> {
  return callGas('changePassword', { currentPassword, newPassword }, authResultSchema);
}
