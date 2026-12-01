import { callGas } from './gas-client';
import {
  drilldownResponseSchema,
  myUsageResponseSchema,
  spendGroupResponseSchema,
  trendResponseSchema,
  usageSummarySchema,
  type PersonUsage,
  type SpendGroupRow,
  type TrendPoint,
  type UsageSummary,
} from '../types/usage';

/**
 * 사용량 조회 API.
 *
 * 모든 조회는 **사전 집계 탭만** 읽는 서버 action을 부른다. 사용량 원본(7,000행 이상)을
 * 요청마다 훑으면 GAS 6분 제한에 걸린다.
 *
 * `myUsage`를 제외한 나머지는 **관리자 전용**이다. 서버가 라우트에서 막으므로
 * 임직원이 호출하면 `FORBIDDEN`이 돌아온다 — 화면에서 숨기는 것에 기대지 않는다.
 */

/**
 * 대시보드 KPI 요약을 가져온다.
 * @param month `YYYY-MM`
 * @returns KPI 요약
 * @throws {GasRequestError} 월 형식 오류·권한 부족·네트워크 실패
 */
export async function fetchUsageSummary(month: string): Promise<UsageSummary> {
  return callGas('usageSummary', { month }, usageSummarySchema);
}

/**
 * 본부별 사용액을 가져온다.
 * @param month `YYYY-MM`
 * @returns 본부별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByDivision(month: string): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByDivision', { month }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 모델별 사용액을 가져온다.
 * @param month `YYYY-MM`
 * @returns 모델별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByModel(month: string): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByModel', { month }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 제품별 사용액을 가져온다. (Chat / Claude Code / Cowork 등)
 * @param month `YYYY-MM`
 * @returns 제품별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByProduct(month: string): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByProduct', { month }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 구독별 사용액을 가져온다.
 *
 * `label`은 구독키다. 레지스트리에서 찾지 못하는 키는 **등급을 가리지 못한 그룹 키**이며
 * 화면이 따로 표시해야 한다 (Q-15).
 * @param month `YYYY-MM`
 * @returns 구독별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendBySubscription(month: string): Promise<SpendGroupRow[]> {
  const result = await callGas('spendBySubscription', { month }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 월별 추이를 가져온다.
 * @param months 가져올 개월 수 (기본 6)
 * @returns 월 오름차순 추이
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendTrend(months = 6): Promise<TrendPoint[]> {
  const result = await callGas('spendTrend', { months }, trendResponseSchema);
  return result.rows;
}

/**
 * 본부 → 개인 드릴다운을 가져온다.
 * @param month `YYYY-MM`
 * @param division 본부명. 비우면 전체
 * @returns 개인별 사용량 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchDrilldown(month: string, division = ''): Promise<PersonUsage[]> {
  const result = await callGas('drilldown', { month, division }, drilldownResponseSchema);
  return result.people;
}

/**
 * 본인 사용량을 가져온다. (임직원 포털)
 *
 * 대상 이메일을 보내지 않는 이유: 서버가 **세션의 이메일로 덮어쓴다.**
 * 보내봐야 무시되고, 보내는 코드가 있으면 "지정할 수 있다"는 오해를 만든다.
 * @param month `YYYY-MM`
 * @returns 본인 사용량
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchMyUsage(month: string): Promise<{
  month: string;
  email: string;
  spendUsd: number;
  subscriptions: PersonUsage[];
}> {
  return callGas('myUsage', { month }, myUsageResponseSchema);
}
