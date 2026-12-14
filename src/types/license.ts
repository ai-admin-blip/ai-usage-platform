import { z } from 'zod';

/**
 * 라이선스 관리 응답 스키마.
 *
 * 부여·해지 대상을 **한 응답에서** 받는 이유: 따로 조회하면 두 호출 사이에 멤버가 바뀌어
 * 같은 사람이 양쪽 목록에 동시에 뜰 수 있다. 서버가 한 스냅샷에서 갈라 준다.
 */

/** 라이선스 대상 한 명. */
export const licenseCandidateSchema = z.object({
  email: z.string(),
  name: z.string(),
  division: z.string(),
  department: z.string(),
  /** 퇴사일 (해지 대상에만 있다). 원문 문자열이라 형식이 섞일 수 있다 */
  leftAt: z.string().optional(),
  /** 조직에서의 역할 (해지 대상에만 있다). `owner` 등은 API로 해지할 수 없다 */
  role: z.string().optional(),
  /** 입사월 `YYYY-MM` (부여 대상에만 있다). 빈 문자열이면 명부에 입사일이 없다 */
  joinedAt: z.string().optional(),
  /**
   * 이 사람이 이미 가진 **다른 구독** 라벨 (부여 대상에만 있다).
   *
   * 비어 있으면 아직 아무 구독도 없는 사람 = 새 입사자다. Claude Team 등이 적혀 있으면
   * 일부러 Ent를 떼고 옮긴 사람일 수 있어 부여하기 전에 확인해야 한다 (Q-29).
   */
  otherSeats: z.array(z.string()).optional(),
  /** 명부의 Claude Enterprise 칸이 채워져 있는지 (부여 대상에만 있다) */
  hasRosterSeat: z.boolean().optional(),
});

/** 라이선스 대상. */
export type LicenseCandidate = z.infer<typeof licenseCandidateSchema>;

/** 대기 중인 초대. 이미 좌석을 먹고 있다 (Q-38). */
export const pendingInviteSchema = z.object({
  inviteId: z.string(),
  email: z.string(),
  role: z.string(),
  status: z.string(),
  invitedAt: z.string(),
});

/** 대기 중인 초대. */
export type PendingInvite = z.infer<typeof pendingInviteSchema>;

/** 부여·해지 대상 목록. */
export const licenseCandidatesSchema = z.object({
  /** 퇴사자인데 아직 멤버인 사람 */
  toRevoke: z.array(licenseCandidateSchema),
  /** 명부에는 좌석이 있는데 멤버도 초대도 아닌 사람 */
  toGrant: z.array(licenseCandidateSchema),
  /** 수락을 기다리는 초대 */
  pendingInvites: z.array(pendingInviteSchema),
  /** 현재 조직 멤버 수 */
  memberCount: z.number(),
  /**
   * 계약 좌석수. `API연동`에서 못 찾으면 `null`이다 — 0으로 접으면 "자리가 없다"가 된다.
   *
   * 선택 칸인 이유: GAS는 붙여넣기와 배포가 다르므로(§9.2) 구버전 백엔드가 살아 있을 수
   * 있다. 필수로 두면 스키마가 통째로 실패해 **화면이 아예 안 뜬다** (Q-71).
   */
  seatTotal: z.number().nullable().optional(),
  /** 초대할 수 있는 남은 좌석 = 계약 − 멤버 − 대기 초대 (Q-38·Q-39) */
  seatRemaining: z.number().nullable().optional(),
  /** 그룹사 도메인이 아니라 부여 대상에서 뺀 재직자 수 */
  outsideDomain: z.number().optional(),
});

/** 부여·해지 대상 목록. */
export type LicenseCandidates = z.infer<typeof licenseCandidatesSchema>;

/** 일괄 처리 결과. */
export const licenseApplyResultSchema = z.object({
  /** 성공한 인원 */
  done: z.number(),
  /** 실패한 인원과 사유. 한 명이 실패해도 나머지는 처리된다 */
  failed: z.array(z.object({ email: z.string(), reason: z.string() })),
  /** `confirm` 없이 호출돼 아무것도 하지 않았는지 */
  skipped: z.boolean(),
});

/** 일괄 처리 결과. */
export type LicenseApplyResult = z.infer<typeof licenseApplyResultSchema>;
