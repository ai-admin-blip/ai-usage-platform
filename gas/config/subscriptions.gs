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
 */

/** 좌석 등급. 등급 구분이 없는 Enterprise 플랜은 `none`. */
var PLAN_TIER = { NONE: 'none', PREMIUM: 'premium', STANDARD: 'standard' };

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
 */
var SUBSCRIPTIONS = [
  {
    key: 'claude-ent',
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
  },
  {
    key: 'claude-team-premium',
    provider: 'anthropic',
    label: 'Claude Team Premium',
    tier: PLAN_TIER.PREMIUM,
    company: 'hq',
    memberGroup: 'Claude Team Premium',
    usageSheet: 'Claude_팀프리미엄',
    configGroup: 'Claude Team Premium',
    limitItem: '한도_프리미엄_USD',
    seatTotalItem: '좌석수_프리미엄',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
  },
  {
    key: 'claude-team-standard',
    provider: 'anthropic',
    label: 'Claude Team Standard',
    tier: PLAN_TIER.STANDARD,
    company: 'hq',
    memberGroup: 'Claude Team Standard',
    usageSheet: 'Claude_팀프리미엄',
    configGroup: 'Claude Team Premium',
    limitItem: '한도_스탠다드_USD',
    seatTotalItem: '좌석수_스탠다드',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
  },
  {
    key: 'claude-team-premium-teammint',
    provider: 'anthropic',
    label: 'Claude Team Premium (팀민트)',
    tier: PLAN_TIER.PREMIUM,
    company: 'teammint',
    memberGroup: 'Claude Team Premium_teammint',
    usageSheet: 'Claude_팀프리미엄(팀민트)',
    configGroup: 'Claude Team Premium _teammint',
    limitItem: '한도_프리미엄_USD',
    seatTotalItem: '좌석수_프리미엄',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
  },
  {
    key: 'claude-team-standard-teammint',
    provider: 'anthropic',
    label: 'Claude Team Standard (팀민트)',
    tier: PLAN_TIER.STANDARD,
    company: 'teammint',
    memberGroup: 'Claude Team Standard_teammint',
    usageSheet: 'Claude_팀프리미엄(팀민트)',
    configGroup: 'Claude Team Premium _teammint',
    limitItem: '한도_스탠다드_USD',
    seatTotalItem: '좌석수_스탠다드',
    seatAssignedItem: null,
    hasAccountEmailColumn: false,
    isSharedAccount: false,
  },
  {
    key: 'chatgpt-ent',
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
  },
  {
    key: 'chatgpt-biz-premium',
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
  },
  {
    key: 'chatgpt-biz-standard',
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
 * 같은 구독(조직) 안에서 등급만 다른 형제 구독들을 찾는다.
 * 한 사람이 형제 구독을 동시에 갖고 있으면 중복 집계이므로 검증에서 쓴다.
 * @param {string} key 기준 구독 키
 * @returns {Object[]} 같은 사용량 탭을 공유하는 다른 구독 정의 배열
 */
function config_findSiblings(key) {
  var base = config_findSubscription(key);
  if (!base) return [];

  var siblings = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].key !== key && SUBSCRIPTIONS[i].usageSheet === base.usageSheet) {
      siblings.push(SUBSCRIPTIONS[i]);
    }
  }
  return siblings;
}
