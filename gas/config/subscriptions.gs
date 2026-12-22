/**
 * ===================================================================
 * 구독 레지스트리 — 이 프로젝트의 단일 진실 원천
 * ===================================================================
 * `docs/04-sheet-spec.md` §0과 1:1로 대응한다.
 *
 * 왜 레지스트리로 모았는가:
 *  1) 명부의 열 그룹은 **구독 × 등급 8개**인데 사용량 탭은 **5개**다.
 *     API가 사용량을 조직(구독) 단위로 주고 등급은 그 안의 좌석 속성이기 때문이다.
 *     두 축이 다르므로 매핑을 한 곳에 적어두지 않으면 호출부마다 분기가 생긴다.
 *  2) `API연동` 탭의 항목명이 구독마다 제각각이다(Q-13 미완료).
 *     각 구독이 자기 항목명을 들고 있으면 통일 전에도 코드가 동작한다.
 *
 * ⚠️ 시트의 그룹 헤더(1행) 문자열을 그대로 적는다. 시트에서 이름을 바꾸면 여기도 바꿔야 한다.
 *
 * `configGroup` 실측 확인 (2026-12-04, `debug_inspectApiConfig()`):
 * `Claude Enterprise` / `Claude Team` / `Claude Team_teammint` / `ChatGPT Enterprise` /
 * `ChatGPT Business`. 전에는 `Claude Team Premium`·`Claude Team Premium _teammint`로 적혀
 * 있어 **좌석수·한도가 4개 구독에서 조용히 `null`** 이었다. 등급은 항목명(`좌석수_프리미엄`
 * 등)으로 갈리므로 그룹 이름에 등급을 넣지 않는다.
 */

/** 좌석 등급. 등급 구분이 없는 Enterprise 플랜은 `none`. */
var PLAN_TIER = { NONE: 'none', PREMIUM: 'premium', STANDARD: 'standard' };

/**
 * 결제 방식. **비용을 어디서 가져올지**를 가른다 (2026-12-04 확정).
 *
 * - `POSTPAID` — 쓴 만큼 나중에 청구된다. 비용 = 사용량 탭의 `total_net_spend_usd`
 * - `PREPAID`  — 좌석을 먼저 사둔다. 비용 = 명부에 적힌 **좌석 요금**이고,
 *   로우데이터는 요청수·모델·제품 상세로만 쓴다.
 *
 * 선결제 구독의 API 사용액을 비용으로 쓰면 안 되는 이유: 그 달 많이 써도 적게 써도
 * **나간 돈은 같다.** 사용액을 비용 칸에 넣으면 지불하지도 않은 돈이 줄었다 늘었다 하고,
 * 로우데이터가 없는 달은 좌석을 샀는데도 $0으로 찍힌다.
 */
var BILLING_MODE = { POSTPAID: 'postpaid', PREPAID: 'prepaid' };

/**
 * 제공사가 사용량을 **어느 축까지 주는지** (2026-12-04 확정, Q-25).
 *
 * Anthropic은 제품·모델·요청수를 전부 주지만, OpenAI의 ChatGPT Enterprise 내보내기는
 * **계정별 금액 한 칸**뿐이다. 없는 축을 `기타`·`미상`으로 채우면 두 가지가 망가진다:
 *  1) 전체 탭에서 ChatGPT 금액이 Claude의 **진짜 `기타` 제품과 한 막대로 합쳐진다.**
 *     그 막대의 숫자는 어느 쪽도 아닌 값이 된다.
 *  2) 모델 차트가 `미상` 한 줄이 되어, 데이터가 없는 것인지 모델이 하나인 것인지
 *     구분되지 않는다.
 *
 * 그래서 **없다고 선언하고 화면에서 그 패널을 숨긴다.** 빈 차트를 그리지 않는다.
 */
var DETAIL_AXES = {
  /** 제품·모델·요청수를 모두 제공 (Anthropic) */
  FULL: { product: true, model: true, requests: true },
  /** 금액만 제공 — 제품·모델·요청수 없음 (OpenAI ChatGPT Enterprise) */
  SPEND_ONLY: { product: false, model: false, requests: false },
};

/**
 * 구독 레지스트리.
 *
 * - `memberGroup`: 명부 1행의 병합 그룹 헤더 문자열 (열 위치 대신 이름으로 찾는다)
 * - `usageSheet`: 사용량 탭 이름. 등급이 달라도 같은 탭을 공유할 수 있다
 * - `configGroup`: `API연동` 1행의 그룹 헤더 문자열
 * - `limitItem`: `API연동`에서 1인당 한도를 담은 항목명
 * - `seatTotalItem` / `seatAssignedItem`: 계약 좌석수 / 할당 좌석수 항목명
 *   (등급별 구독은 할당 좌석수를 따로 두지 않아 `null`)
 * - `hasAccountEmailColumn`: 명부 그룹에 계정이메일 열이 있는지
 *   (Claude는 사내이메일을 그대로 쓰므로 없다)
 * - `isSharedAccount`: 한 계정을 여러 명이 공유할 수 있는 구독인지 (Q-1)
 * - `billingMode`: 결제 방식. 비용을 사용량에서 읽을지 좌석 요금에서 읽을지를 가른다
 * - `hasCustomLimit`: 사람마다 다른 **맞춤한도**가 있는지.
 *   Claude Enterprise만 `true`다 — 나머지는 좌석 요금이 곧 금액이라 "한도 대비"가 성립하지 않는다
 * - `detailAxes`: 제공사가 주는 상세 축 (`DETAIL_AXES`). 없는 축은 화면에서 패널을 숨긴다
 */
var SUBSCRIPTIONS = [
  {
    key: 'claude-ent',
    // `API연동`의 좌석수가 **계약 수량**인지 (Q-95). true면 배정이 모자란 만큼을
    // `미할당`으로 계상한다 — 계약했으면 안 줘도 돈이 나가기 때문이다.
    seatTotalIsContract: true,
    groupKey: 'claude-ent',
    provider: 'anthropic',
    label: 'Claude Enterprise',
    tier: PLAN_TIER.NONE,
    company: 'hq',
    memberGroup: 'Claude Enterprise',
    usageSheet: 'Claude_엔터프라이즈',
    configGroup: 'Claude Enterprise',
    limitItem: '1인당한도_USD',
    seatTotalItem: '총시트수',
    seatAssignedItem: '할당시트수',
    hasAccountEmailColumn: false,
    isSharedAccount: false,
    billingMode: BILLING_MODE.POSTPAID,
    hasCustomLimit: true,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: false,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    detailAxes: DETAIL_AXES.FULL,
  },
  {
    key: 'claude-team-premium',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'claude-team',
    provider: 'anthropic',
    label: 'Claude Team Premium',
    tier: PLAN_TIER.PREMIUM,
    company: 'hq',
    memberGroup: 'Claude Team Premium',
    usageSheet: 'Claude_팀프리미엄',
    configGroup: 'Claude Team',
    limitItem: '한도_프리미엄_USD',
    seatTotalItem: '좌석수_프리미엄',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    detailAxes: DETAIL_AXES.FULL,
  },
  {
    key: 'claude-team-standard',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'claude-team',
    provider: 'anthropic',
    label: 'Claude Team Standard',
    tier: PLAN_TIER.STANDARD,
    company: 'hq',
    memberGroup: 'Claude Team Standard',
    usageSheet: 'Claude_팀프리미엄',
    configGroup: 'Claude Team',
    limitItem: '한도_스탠다드_USD',
    seatTotalItem: '좌석수_스탠다드',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    detailAxes: DETAIL_AXES.FULL,
  },
  {
    key: 'claude-team-premium-teammint',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'claude-team-teammint',
    provider: 'anthropic',
    label: 'Claude Team Premium (팀민트)',
    tier: PLAN_TIER.PREMIUM,
    company: 'teammint',
    memberGroup: 'Claude Team Premium_teammint',
    usageSheet: 'Claude_팀프리미엄(팀민트)',
    configGroup: 'Claude Team_teammint',
    limitItem: '한도_프리미엄_USD',
    seatTotalItem: '좌석수_프리미엄',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    detailAxes: DETAIL_AXES.FULL,
  },
  {
    key: 'claude-team-standard-teammint',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'claude-team-teammint',
    provider: 'anthropic',
    label: 'Claude Team Standard (팀민트)',
    tier: PLAN_TIER.STANDARD,
    company: 'teammint',
    memberGroup: 'Claude Team Standard_teammint',
    usageSheet: 'Claude_팀프리미엄(팀민트)',
    configGroup: 'Claude Team_teammint',
    limitItem: '한도_스탠다드_USD',
    seatTotalItem: '좌석수_스탠다드',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    detailAxes: DETAIL_AXES.FULL,
  },
  {
    key: 'chatgpt-ent',
    // `API연동`의 좌석수가 **계약 수량**인지 (Q-95). true면 배정이 모자란 만큼을
    // `미할당`으로 계상한다 — 계약했으면 안 줘도 돈이 나가기 때문이다.
    seatTotalIsContract: true,
    groupKey: 'chatgpt-ent',
    provider: 'openai',
    label: 'ChatGPT Enterprise',
    tier: PLAN_TIER.NONE,
    company: 'hq',
    memberGroup: 'ChatGPT Enterprise',
    usageSheet: 'ChatGPT_엔터프라이즈',
    configGroup: 'ChatGPT Enterprise',
    limitItem: '엔터프라이즈_시트당비용_USD',
    seatTotalItem: '엔터프라이즈_총시트수',
    seatAssignedItem: '엔터프라이즈_시트수',
    hasAccountEmailColumn: true,
    isSharedAccount: true, // 그룹계정 이메일 — 여러 명이 공유 (Q-1)
    /*
      **후결제다 (2026-12-08 정정 — Q-24를 되돌린다).**
      $77은 고정비용이 아니라 **사람마다 쓸 수 있는 한도**다 — Claude Enterprise와
      같은 구조여서, 비용은 좌석 수가 아니라 **쓴 만큼**에서 나온다.
      그 금액은 `ChatGPT_엔터프라이즈` 탭의 로우데이터에 이미 있다.

      Q-24는 그 값을 "크레딧 추정치라 청구액이 아니다"로 보고 선결제로 두었는데,
      그러면 한도가 좌석 단가로 읽혀 50석 × $77 = $3,850이 **가지고 있기만 해도
      나가는 돈**으로 잡혔다. 한도는 최대치이지 지출이 아니다.
    */
    billingMode: BILLING_MODE.POSTPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: false,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: true,
    /*
      `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
      여기서 false로 두는 이유: 그 칸에 적힌 $77은 이름(`시트당비용`)과 달리
      **사람당 한도**다. 명부가 비면 그 값으로 폴백하는 것이 맞다.
      ⚠️ 시트 항목 이름이 뜻과 어긋난다 — 이름만 보고 비용으로 읽으면 또 같은 사고가 난다.
    */
    apiLimitItemIsSeatPrice: false,
    // OpenAI 내보내기가 계정별 금액만 준다 (Q-25). 2026-12-04 실측으로 확인.
    detailAxes: DETAIL_AXES.SPEND_ONLY,
  },
  {
    key: 'chatgpt-biz-premium',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'chatgpt-biz',
    provider: 'openai',
    label: 'ChatGPT Business Premium',
    tier: PLAN_TIER.PREMIUM,
    company: 'hq',
    memberGroup: 'ChatGPT Business Premium',
    usageSheet: 'ChatGPT_비즈니스',
    configGroup: 'ChatGPT Business',
    limitItem: '한도_프리미엄_USD',
    seatTotalItem: '좌석수_프리미엄',
    seatAssignedItem: null,
    hasAccountEmailColumn: true,
    isSharedAccount: true,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    // 2026-12-07 실측: Business도 Enterprise와 **같은 OpenAI 내보내기 모양**이다
    // (`월 / Email / Credits / Estimated costs / Tokens / Lines of code`). 제품·모델·요청수가 없다.
    detailAxes: DETAIL_AXES.SPEND_ONLY,
  },
  {
    key: 'chatgpt-biz-standard',
    /*
      `API연동`의 좌석수가 **계약 수량이 아니다** (Q-95). 이 플랜은 관리자가 콘솔에서
      좌석을 언제든 더할 수 있어, 시트의 숫자는 사람이 적어 둔 참고값이다.
      그 값으로 `미할당`을 계상하면 **아무도 안 산 좌석에 돈이 붙는다.**
      비용은 명부에 실제로 부여된 좌석(=`부여월` 기준)만 센다.
    */
    seatTotalIsContract: false,
    groupKey: 'chatgpt-biz',
    provider: 'openai',
    label: 'ChatGPT Business Standard',
    tier: PLAN_TIER.STANDARD,
    company: 'hq',
    memberGroup: 'ChatGPT Business Standard',
    usageSheet: 'ChatGPT_비즈니스',
    configGroup: 'ChatGPT Business',
    limitItem: '한도_스탠다드_USD',
    seatTotalItem: '좌석수_스탠다드',
    seatAssignedItem: null,
    hasAccountEmailColumn: true,
    isSharedAccount: true,
    billingMode: BILLING_MODE.PREPAID,
    hasCustomLimit: false,
    // `한도` 칸의 숫자가 **좌석 요금**인지. true면 사람별 한도로 읽지 않는다.
    limitIsSeatPrice: true,
    // 사용량 탭의 금액이 **개인 사용 수준**을 뜻하는지 (설정한도와 비교할 수 있는 값인지).
    usageSpendIsPersonal: false,
    // `API연동`의 `limitItem`이 **좌석 비용**인지. true면 개인 한도 폴백에 쓰지 않는다.
    apiLimitItemIsSeatPrice: false,
    // Business 프리미엄과 같은 탭을 쓴다. 같은 이유로 금액만 있다.
    detailAxes: DETAIL_AXES.SPEND_ONLY,
  },
];

/** 시트 탭 이름 상수. 문자열을 코드 여기저기에 흩지 않기 위해 모아둔다. */
var SHEET_NAMES = {
  SUMMARY: '요약',
  ACTIVE_MEMBERS: 'AI사용자_명부',
  LEFT_MEMBERS: 'AI퇴사자_명부',
  API_CONFIG: 'API연동',
  EXPORT_MAP: '시트_내보내기',
  ORG_MAPPING: '_조직_본부매핑',
  ROLLUP_MONTHLY: '_집계_월별',
  ROLLUP_PERSON: '_집계_개인월별',
  AUDIT_LOG: '_감사로그',
  TASK_QUEUE: '_작업큐',
  ACCOUNTS: '_계정',
  BILLING: '_청구',
  EXCHANGE_RATE: '_환율',
};

/**
 * 레지스트리 키로 구독 정의를 찾는다.
 * @param {string} key 구독 레지스트리 키
 * @returns {Object|null} 구독 정의 또는 null
 */
function config_findSubscription(key) {
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].key === key) return SUBSCRIPTIONS[i];
  }
  return null;
}

/**
 * 사용량 탭 이름 목록을 중복 없이 돌려준다.
 *
 * 등급이 다른 구독이 같은 탭을 공유하므로(예: Team Premium·Standard → `Claude_팀프리미엄`)
 * 수집 시 같은 탭을 두 번 읽지 않도록 여기서 한 번 추린다.
 * @returns {string[]} 사용량 탭 이름 배열
 */
function config_listUsageSheets() {
  var seen = {};
  var result = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    var name = SUBSCRIPTIONS[i].usageSheet;
    if (!seen[name]) {
      seen[name] = true;
      result.push(name);
    }
  }
  return result;
}

/**
 * 사용량 탭 이름 → 그 탭을 쓰는 구독 정의 배열.
 * @param {string} sheetName 사용량 탭 이름
 * @returns {Object[]} 구독 정의 배열 (없으면 빈 배열)
 */
function config_findBySheet(sheetName) {
  var found = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].usageSheet === sheetName) found.push(SUBSCRIPTIONS[i]);
  }
  return found;
}

/**
 * 구독 그룹에 속한 **집계 키 전부**를 돌려준다.
 *
 * 그룹 키 자신을 함께 넣는 이유: 등급을 가리지 못한 사용량은 `_집계_월별`의 `구독키` 칸에
 * **그룹 키로** 기록된다(`config_resolveSubscription` 참고). 구독 키만으로 거르면
 * 그 금액이 통째로 빠져 **탭 합계가 전체 합계와 어긋난다.**
 * @param {string} groupKey 그룹 키
 * @returns {string[]} 그룹 키 + 소속 구독 키 배열
 */
function config_keysForGroup(groupKey) {
  var keys = [groupKey];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === groupKey) keys.push(SUBSCRIPTIONS[i].key);
  }
  return keys;
}

/**
 * 화면 탭으로 쓸 구독 그룹 목록을 돌려준다.
 *
 * 레지스트리는 등급까지 쪼개 8개지만, 좌석·시트 수가 따로 관리되는 단위는 **5개 그룹**이다.
 * 사용자가 보는 탭은 그 5개다.
 * @returns {Object[]} `{groupKey, label, provider, company, seatTotalItems}` 배열 (레지스트리 순서)
 */
/**
 * 대시보드 상단에 **따로 카드를 띄울** 구독 그룹.
 *
 * 프론트에 그룹 키를 박지 않는 이유 (CLAUDE.md §9.8): 구독이 늘거나 이름이 바뀔 때
 * 화면과 레지스트리가 **조용히 갈린다.** 어느 그룹을 강조할지는 운영 판단이므로
 * 여기 한 줄로 바꾼다.
 *
 * 왜 이 둘인가: 선결제 좌석 요금이라 **쓰든 안 쓰든 매달 같은 금액이 나가고**,
 * 본사와 자회사가 따로 계약돼 합산하면 어느 쪽이 늘었는지 안 보인다 (D-2).
 */
var KPI_CARD_GROUPS = ['claude-team', 'claude-team-teammint'];

function config_listGroups() {
  var seen = {};
  var groups = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    var key = SUBSCRIPTIONS[i].groupKey;
    if (seen[key]) continue;
    seen[key] = true;
    groups.push({
      groupKey: key,
      label: config_groupLabel(key),
      provider: SUBSCRIPTIONS[i].provider,
      company: SUBSCRIPTIONS[i].company,
      // 화면이 열·카드를 골라 보여주려면 그룹마다 이 두 성질을 알아야 한다.
      // 프론트에 구독 5개를 박아두면 구독이 늘 때 갈린다 (CLAUDE.md §9.8).
      billingMode: SUBSCRIPTIONS[i].billingMode,
      hasCustomLimit: config_groupHasCustomLimit(key),
      // 없는 축은 화면이 패널을 통째로 숨긴다. 빈 차트를 그리면 "데이터가 없다"와
      // "0이다"가 같아 보인다 (Q-25).
      detailAxes: config_groupDetailAxes(key),
      // 상단 KPI 카드로 띄울 그룹인지. 금액은 조회가 채운다.
      kpiCard: KPI_CARD_GROUPS.indexOf(key) > -1,
      // 그 달 금액. `svc_getUsageSummary`가 채우고, 다른 경로에서는 null로 남는다 —
      // 0으로 두면 "안 썼다"로 읽혀 **모름과 0이 같아진다** (§9.8).
      spendUsd: null,
    });
  }
  return groups;
}

/**
 * 구독 그룹 키 → 사람이 읽을 이름.
 *
 * 그룹 키는 **사용량 탭을 공유하는 구독 묶음**의 식별자다(등급만 다른 짝).
 * 등급을 가릴 수 없는 사용량을 어디에 기록할지 결정할 때 쓴다.
 * @param {string} groupKey 그룹 키
 * @returns {string} 표시 이름
 */
function config_groupLabel(groupKey) {
  var labels = {
    'claude-ent': 'Claude Enterprise',
    'claude-team': 'Claude Team',
    'claude-team-teammint': 'Claude Team (팀민트)',
    'chatgpt-ent': 'ChatGPT Enterprise',
    'chatgpt-biz': 'ChatGPT Business',
  };
  return labels[groupKey] || groupKey;
}

/**
 * 그룹 안에 맞춤한도를 가진 구독이 하나라도 있는지.
 *
 * 화면에서 `맞춤한도`·`한도대비` 열을 보일지 결정한다. 선결제 구독은
 * 좌석 요금이 곧 금액이라 한도가 없고, 그럼 두 열은 전부 `—`로 채워져 자리만 차지한다.
 * @param {string} groupKey 그룹 키
 * @returns {boolean} 맞춤한도를 쓰는 그룹이면 true
 */
function config_groupHasCustomLimit(groupKey) {
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === groupKey && SUBSCRIPTIONS[i].hasCustomLimit) return true;
  }
  return false;
}

/**
 * 그룹이 제공하는 상세 축을 합친다.
 *
 * **OR로 합치는 이유**: 한 그룹 안에 축이 다른 구독이 섞일 수 있다. 하나라도 그 축을 주면
 * 패널에 그릴 내용이 있으므로 그린다. AND로 묶으면 축을 주는 구독의 데이터까지 숨겨진다.
 *
 * `groupKey`가 빈 문자열(전체 탭)이면 모든 구독을 합친다 — Claude가 전부 주므로
 * 전체 탭에서는 패널이 그대로 보인다.
 * @param {string} groupKey 그룹 키. 빈 문자열이면 전체
 * @returns {{product: boolean, model: boolean, requests: boolean}} 축별 제공 여부
 */
function config_groupDetailAxes(groupKey) {
  var merged = { product: false, model: false, requests: false };

  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (groupKey !== '' && SUBSCRIPTIONS[i].groupKey !== groupKey) continue;
    var axes = SUBSCRIPTIONS[i].detailAxes;
    if (axes.product) merged.product = true;
    if (axes.model) merged.model = true;
    if (axes.requests) merged.requests = true;
  }

  return merged;
}

/**
 * 선결제 구독 목록. 기본값 집계(좌석 요금 계상)가 필요한 구독들이다.
 * @returns {Object[]} 선결제 구독 정의 배열
 */
function config_listPrepaidSubscriptions() {
  var result = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].billingMode === BILLING_MODE.PREPAID) result.push(SUBSCRIPTIONS[i]);
  }
  return result;
}

/**
 * 사용량 행 하나가 **어느 구독에 속하는지** 판정한다.
 *
 * 왜 단순하지 않은가: 사용량 탭 5개가 구독 8개를 담고, 탭을 공유하는 짝은 **등급만 다르다**.
 * 등급은 사용량 데이터 어디에도 없고 **명부의 좌석 정보에만** 있다.
 *
 * 그런데 명부의 한도·라이선스 열이 전부 공백이면(Q-15) 좌석이 한 건도 만들어지지 않아
 * 등급을 가릴 수 없다. 그때 한쪽 등급에 몰아넣으면 **조용히 틀린 분류**가 된다.
 * 그래서 가릴 수 없으면 **그룹 키**를 돌려주고, 호출 측이 "미해결"로 집계·보고하게 한다.
 * @param {string} sheetName 사용량 탭 이름
 * @param {Object[]} seats 해당 사용자의 좌석 배열 (`EmployeeRecord.seats`)
 * @returns {{key: string, groupKey: string, resolved: boolean}|null} 판정 결과. 탭이 레지스트리에 없으면 null
 */
function config_resolveSubscription(sheetName, seats) {
  var candidates = config_findBySheet(sheetName);
  if (candidates.length === 0) return null;

  var groupKey = candidates[0].groupKey;

  // 탭을 한 구독만 쓰면 등급을 가릴 필요가 없다.
  if (candidates.length === 1) {
    return { key: candidates[0].key, groupKey: groupKey, resolved: true };
  }

  // 명부 좌석으로 등급을 가린다. 후보 중 이 사람이 실제로 가진 좌석을 찾는다.
  for (var s = 0; seats && s < seats.length; s++) {
    for (var c = 0; c < candidates.length; c++) {
      if (seats[s].subscriptionKey === candidates[c].key) {
        return { key: candidates[c].key, groupKey: groupKey, resolved: true };
      }
    }
  }

  // 가릴 수 없음 — 그룹 단위로만 기록한다.
  return { key: groupKey, groupKey: groupKey, resolved: false };
}

/**
 * 구독 키 → 사람이 읽을 이름. 그룹 키도 받는다.
 *
 * 실청구(`_청구`)의 `구독키`는 **사람이 손으로 적는다.** 레지스트리 키일 수도, 그룹 키일
 * 수도, 오타일 수도 있다. 못 찾으면 **원문을 그대로 돌려준다** — 화면에서 사라지면
 * 그 금액이 어디로 갔는지 알 수 없고, 합계만 안 맞는 것으로 보인다.
 * @param {string} key 구독 키 또는 그룹 키
 * @returns {string} 표시 이름. 못 찾으면 원문
 */
function config_subscriptionLabel(key) {
  var sub = config_findSubscription(key);
  if (sub) return sub.label;

  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === key) return config_groupLabel(key);
  }
  return key;
}

/**
 * 구독 그룹에 연결된 사용량 탭 이름을 돌려준다.
 *
 * 그룹 하나에 등급이 둘 있어도 **탭은 하나**다 (예: Team Premium·Standard →
 * `Claude_팀프리미엄`). 그래서 먼저 찾은 것을 쓴다.
 * @param {string} groupKey 구독 그룹 키
 * @returns {string} 사용량 탭 이름. 없으면 `''`
 */
function config_usageSheetForGroup(groupKey) {
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === groupKey) return SUBSCRIPTIONS[i].usageSheet;
  }
  return '';
}

/**
 * 그 구독의 `한도` 칸이 **좌석 요금인지** 알려준다.
 *
 * 결제 방식(`billingMode`)과 나누는 이유: 둘은 같은 질문이 아니다. ChatGPT Enterprise는
 * 선결제지만 사람마다 **설정한도**가 따로 있고, Claude Team은 선결제이면서 그 칸이
 * 좌석 요금($125)이다. 하나로 묶으면 ChatGPT Enterprise의 설정한도가 화면에서
 * **설정된 적 없는 것처럼** 사라진다.
 * @param {string} subscriptionKey 구독 키 또는 그룹 키
 * @returns {boolean} 좌석 요금이면 true
 */
function config_limitIsSeatPrice(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.limitIsSeatPrice === true;

  // 등급을 가리지 못한 사용량은 **그룹 키**로 들어온다. 그룹 안의 구독으로 판정한다.
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === subscriptionKey) {
      return SUBSCRIPTIONS[i].limitIsSeatPrice === true;
    }
  }
  return false;
}

/**
 * 그 구독의 사용량 탭 금액이 **개인 사용 수준**을 뜻하는지 알려준다.
 *
 * ChatGPT Enterprise가 그렇다: 사람마다 크레딧 한도($77)가 있고, 내보내기의
 * `Estimated costs`는 그 한도에 대한 **소진량**이다. 개인 화면에서 좌석 요금을
 * 보여주면 전원이 같은 숫자라 **한도를 얼마나 썼는지를 볼 수 없다.**
 *
 * ⚠️ 비용(`_집계_월별`·대시보드)은 여전히 **좌석 요금**이다 (Q-24).
 * 실제로 나가는 돈은 시트당 정액이고, 추정치를 비용 칸에 넣으면
 * **지불하지 않은 돈이 오르내린다.** 그래서 개인 집계에서만 이 값을 쓴다.
 * @param {string} subscriptionKey 구독 키 또는 그룹 키
 * @returns {boolean} 개인 사용 수준이면 true
 */
function config_usageSpendIsPersonal(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.usageSpendIsPersonal === true;

  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === subscriptionKey) {
      return SUBSCRIPTIONS[i].usageSpendIsPersonal === true;
    }
  }
  return false;
}

/**
 * `API연동`의 1인당 한도 항목이 사실은 **좌석 비용**인지 알려준다.
 *
 * ChatGPT Enterprise의 `엔터프라이즈_시트당비용_USD`가 그렇다. 좌석 요금 계산에는
 * 맞는 값이지만 **개인 설정한도가 아니다** — 한도는 사람마다 다르고($77) 명부에 있다.
 * 명부가 비었다고 이 값으로 폴백하면 화면에 **$33이 설정한도로 찍히고**,
 * 사람은 그게 실제 설정값인 줄 알게 된다. 비워 두면 `미상`으로 드러난다.
 * @param {string} subscriptionKey 구독 키 또는 그룹 키
 * @returns {boolean} 좌석 비용이면 true
 */
function config_apiLimitItemIsSeatPrice(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.apiLimitItemIsSeatPrice === true;

  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === subscriptionKey) {
      return SUBSCRIPTIONS[i].apiLimitItemIsSeatPrice === true;
    }
  }
  return false;
}

/**
 * 그 구독이 **사람마다 다른 맞춤한도**를 쓰는지 알려준다.
 *
 * `config_groupHasCustomLimit`의 구독 단위 판이다. 그룹은 OR로 합치지만
 * 여기서는 한 구독만 본다 — 개인 화면은 그룹이 아니라 구독 행을 다루기 때문이다.
 *
 * 쓰이는 곳이 둘이다:
 *  1) 임직원 `내 사용량`의 KPI 타일 — 사용액과 한도를 **같은 구독 집합**에서 센다.
 *     전에는 사용액만 전 구독 합계라, 선결제 좌석 요금($125)이 사용액에 섞이고
 *     한도에는 안 섞여 **남은 한도가 음수**가 됐다 (Q-58은 한도 칸만 고쳤다).
 *  2) 본부 내보내기 — 한도 대비율·제품 비중이 뜻을 갖는 구독만 담는다.
 *
 * 구독 키를 프론트에 박지 않고 여기서 가리는 이유: 구독이 늘거나 플랜이 바뀌면
 * 레지스트리 한 줄만 고치면 된다. 화면에 박으면 고칠 곳이 갈린다 (CLAUDE.md §9.8).
 * @param {string} subscriptionKey 구독 키 또는 그룹 키
 * @returns {boolean} 맞춤한도를 쓰면 true
 */
function config_hasCustomLimit(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.hasCustomLimit === true;

  // 등급을 가리지 못한 사용량은 **그룹 키**로 들어온다. 그룹 안의 구독으로 판정한다.
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === subscriptionKey) {
      return SUBSCRIPTIONS[i].hasCustomLimit === true;
    }
  }
  return false;
}

/**
 * 맞춤한도를 쓰는 구독 키 전부. 지금은 Claude Enterprise 하나다.
 * @returns {string[]} 구독 키 배열
 */
function config_customLimitSubscriptionKeys() {
  var keys = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].hasCustomLimit) keys.push(SUBSCRIPTIONS[i].key);
  }
  return keys;
}
