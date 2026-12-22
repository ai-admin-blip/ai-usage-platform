import { z } from 'zod';

/**
 * 본부 내보내기 타입.
 *
 * `시트_내보내기` 탭에 등록된 **본부별 대상 스프레드시트**에 그 달 사용 현황을 쓴다.
 * 대상은 이 프로젝트의 시트가 아니라 본부장이 보는 다른 시트다.
 */

/** 미리보기의 본부 한 줄. */
export const divisionExportPlanRowSchema = z.object({
  division: z.string(),
  /**
   * `시트_내보내기`에 대상 URL이 적혀 있는지.
   *
   * `false`인 본부를 **목록에서 지우지 않는다** — 사라지면 그 본부가 보고를 못
   * 받는다는 사실까지 함께 사라진다. 행을 남기고 이유를 적는다.
   */
  hasUrl: z.boolean(),
  rowCount: z.number(),
  spendUsd: z.number(),
  /** 그 본부 재직 명부 인원. 도입률의 분모다 */
  headcount: z.number(),
  /** 그 달 요청 기록이 있는 인원 (Q-31) */
  activeCount: z.number(),
  /**
   * 구독 그룹별 금액. `divisionExportPreviewSchema.groups`와 **같은 순서**다.
   *
   * 이름을 키로 쓰지 않는 이유: 이 순서가 곧 시트에 쓰이는 열 순서라, 두 곳이
   * 어긋나면 금액이 다른 구독 칸에 들어간다.
   *
   * `optional`인 이유: 구버전 백엔드는 이 칸을 보내지 않는다 (§9.2). 없으면
   * 화면이 그 열만 비우고 표는 그린다 (Q-71·Q-80).
   */
  spendByGroup: z.array(z.number()).optional(),
});

/** 미리보기의 본부 한 줄. */
export type DivisionExportPlanRow = z.infer<typeof divisionExportPlanRowSchema>;

/** 내보내기 미리보기. 아무것도 쓰지 않은 상태다. */
export const divisionExportPreviewSchema = z.object({
  month: z.string(),
  /** 덮어쓸 탭 이름. 월에서 결정적으로 만든다 (`클로드_12월 사용현황`) */
  tabName: z.string(),
  /** 담기는 구독 이름. 서버 레지스트리가 고른다 */
  subscriptionLabel: z.string(),
  totalSpendUsd: z.number(),
  /** 화면과 같은 규칙으로 빠지는 행 수 (Q-60) */
  excludedResigned: z.number(),
  /** 명부에서 못 찾아 빠지는 행 수 (Q-62) */
  excludedUnmatched: z.number(),
  /**
   * 집계에는 있는데 `시트_내보내기`에 **없는** 본부.
   *
   * 그 본부 인원은 어느 시트로도 나가지 않는다. 말하지 않으면 조용히 누락된다.
   */
  missingTargets: z.array(z.string()),
  /**
   * 구독 그룹 목록. 금액 열의 머리글이자 **순서의 기준**이다.
   *
   * 화면에 5개를 박아두지 않는 이유: 구독이 늘 때 고칠 곳이 갈리고, 빠뜨린 화면은
   * 그 금액을 조용히 안 보여준다 (§9.8 — 탭은 서버 레지스트리로 그린다).
   */
  groups: z.array(z.object({ groupKey: z.string(), label: z.string() })).optional(),
  divisions: z.array(divisionExportPlanRowSchema),
  /** 실행 응답과 구분하는 칸. 미리보기에는 없거나 `false`다 */
  applied: z.boolean().optional(),
  reason: z.string().optional(),
});

/** 내보내기 미리보기. */
export type DivisionExportPreview = z.infer<typeof divisionExportPreviewSchema>;

/** 한 본부의 실행 결과. */
export const divisionExportResultSchema = z.object({
  division: z.string(),
  rowCount: z.number(),
  sheetUrl: z.string(),
  /** 빈 문자열이면 성공. 실패해도 나머지 본부는 계속된다 */
  error: z.string(),
});

/** 한 본부의 실행 결과. */
export type DivisionExportResult = z.infer<typeof divisionExportResultSchema>;

/** 내보내기 실행 결과. */
export const divisionExportReportSchema = z.object({
  applied: z.literal(true),
  month: z.string(),
  tabName: z.string(),
  subscriptionLabel: z.string(),
  results: z.array(divisionExportResultSchema),
  /**
   * 시간이 모자라 **못 쓴** 본부. 그대로 다시 부르면 이어서 쓴다.
   *
   * 빈 배열이 아니면 화면이 그렇게 말한다 — 조용히 넘기면 안 나간 본부가
   * 나간 것으로 읽힌다.
   */
  remaining: z.array(z.string()),
  missingTargets: z.array(z.string()),
  excludedResigned: z.number(),
  excludedUnmatched: z.number(),
  /** 감사 로그 기록이 실패했으면 그 사유. 쓰기 자체는 성공했을 수 있다 */
  auditError: z.string(),
  elapsedMs: z.number(),
});

/** 내보내기 실행 결과. */
export type DivisionExportReport = z.infer<typeof divisionExportReportSchema>;
