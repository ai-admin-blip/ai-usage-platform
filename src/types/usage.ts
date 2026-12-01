import { z } from 'zod';

/**
 * 조회 API 응답 스키마.
 *
 * 서버 응답을 Zod로 파싱하는 이유: 시트에서 온 값은 **빈 칸·문자열·숫자가 섞여 있다.**
 * 형태가 어긋난 채로 차트에 들어가면 축이 깨지거나 `NaN` 막대가 그려지는데,
 * 그때는 원인이 조회인지 집계인지 화면인지 구분이 안 된다. 경계에서 끊는다.
 *
 * 특히 **`null`을 허용하는 필드는 의도적이다.** 한도·환율·비율은 "계산할 수 없음"을
 * `null`로 표현한다(0이 아니다). `z.number()`로 좁히면 그 구분이 사라진다.
 */

/** 구독 레지스트리 항목 (조회 응답에 동봉된다). */
export const subscriptionInfoSchema = z.object({
  key: z.string(),
  groupKey: z.string(),
  label: z.string(),
  provider: z.string(),
  company: z.string(),
  /** 계약 좌석수. `API연동` 탭에서 못 찾으면 null */
  seatTotal: z.number().nullable(),
  /** 구독 기본 1인 한도. 못 찾으면 null */
  limitUsd: z.number().nullable(),
});

/** 구독 정보. */
export type SubscriptionInfo = z.infer<typeof subscriptionInfoSchema>;

/** 실청구 요약 (Q-9: 표시 전용, 계산에 쓰지 않는다). */
export const billingSummarySchema = z.object({
  totalUsd: z.number(),
  totalKrw: z.number(),
  /** 수기 입력이 있는지. false면 화면에 "미입력"으로 표시한다 */
  hasData: z.boolean(),
});

/** 대시보드 상단 KPI 요약. */
export const usageSummarySchema = z.object({
  month: z.string(),
  previousMonth: z.string(),
  spendUsd: z.number(),
  /** 전월 금액. 0이면 증감률이 `null`(신규)이 된다 */
  previousSpendUsd: z.number(),
  requests: z.number(),
  activeUserCount: z.number(),
  seatTotal: z.number(),
  overLimitCount: z.number(),
  /** 적용 환율 (원/달러). 타당한 값이 없으면 null */
  exchangeRateKrwPerUsd: z.number().nullable(),
  subscriptions: z.array(subscriptionInfoSchema),
  billing: billingSummarySchema,
});

/** 대시보드 KPI 요약. */
export type UsageSummary = z.infer<typeof usageSummarySchema>;

/** 축별 집계 한 행 (본부·모델·제품 공용). */
export const spendGroupRowSchema = z.object({
  label: z.string(),
  spendUsd: z.number(),
  requests: z.number(),
  /**
   * 사람이 읽을 이름. 구독별 집계에서 **레지스트리에 없는 키**(등급을 가리지 못한 그룹 키)에만
   * 붙는다. `claude-team` 같은 원문이 화면에 그대로 뜨는 것을 막는다.
   */
  groupLabel: z.string().optional(),
});

/** 축별 집계 행. */
export type SpendGroupRow = z.infer<typeof spendGroupRowSchema>;

/** 축별 집계 응답. */
export const spendGroupResponseSchema = z.object({
  month: z.string(),
  rows: z.array(spendGroupRowSchema),
});

/** 월별 추이 한 점. */
export const trendPointSchema = z.object({
  month: z.string(),
  spendUsd: z.number(),
  requests: z.number(),
});

/** 월별 추이 점. */
export type TrendPoint = z.infer<typeof trendPointSchema>;

/** 월별 추이 응답. */
export const trendResponseSchema = z.object({
  rows: z.array(trendPointSchema),
});

/** 개인 집계 한 행. */
export const personUsageSchema = z.object({
  month: z.string(),
  subscriptionKey: z.string(),
  email: z.string(),
  name: z.string(),
  company: z.string(),
  division: z.string(),
  department: z.string(),
  spendUsd: z.number(),
  /**
   * 한도 (USD).
   *
   * `null`은 "한도 없음"이 아니라 **한도를 알 수 없음**이다 — 무제한이거나, 좌석 미배정이거나,
   * 등급을 가리지 못해(Q-15) 어느 한도인지 모르는 경우다. 0으로 바꾸면 전원이 초과로 보인다.
   */
  limitUsd: z.number().nullable(),
  requests: z.number(),
});

/** 개인 집계 행. */
export type PersonUsage = z.infer<typeof personUsageSchema>;

/** 드릴다운 응답. */
export const drilldownResponseSchema = z.object({
  month: z.string(),
  division: z.string(),
  people: z.array(personUsageSchema),
});

/** 본인 사용량 응답 (임직원 포털). 실청구는 담기지 않는다. */
export const myUsageResponseSchema = z.object({
  month: z.string(),
  email: z.string(),
  spendUsd: z.number(),
  subscriptions: z.array(personUsageSchema),
});
