import { callGas } from './gas-client';
import { limitSyncReportSchema, type LimitSyncReport } from '../types/limits';

/**
 * 한도 동기화 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막는다 (CLAUDE.md §5.3).
 */

/**
 * 한도 동기화가 **무엇을 바꿀지** 미리 본다. 아무것도 쓰지 않는다.
 * @returns 바뀔 칸 목록과 요약
 * @throws {GasRequestError} 권한 부족·Claude 키 미등록 등
 */
export async function previewLimitSync(): Promise<LimitSyncReport> {
  return callGas('syncClaudeEntLimits', { dryRun: true }, limitSyncReportSchema);
}

/**
 * 한도를 명부에 **실제로 쓴다.**
 *
 * 되돌릴 수 있는 작업이지만 사람이 적은 값을 덮으므로, 바뀐 칸은 전부 감사 로그에
 * 남는다 (Q-37). 화면은 미리보기를 보여준 뒤에만 이걸 부른다 (§5.4).
 * @returns 쓴 결과
 * @throws {GasRequestError} 권한 부족·기록 실패 등
 */
export async function applyLimitSync(): Promise<LimitSyncReport> {
  return callGas('syncClaudeEntLimits', {}, limitSyncReportSchema);
}
