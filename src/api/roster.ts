import { callGas } from './gas-client';
import {
  resignedInActiveSchema,
  rosterCleanupReportSchema,
  type ResignedInActive,
  type RosterCleanupReport,
} from '../types/roster';

/**
 * 명부 정리 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막는다 (CLAUDE.md §5.3).
 */

/**
 * 퇴사자가 재직자 명부에 남아 있는지 **찾기만 한다.** 아무것도 지우지 않는다.
 * @returns 양쪽에 모두 있는 사람 목록
 * @throws {GasRequestError} 권한 부족·명부 헤더 깨짐 등
 */
export async function fetchResignedInActive(): Promise<ResignedInActive> {
  return callGas('resignedInActive', {}, resignedInActiveSchema);
}

/**
 * 퇴사자의 행을 재직자 명부에서 **실제로 지운다. 되돌릴 수 없다.**
 *
 * `confirm: true`를 보내야 지운다 — 서버도 없으면 대상만 돌려준다 (§5.4).
 * 지운 내역은 **지우기 전에** 감사 로그에 남는다.
 * @returns 지운 결과
 * @throws {GasRequestError} 권한 부족·기록 실패 등
 */
export async function applyRosterCleanup(): Promise<RosterCleanupReport> {
  return callGas('cleanupActiveRoster', { confirm: true }, rosterCleanupReportSchema);
}
