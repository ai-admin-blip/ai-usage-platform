import { z } from 'zod';

/**
 * Claude Enterprise 한도 동기화 스키마.
 *
 * **한도는 API가 정답이고 명부는 사본이다** (Q-37). 명부에 사람이 적어 둔 값이
 * 콘솔의 실제 적용값과 다를 수 있고, 다르면 **한도 대비율이 통째로 틀린다** —
 * $200 쓰는 사람이 $50 한도로 4배 초과처럼 보인다.
 *
 * 그래서 이 화면은 "고치는" 화면이 아니라 **맞추는** 화면이다.
 * 한도 자체를 올리고 내리는 일은 Claude 콘솔에서 한다 (D-4 · Q-33 — Admin 키로
 * 쓰기가 막혀 있을 수 있어 그 경로를 추측해 만들지 않았다).
 */

/** 바뀔 칸 하나. */
export const limitChangeSchema = z.object({
  email: z.string(),
  /** 명부에 지금 적힌 값. `null`은 **공백**이다 */
  before: z.union([z.number(), z.string()]).nullable(),
  /** API가 말하는 실제 적용값 */
  after: z.union([z.number(), z.string()]),
  /** 어디서 온 한도인지 — `user`·`seat_tier`·`rbac_group` */
  source: z.string(),
});

/** 바뀔 칸 하나. */
export type LimitChange = z.infer<typeof limitChangeSchema>;

/** 한도 동기화 결과. */
export const limitSyncReportSchema = z.object({
  subscriptionKey: z.string(),
  /** API가 돌려준 한도 건수 */
  apiRowCount: z.number(),
  /** 명부와 이미 같아 건드리지 않은 칸 */
  unchanged: z.number(),
  changes: z.array(limitChangeSchema),
  /** 라이선스 칸까지 함께 채운 수 (Q-42) */
  licenseWritten: z.number(),
  /**
   * API에는 있는데 **명부에 없는** 사람.
   *
   * 행을 만들지 않는다 (Q-37) — 코드가 행을 늘리면 오타난 이메일이 조용히 새 사람으로
   * 생긴다. 여기 드러내서 사람이 명부를 고치게 한다.
   */
  notInRoster: z.array(z.string()),
  /** API 기록에만 남은 탈퇴 멤버 */
  deletedMembers: z.number(),
  /** 미리보기였는지 */
  dryRun: z.boolean(),
  /** 실제로 쓴 칸 수 */
  written: z.number(),
});

/** 한도 동기화 결과. */
export type LimitSyncReport = z.infer<typeof limitSyncReportSchema>;
