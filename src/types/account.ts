import { z } from 'zod';
import { ROLES } from './auth';

/**
 * 계정 관리 응답 스키마.
 *
 * **솔트·비밀번호 해시는 서버가 보내지 않는다.** 스키마에도 두지 않아, 나중에 누가
 * 응답에 실어도 프론트가 받지 않는다 (CLAUDE.md §5.3 — 서버가 막는 게 먼저지만
 * 이중으로 둔다).
 *
 * 날짜가 문자열인 이유: GAS가 `Date`를 JSON으로 직렬화하면 ISO 문자열이 된다.
 * `z.date()`로 받으면 파싱이 실패한다.
 */

/** 계정 한 줄. */
export const accountSummarySchema = z.object({
  email: z.string(),
  role: z.enum(ROLES),
  /** 최초 로그인 시 변경 강제 상태인지 (D-1) */
  mustChangePassword: z.boolean(),
  /** 연속 로그인 실패 횟수 */
  failCount: z.number(),
  /** 잠금 해제 시각 (ISO). 잠겨 있지 않으면 null */
  lockedUntil: z.string().nullable(),
  /** 최근 로그인 시각 (ISO). 한 번도 없으면 null */
  lastLoginAt: z.string().nullable(),
  /** 비밀번호 변경 시각 (ISO) */
  passwordChangedAt: z.string().nullable(),
});

/** 계정 한 줄. */
export type AccountSummary = z.infer<typeof accountSummarySchema>;

/** 계정 목록. */
export const accountListSchema = z.object({
  accounts: z.array(accountSummarySchema),
  /**
   * 관리자 수.
   *
   * 화면이 **마지막 관리자의 강등 버튼을 미리 막는** 데 쓴다. 서버도 막지만(§5.3),
   * 눌러 놓고 오류를 보는 것보다 처음부터 못 누르게 하는 편이 낫다.
   */
  adminCount: z.number(),
});

/** 계정 목록. */
export type AccountList = z.infer<typeof accountListSchema>;

/**
 * 임시 비밀번호가 담긴 응답.
 *
 * ⚠️ **이 값은 여기서 한 번만 돌아온다.** 서버는 해시만 저장하므로 다시 조회할 수 없다.
 * 화면이 닫히면 영영 사라지고 초기화를 다시 해야 한다 — UI가 그 사실을 알려야 한다.
 */
export const tempPasswordSchema = z.object({
  email: z.string(),
  tempPassword: z.string(),
  role: z.enum(ROLES).optional(),
  /** 명부에 있는 사람인지. 없으면 오타일 수 있어 화면이 경고한다 */
  isInMemberSheet: z.boolean().optional(),
});

/** 임시 비밀번호 응답. */
export type TempPasswordResult = z.infer<typeof tempPasswordSchema>;

/** 역할 변경 결과. */
export const roleChangeSchema = z.object({
  email: z.string(),
  role: z.enum(ROLES),
  previousRole: z.enum(ROLES),
});

/** 역할 변경 결과. */
export type RoleChangeResult = z.infer<typeof roleChangeSchema>;

/** 잠금 해제 결과. */
export const unlockSchema = z.object({
  email: z.string(),
  unlocked: z.boolean(),
});

/** 잠금 해제 결과. */
export type UnlockResult = z.infer<typeof unlockSchema>;
