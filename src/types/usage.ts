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
  /** 좌석 등급. 등급 구분이 없는 Enterprise는 `none` */
  tier: z.enum(['none', 'premium', 'standard']),
  /** 결제 방식 */
  billingMode: z.enum(['postpaid', 'prepaid']),
  /** 계약 좌석수. `API연동` 탭에서 못 찾으면 null */
  seatTotal: z.number().nullable(),
  /**
   * **배정된** 좌석수. 잔여 좌석(`설정 − 배정`)의 근거다.
   *
   * **당월은 제공사 API 실측, 과거 달은 명부다** (Q-107). 콘솔이 보여주는 수는
   * 멤버 + 대기 중인 초대라(Q-38) 명부로 세면 **아직 수락하지 않은 사람**이 빠져
   * 적게 나온다. 잔여 좌석은 「지금 몇 명 더 초대할 수 있나」에 답하는 조치용
   * 숫자라 콘솔과 어긋나면 안 된다 — 빈 좌석이 없는데 초대하면 400이 난다 (Q-39).
   * 과거 달에 실측을 쓰지 않는 이유는 그 칸이 **현재 값 하나**라 10월을 골라도
   * 12월 숫자가 나오기 때문이다 (Q-98).
   */
  seatAssigned: z.number().nullable(),
  /**
   * 좌석 숫자의 출처 (Q-107). `api`면 그 달은 콘솔 실측이다.
   *
   * 한 칸에 출처가 둘이라 **화면이 밝혀야 한다** — 11월과 12월 숫자의 성격이
   * 다르다는 것을 모르면 「왜 지난달은 안 맞지」가 된다.
   *
   * **선택 칸이다** — 구버전 백엔드는 보내지 않는다 (Q-71).
   */
  seatSource: z.enum(['api', 'roster']).optional(),
  /**
   * 명부로 센 좌석 수 (Q-107). 실측과 다르면 **명부에 없는 좌석**이 있다는 뜻이다.
   *
   * 대기 중인 초대이거나, 명부에 아직 없는 자회사 사용자다. 차이를 화면이 적어
   * 명부를 채울 거리를 준다 — 숫자만 맞춰 놓고 차이를 숨기면 영영 안 채워진다.
   *
   * **선택 칸이다.**
   */
  rosterSeatCount: z.number().optional(),
  /**
   * 설정 좌석의 출처 (2026-12-28). `roster`면 **그 달 명부 좌석**을 쓴 것이다.
   *
   * `API연동`의 좌석수는 현재 시점의 한 값이라 과거 달에 쓰면 11월 칸에 12월
   * 숫자가 들어간다. 좌석을 콘솔에서 필요할 때 더하는 구독(선결제 6종, Q-95)은
   * 과거 달에 명부로 되돌아가고, 그러면 설정 = 배정 = 보유라 **도입률이 늘
   * 100%**가 된다. 측정이 아니라 **가정**이므로 화면이 그렇게 적어야 한다 —
   * 안 적으면 「지난달은 왜 늘 100%인가」로 읽힌다.
   *
   * 계약 수량인 구독(Enterprise 2종)은 과거 달에도 `config`다.
   *
   * **선택 칸이다** — 구버전 백엔드는 보내지 않는다 (Q-71).
   */
  seatTotalSource: z.enum(['config', 'roster']).optional(),
  /**
   * 좌석수를 못 찾은 이유. 찾았으면 빈 문자열.
   *
   * `0석`과 `설정을 못 찾음`은 전혀 다른 상황이라 화면에서 구분해 보여줘야 한다.
   * `API연동`의 그룹 헤더가 한 글자만 달라져도 조용히 null이 되기 때문이다.
   */
  seatReason: z.string(),
  /** 이 구독(등급)으로 실제 사용 기록이 있는 인원 */
  activeUserCount: z.number(),
  /**
   * 그 달 좌석을 가졌던 인원. **`seatAssigned`와 같은 값이다** (Q-98 — 한 좌석이
   * 한 사람에게 붙는다). 도입률의 분자이기도 하다 (Q-106).
   *
   * 사용 인원과 나눔 이유: 선결제는 **안 써도 돈이 나간다**(Q-21).
   * 요금의 근거는 쓴 사람 수가 아니라 좌석을 가졌던 사람 수다.
   */
  personCount: z.number(),
  /** 구독 기본 1인 한도. 못 찾으면 null */
  limitUsd: z.number().nullable(),
});

/** 구독 정보. */
export type SubscriptionInfo = z.infer<typeof subscriptionInfoSchema>;

/**
 * 제공사가 주는 상세 축 (Q-25).
 *
 * OpenAI의 ChatGPT Enterprise 내보내기는 **계정별 금액 한 칸**만 준다. 없는 축을
 * `기타`·`미상`으로 채워 차트를 그리면 "데이터가 없다"와 "값이 하나다"가 화면에서
 * 같아 보이므로, 서버가 없다고 알려주고 화면은 그 패널을 **숨긴다**.
 */
export const detailAxesSchema = z.object({
  /** 제품별(Chat·Claude Code…) 분해 가능 여부 */
  product: z.boolean(),
  /** 모델별 분해 가능 여부 */
  model: z.boolean(),
  /** 요청수 집계 가능 여부 */
  requests: z.boolean(),
});

/** 상세 축 제공 여부. */
export type DetailAxes = z.infer<typeof detailAxesSchema>;

/**
 * 구독 그룹 — 화면의 탭 하나.
 *
 * 레지스트리는 등급까지 쪼개 8개지만, **좌석·시트 수가 따로 관리되는 단위는 5개 그룹**이다.
 * 사용자가 보는 탭은 그 5개이고, 서버가 레지스트리에서 만들어 내려준다
 * (프론트에 박아두면 구독이 늘 때 갈린다).
 */
export const subscriptionGroupSchema = z.object({
  groupKey: z.string(),
  label: z.string(),
  provider: z.string(),
  company: z.string(),
  /** `postpaid`=쓴 만큼 나중에 청구 / `prepaid`=좌석을 먼저 산다 */
  billingMode: z.enum(['postpaid', 'prepaid']),
  /** 사람마다 다른 맞춤한도를 쓰는 그룹인지 (Claude Enterprise만 true) */
  hasCustomLimit: z.boolean(),
  /** 이 그룹에서 그릴 수 있는 상세 축. 없는 축은 패널을 숨긴다 */
  detailAxes: detailAxesSchema,
});

/** 구독 그룹. */
export type SubscriptionGroup = z.infer<typeof subscriptionGroupSchema>;

/** 구독 하나의 실청구 (Q-44). */
export const billingRowSchema = z.object({
  subscriptionKey: z.string(),
  /** 사람이 읽을 이름. 레지스트리에 없는 키는 원문이 그대로 온다 */
  label: z.string(),
  /**
   * 청구 금액.
   *
   * `null`은 0이 아니라 **모름**이다. 시트에 한쪽 통화만 적혀 있고 그 달 환율도 없으면
   * 환산할 수 없다 (Q-18 — 모르는 달의 원화를 숫자로 찍지 않는다).
   */
  billedUsd: z.number().nullable(),
  billedKrw: z.number().nullable(),
  /** 입력값이 아니라 **환산한 값**인지. 청구서 금액과 혼동하지 않게 화면이 밝힌다 */
  isUsdDerived: z.boolean(),
  isKrwDerived: z.boolean(),
  note: z.string(),
});

/** 구독별 실청구 한 줄. */
export type BillingRow = z.infer<typeof billingRowSchema>;

/** 실청구 요약 (Q-9: 표시 전용, 계산에 쓰지 않는다). */
export const billingSummarySchema = z.object({
  /** 구독별 내역. 선택된 탭으로 걸러진 것이다 (Q-44) */
  rows: z.array(billingRowSchema),
  /** 합계. **한 줄이라도 모르면 null**이다 — 아는 것만 더하면 전체처럼 보인다 */
  totalUsd: z.number().nullable(),
  totalKrw: z.number().nullable(),
  /** 수기 입력이 있는지. false면 화면에 "미입력"으로 표시한다 */
  hasData: z.boolean(),
});

/** 대시보드 상단 KPI 요약. */
export const usageSummarySchema = z.object({
  month: z.string(),
  previousMonth: z.string(),
  /** 선택된 구독 그룹. 빈 문자열이면 전체 */
  groupKey: z.string(),
  /** 탭으로 쓸 구독 그룹 목록 */
  groups: z.array(subscriptionGroupSchema),
  spendUsd: z.number(),
  /** 전월 금액. 0이면 증감률이 `null`(신규)이 된다 */
  previousSpendUsd: z.number(),
  requests: z.number(),
  /**
   * 총 토큰 (입력 + 출력).
   *
   * 요청수를 주지 않는 구독(Q-25 — ChatGPT 2종)은 이 숫자가 **유일한 사용 강도
   * 지표**다. 좌석 요금은 써도 안 써도 같아서(Q-20) 비용으로는 활용도를 못 본다.
   */
  tokens: z.number(),
  activeUserCount: z.number(),
  /** 계약 좌석 합계 (우리가 돈을 내는 좌석) */
  seatTotal: z.number(),
  /** 배정된 좌석 합계. **도입률의 분모**는 이쪽이다 */
  seatAssignedTotal: z.number(),
  /*
    ⛔ `activeSeatCount`(구독별 활성 인원의 합)는 **지웠다** (2026-12-28, Q-106).
    도입률이 `설정 좌석 대비 보유 인원`이 되면서 쓰는 데가 없어졌는데, 이름이
    「도입률의 분자」라 남겨 두면 다음 화면이 그걸 집어 쓴다 (Q-99와 같은 판단).
    구독별 활성 인원은 `subscriptions[].activeUserCount`에 그대로 있다.
  */
  /**
   * 그 달 썼지만 **명부에 그 좌석이 없는** 사람 수 (Q-105).
   *
   * 도입률의 분자에서 빠진 인원이다 — 퇴사자이거나 명부에 아직 없는 사람이다.
   * 빼되 **숨기지 않는다**: 조용히 빼면 "왜 사용 인원이 보유 인원보다 적지"로
   * 읽히고, 조용히 더하면 도입률이 100%를 넘는다. 둘 다 사람을 헛돌게 한다.
   *
   * **선택 칸이다** — 구버전 백엔드는 보내지 않는다 (Q-71·Q-80과 같은 이유).
   */
  offRosterActiveCount: z.number().optional(),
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
  groupKey: z.string(),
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
/** 제품별 금액 (USD). 1인당 제품 비중 계산에 쓴다. */
export const productSpendSchema = z.object({
  Chat: z.number(),
  ClaudeCode: z.number(),
  ClaudeDesign: z.number(),
  Cowork: z.number(),
  Other: z.number(),
});

/** 제품별 금액. */
export type ProductSpend = z.infer<typeof productSpendSchema>;

export const personUsageSchema = z.object({
  month: z.string(),
  subscriptionKey: z.string(),
  email: z.string(),
  name: z.string(),
  /** 직급. 명부에 없으면 `-` */
  position: z.string(),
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
  /**
   * 한도가 **무제한**으로 적혀 있는지 (Q-4).
   *
   * `limitUsd`가 `null`인 것만으로는 구분되지 않는다 — 무제한도, 미배정도, 등급 미상도
   * 모두 `null`이다. 화면이 `미상`과 `무제한`을 **다르게** 보여주려면 이 칸이 필요하다.
   * 둘은 할 일이 다르다: 미상은 명부를 채워야 하고, 무제한은 그대로 두면 된다.
   */
  isUnlimited: z.boolean().optional(),
  requests: z.number(),
  products: productSpendSchema,
  /**
   * 제품별 요청수.
   *
   * 금액과 따로 두는 이유: 선결제 구독은 제품별 금액이 전부 0이라 (Q-20)
   * 금액으로는 비중을 만들 수 없다. 한 칸에 두 단위를 섞으면 나중에 금액으로
   * 더했을 때 조용히 틀린다 (§4.4 — 금액 변수에는 단위를 이름에 박는다).
   */
  productRequests: productSpendSchema.optional(),
  /**
   * 그 달에 **좌석은 있었으나 사용 기록이 없는** 행인지. 드릴다운 조회에만 담긴다.
   *
   * 선결제 구독은 좌석 요금이 금액으로 들어가 요청수 0인 행이 정상적으로 생긴다(Q-21).
   * 서버가 판정하는 이유: 요청수를 제공하지 않는 구독(Q-25)은 늘 0이라 `requests === 0`만
   * 보면 전원이 미사용으로 찍힌다. 그 구분에 레지스트리가 필요하다.
   */
  isUnused: z.boolean().optional(),
  /**
   * 퇴사자 명부에서 찾은 사람인지. 조회 시점에 명부를 보고 정한다.
   *
   * 집계 탭에 저장하지 않는 값이라 명부를 정리하면 화면이 바로 따라간다.
   */
  isResigned: z.boolean().optional(),
  /**
   * 명부에서 못 찾은 행인지. 서버가 판정한다.
   *
   * 공유 계정(`공용 …`)은 여기 해당하지 **않는다** — 매칭이 깨진 게 아니라
   * 여럿이 한 계정을 써서 사람에게 배분하지 않은 의도한 결과이다 (Q-1).
   */
  isUnmatched: z.boolean().optional(),
  /**
   * 집계 당시에는 명부에 없었는데 **지금은 있는** 행인지 (Q-112).
   *
   * 이름은 서버가 조회 시점에 되살리지만 **본부·부서는 집계 탭 값 그대로**다 —
   * 그 둘은 합계를 가르는 축이라 `_집계_월별`과 어긋나면 안 된다. 그래서 이 행은
   * 본부가 `미지정`으로 남는데, 이유를 적지 않으면 **명부를 채웠는데도 안 붙는다**고
   * 읽힌다. 그 달을 재집계하면 채워진다.
   */
  needsRollup: z.boolean().optional(),
  /**
   * 전월 같은 구독의 사용액. 드릴다운과 `내 사용량` 조회에 담긴다.
   *
   * 0이면 증감률이 `null`(신규)이 된다. 프론트가 그 판정을 하려면 **전월 금액 자체**가
   * 필요해서 서버가 함께 내려준다 — 화면에서 다시 조회하면 같은 탭을 두 번 읽는다.
   */
  previousSpendUsd: z.number().optional(),
  /**
   * 구독 표시 이름 (예: `Claude Enterprise`). `내 사용량` 조회에만 담긴다.
   *
   * 화면이 짓지 않는 이유: 프론트에 이름표를 박으면 구독이 늘 때 고칠 곳이 갈리고,
   * 빠뜨린 화면은 `claude-ent` 같은 키를 그대로 보여준다 (§9.8).
   *
   * `optional`인 이유: 구버전 백엔드는 이 칸을 보내지 않는다 (§9.2). 없으면 화면이
   * 키를 그대로 쓴다 — 보기 나쁠 뿐 화면은 뜬다 (Q-71).
   */
  label: z.string().optional(),
});

/** 개인 집계 행. */
export type PersonUsage = z.infer<typeof personUsageSchema>;

/** 드릴다운 응답. */
export const drilldownResponseSchema = z.object({
  month: z.string(),
  previousMonth: z.string(),
  groupKey: z.string(),
  division: z.string(),
  groups: z.array(subscriptionGroupSchema),
  people: z.array(personUsageSchema),
});

/** 드릴다운 결과. */
export type DrilldownResult = z.infer<typeof drilldownResponseSchema>;

/**
 * 환율 응답.
 *
 * `rateKrwPerUsd`가 `null`일 수 있는 이유: `API연동` 탭의 값이 비었거나 타당한 범위를
 * 벗어난 경우다(환율 칸에 50이 들어가 있던 사례가 있다). 그때 원화 표시를 막는다.
 */
export const exchangeRateSchema = z.object({
  rateKrwPerUsd: z.number().nullable(),
  source: z.string(),
  /** 실제로 적용된 환율의 월. 요청한 달에 수집분이 없으면 더 이른 달이 들어온다 */
  appliedMonth: z.string(),
  /** 월별 환율인지. false면 "모든 달을 같은 환율로 환산 중"이라는 뜻이다 */
  isMonthly: z.boolean(),
});

/** 환율 정보. */
export type ExchangeRate = z.infer<typeof exchangeRateSchema>;

/**
 * KPI 타일이 반영하는 구독의 합계. **서버가 고른다.**
 *
 * 사용액과 한도를 같은 구독 집합에서 세기 위한 칸이다. 전에는 사용액만 전 구독
 * 합계라 선결제 좌석 요금이 섞여 **남은 한도가 음수**가 됐다.
 *
 * 어느 구독인지 프론트가 정하지 않는 이유: 구독 키를 화면에 박으면 플랜이 바뀔 때
 * 고칠 곳이 갈린다. 서버 레지스트리가 유일한 기준이다 (CLAUDE.md §9.8).
 */
export const myUsageHeadlineSchema = z.object({
  /** 화면에 밝힐 구독 이름 (예: `Claude Enterprise`) */
  label: z.string(),
  /** 실제로 더한 구독 키. 표시용이 아니라 근거다 */
  subscriptionKeys: z.array(z.string()),
  /**
   * 그 달 그 구독의 행이 있었는지.
   *
   * `false`와 `spendUsd === 0`은 다르다 — 좌석이 없는 사람에게 `$0 / 한도 $50`을
   * 보여주면 받은 적 없는 한도를 가진 줄 안다 (§9.8 — `null`은 0이 아니다).
   */
  hasRows: z.boolean(),
  spendUsd: z.number(),
  /** `null`은 한도 없음이 아니라 **모름**이다 (미배정·무제한·등급 미상) */
  limitUsd: z.number().nullable(),
  /** 한도가 `무제한`으로 적혀 있는지 (Q-4·Q-70) */
  isUnlimited: z.boolean(),
});

/** KPI 타일에 쓸 합계. */
export type MyUsageHeadline = z.infer<typeof myUsageHeadlineSchema>;

/** 본인 사용량 응답 (임직원 포털). 실청구는 담기지 않는다. */
export const myUsageResponseSchema = z.object({
  month: z.string(),
  email: z.string(),
  /** 전 구독 합계. 표에는 그대로 쓰지만 KPI 타일은 `headline`을 쓴다 */
  spendUsd: z.number(),
  /**
   * KPI 타일이 반영할 구독의 합계.
   *
   * `optional`인 이유: GAS는 "붙여넣기 ≠ 배포"라(§9.2) 구버전 백엔드가 살아 있을 수
   * 있다. 없으면 화면이 타일을 비우고 이유를 적는다 — 스키마가 통째로 실패해
   * **화면이 안 뜨는 것**보다 낫다 (Q-71이 정확히 그 사고였다).
   */
  headline: myUsageHeadlineSchema.optional(),
  subscriptions: z.array(personUsageSchema),
});

/** 본인 사용량 결과. */
export type MyUsageResult = z.infer<typeof myUsageResponseSchema>;
