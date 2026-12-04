import { z } from 'zod';
import { callGas } from './gas-client';
import {
  drilldownResponseSchema,
  exchangeRateSchema,
  myUsageResponseSchema,
  spendGroupResponseSchema,
  trendResponseSchema,
  usageSummarySchema,
  type DrilldownResult,
  type ExchangeRate,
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
 *
 * `groupKey`는 구독 그룹(화면의 탭)이다. 빈 문자열이면 전체다. 등급을 가리지 못한
 * 사용량은 집계 탭에 **그룹 키로** 기록되므로, 서버가 그룹 키와 소속 구독 키를 함께 걸러
 * 탭 합계가 전체 합계와 어긋나지 않게 한다.
 */

/**
 * 대시보드 KPI 요약을 가져온다.
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns KPI 요약 (탭 목록 포함)
 * @throws {GasRequestError} 월 형식 오류·권한 부족·네트워크 실패
 */
export async function fetchUsageSummary(month: string, groupKey = ''): Promise<UsageSummary> {
  return callGas('usageSummary', { month, groupKey }, usageSummarySchema);
}

/**
 * 본부별 사용액을 가져온다.
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns 본부별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByDivision(month: string, groupKey = ''): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByDivision', { month, groupKey }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 모델별 사용액을 가져온다.
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns 모델별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByModel(month: string, groupKey = ''): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByModel', { month, groupKey }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 제품별 사용액을 가져온다. (Chat / Claude Code / Cowork 등)
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns 제품별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendByProduct(month: string, groupKey = ''): Promise<SpendGroupRow[]> {
  const result = await callGas('spendByProduct', { month, groupKey }, spendGroupResponseSchema);
  return result.rows;
}

/**
 * 구독별 사용액을 가져온다.
 *
 * `label`은 구독키다. 레지스트리에서 찾지 못하는 키는 **등급을 가리지 못한 그룹 키**이며
 * 서버가 `groupLabel`에 읽을 수 있는 이름을 붙여 준다 (Q-15).
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns 구독별 집계 (금액 내림차순)
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendBySubscription(
  month: string,
  groupKey = '',
): Promise<SpendGroupRow[]> {
  const result = await callGas(
    'spendBySubscription',
    { month, groupKey },
    spendGroupResponseSchema,
  );
  return result.rows;
}

/**
 * 월별 추이를 가져온다.
 * @param months 가져올 개월 수 (기본 6)
 * @param groupKey 구독 그룹. 생략하면 전체
 * @returns 월 오름차순 추이
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchSpendTrend(months = 6, groupKey = ''): Promise<TrendPoint[]> {
  const result = await callGas('spendTrend', { months, groupKey }, trendResponseSchema);
  return result.rows;
}

/**
 * 개인별 사용량(드릴다운)을 가져온다.
 *
 * 본부 필터를 서버에서 거는 이유: 480명 × 구독 조합을 전부 내려받아 화면에서 거르면
 * 응답이 커지고, 본부 판정 규칙이 프론트에 한 벌 더 생긴다.
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹. 생략하면 전체
 * @param division 본부명. 생략하면 전체
 * @returns 개인별 사용량 (금액 내림차순) + 탭 목록
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchDrilldown(
  month: string,
  groupKey = '',
  division = '',
): Promise<DrilldownResult> {
  return callGas('drilldown', { month, groupKey, division }, drilldownResponseSchema);
}

/**
 * 선택한 달의 집계를 다시 만든다.
 *
 * **한 달만** 돌리는 이유: 12개월을 전부 돌리면 4분이 걸려 사용자가 버튼을 누른 채로
 * 한참 기다린다. 선택한 달만 돌리면 20초 남짓이라 기다릴 만하다. 과거 달 전체는
 * 매일 새벽에 도는 트리거가 맡는다.
 *
 * 시트에 수기로 채운 데이터를 **즉시** 화면에 올릴 때 쓴다.
 * @param month `YYYY-MM`
 * @returns 집계 결과 요약
 * @throws {GasRequestError} 조회 실패
 */
export async function refreshMonth(month: string): Promise<{ month: string }> {
  return callGas('refreshMonth', { month }, z.object({ month: z.string() }).passthrough());
}

/**
 * 원화 환산에 쓸 환율을 가져온다.
 *
 * 임직원도 호출할 수 있다. 환율은 공시 값이라 민감 정보가 아니고, 관리자 전용으로 막으면
 * 임직원 화면에서 통화 토글만 동작하지 않는다.
 *
 * 월을 넘기면 **그 달의 환율**을 돌려준다. 11월 사용액을 오늘 환율로 환산하면 틀리기
 * 때문이다. 그 달 수집분이 없으면 더 이른 달 환율이 오고, 응답의 `appliedMonth`가
 * 어느 달을 썼는지 밝힌다.
 * @param month `YYYY-MM`. 생략하면 수기 폴백 환율을 쓴다
 * @returns 환율 정보
 * @throws {GasRequestError} 조회 실패
 */
export async function fetchExchangeRate(month = ''): Promise<ExchangeRate> {
  return callGas('exchangeRate', { month }, exchangeRateSchema);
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
