/**
 * 도메인 공통 타입.
 *
 * 금액 단위를 이름에 박는 규칙(CLAUDE.md 4.4)을 타입에도 적용한다.
 * 센트/달러/원화 혼동이 기존 GAS 구현의 주요 버그 원인이었다.
 */

/** 사번 등 임직원 식별자. 문자열 혼동을 막기 위한 브랜드 타입. */
export type EmployeeId = string & { readonly __brand: 'EmployeeId' };

/** 구독 레지스트리 키 (`docs/04-sheet-spec.md` §0). */
export type SubscriptionKey = string & { readonly __brand: 'SubscriptionKey' };

/** 제공사. */
export const PROVIDERS = ['anthropic', 'openai'] as const;
/** 제공사 유니온. */
export type Provider = (typeof PROVIDERS)[number];

/** 구독 내 좌석 등급. `none`은 등급 구분이 없는 Enterprise 플랜. */
export const PLAN_TIERS = ['none', 'premium', 'standard'] as const;
/** 좌석 등급 유니온. */
export type PlanTier = (typeof PLAN_TIERS)[number];

/** 라이선스 상태. 시트의 `TRUE`/`-`/`해지됨` 등을 정규화한 값. */
export const LICENSE_STATES = ['granted', 'revoked', 'none'] as const;
/** 라이선스 상태 유니온. */
export type LicenseState = (typeof LICENSE_STATES)[number];

/**
 * 한도 값.
 *
 * 시트의 공백 / `0` / `무제한` / 숫자를 구분해 담는다 (Q-4 규칙).
 * `unassigned`와 `zero`를 하나로 합치면 "좌석이 없는 사람"과 "좌석은 있으나 한도 0"을
 * 구분할 수 없어, 초과 경고를 띄워야 할 대상을 놓친다.
 */
export type SpendLimit =
  | { kind: 'unassigned' }
  | { kind: 'zero' }
  | { kind: 'unlimited' }
  | { kind: 'amount'; limitUsd: number };

/** 임직원의 조직 소속. 본부 매칭(`docs/05-org-mapping.md`)의 입력이기도 하다. */
export interface OrgPath {
  /** 소속법인 (예: 더에스엠씨) */
  company: string;
  /** 사업부 */
  businessUnit: string;
  /** 본부 — 명부에 비어 있는 경우가 많다 */
  division: string;
  /** 부서 */
  department: string;
}

/** 한 임직원이 한 구독에서 갖는 좌석 정보. */
export interface SeatAssignment {
  /** 구독 레지스트리 키 */
  subscriptionKey: SubscriptionKey;
  /** 사용량 조회에 쓰이는 계정 이메일 (Claude는 사내이메일과 동일) */
  accountEmail: string;
  /** 한도 */
  limit: SpendLimit;
  /** 라이선스 상태 */
  licenseState: LicenseState;
}

/** 명부 한 행을 정규화한 결과. */
export interface EmployeeRecord {
  /** 사내이메일 (정규화됨) — 사실상의 기본 키 */
  email: string;
  /** 성명 */
  name: string;
  /** 직책 */
  position: string;
  /** 직무 */
  jobRole: string;
  /** 조직 소속 */
  org: OrgPath;
  /** 고용형태 (정규직/임원/인턴 등) */
  employmentType: string;
  /** 재직 여부 — 사용자 명부면 true, 퇴사자 명부면 false */
  isActive: boolean;
  /** 구독별 좌석 (배정된 것만) */
  seats: SeatAssignment[];
}
