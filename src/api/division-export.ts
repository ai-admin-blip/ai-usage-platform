import { callGas } from './gas-client';
import {
  divisionExportPreviewSchema,
  divisionExportReportSchema,
  type DivisionExportPreview,
  type DivisionExportReport,
} from '../types/division-export';

/**
 * 본부 내보내기 API.
 *
 * **관리자 전용**이다. 서버가 라우트에서 막는다 (CLAUDE.md §5.3).
 */

/**
 * 무엇을 어디에 쓸지 **미리 본다.** 아무것도 쓰지 않는다.
 * @param month `YYYY-MM`
 * @returns 본부별 계획
 * @throws {GasRequestError} 권한 부족·집계 없음 등
 */
export async function previewDivisionExport(month: string): Promise<DivisionExportPreview> {
  return callGas('previewDivisionExport', { month }, divisionExportPreviewSchema);
}

/**
 * 본부별 시트에 **실제로 쓴다.**
 *
 * `confirm: true`를 보내야 쓴다 — 서버도 없으면 미리보기만 돌려준다 (§5.4).
 * 화면이 확인 창을 보여준 뒤에만 부른다.
 * @param month `YYYY-MM`
 * @returns 본부별 결과
 * @throws {GasRequestError} 권한 부족·기록 실패 등
 */
export async function applyDivisionExport(month: string): Promise<DivisionExportReport> {
  return callGas('exportDivisions', { month, confirm: true }, divisionExportReportSchema);
}
