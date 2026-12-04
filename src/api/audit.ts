import { callGas } from './gas-client';
import { auditResponseSchema, type AuditResponse } from '../types/audit';

/**
 * 감사 로그 조회 API.
 *
 * **관리자 전용**이다 — 개인 이메일과 권한 변경 내역이 담긴다. 서버가 라우트에서 막는다.
 *
 * 서버가 **새것부터** 돌려주고 페이지네이션이 없다. 탭 전체를 훑어야 해서 건수를 늘릴수록
 * 느려지므로, 화면이 가져올 건수를 고르게 한다.
 */

/**
 * 최근 감사 로그를 가져온다.
 * @param limit 가져올 최대 건수
 * @returns 새것부터 정렬된 로그
 * @throws {GasRequestError} 권한 부족·탭 누락 등
 */
export async function fetchRecentAudit(limit: number): Promise<AuditResponse> {
  return callGas('recentAudit', { limit }, auditResponseSchema);
}
