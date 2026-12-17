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
 *
 * ⚠️ `emails`는 서버가 `supportsSelection`을 보낼 때만 넘긴다 (Q-87). 구버전
 * 백엔드는 이 칸을 **모르고 전원을 지우므로**, 모르면 아예 보내지 않고 화면도
 * 「전부 지우기」로 말한다 — 화면이 말한 것과 서버가 한 일이 달라지면 안 된다.
 * @param emails 지울 사람의 사내이메일. 생략하면 **대상 전원**
 * @returns 지운 결과
 * @throws {GasRequestError} 권한 부족·기록 실패 등
 */
export async function applyRosterCleanup(emails?: readonly string[]): Promise<RosterCleanupReport> {
  const payload = emails === undefined ? { confirm: true } : { confirm: true, emails: [...emails] };
  return callGas('cleanupActiveRoster', payload, rosterCleanupReportSchema);
}
