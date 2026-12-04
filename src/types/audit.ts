import { z } from 'zod';

/**
 * 감사 로그 스키마.
 *
 * 날짜가 문자열인 이유: GAS가 `Date`를 JSON으로 직렬화하면 ISO 문자열이 된다.
 *
 * ⚠️ 이 응답에는 **개인 이메일이 담긴다.** 관리자 전용 라우트이며(기본값이 관리자 전용),
 * 화면에서 숨기는 것에 기대지 않는다 (CLAUDE.md §5.3).
 */

/** 감사 로그 한 줄. */
export const auditEntrySchema = z.object({
  /** 발생 시각 (ISO). 파싱 실패 시 null */
  at: z.string().nullable(),
  /** 요청 ID. 한 요청에서 생긴 여러 줄을 묶어 본다 */
  requestId: z.string(),
  actor: z.string(),
  action: z.string(),
  subscriptionKey: z.string(),
  targetEmail: z.string(),
  before: z.string(),
  after: z.string(),
  /** `성공` 또는 `실패` */
  result: z.string(),
  errorMessage: z.string(),
});

/** 감사 로그 한 줄. */
export type AuditEntry = z.infer<typeof auditEntrySchema>;

/** 감사 로그 응답. */
export const auditResponseSchema = z.object({
  entries: z.array(auditEntrySchema),
});

/** 감사 로그 응답. */
export type AuditResponse = z.infer<typeof auditResponseSchema>;
