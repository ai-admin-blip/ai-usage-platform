import { z } from 'zod';

/**
 * 명부 정리 타입.
 *
 * 퇴사자 명부에 있으면서 **재직자 명부에도 남아 있는** 사람을 찾아 지운다 (Q-35).
 * 집계는 재직자 명부만 읽으므로, 행이 남아 있으면 선결제 좌석 요금이 매달 계속 계상된다.
 */

/** 양쪽 명부에 모두 있는 사람 한 명. */
export const resignedInActiveRowSchema = z.object({
  email: z.string(),
  /** 퇴사자 명부의 성명 */
  name: z.string(),
  /** 재직자 명부의 성명. 비어 있을 수 있다 */
  activeName: z.string(),
  /**
   * 두 명부의 성명이 같은지.
   *
   * **다르다고 대상에서 빼지 않는다.** 맞추는 키는 이메일이다 (Q-35 — 성명은
   * 동명이인이 있고 부서·직책은 바뀐다). 이름까지 같아야 지우게 하면 개명·오타
   * 하나로 안 지워지고 좌석 요금이 매달 쌓인다. 대신 화면이 확인하라고 띄운다.
   */
  nameMatches: z.boolean(),
  /** 재직자 명부에서 지울 행 번호. 한 사람이 여러 행일 수 있다 */
  activeRowNumbers: z.array(z.number()),
  /**
   * 값을 옮겨 넣을 퇴사자 명부 행 번호.
   *
   * 비어 있으면 **옮길 곳이 없어 지우지도 않는다** — 지우면 한도·라이선스 값이
   * 어디에도 남지 않는다.
   */
  leftRowNumbers: z.array(z.number()),
  /** 퇴사자 명부의 퇴사일 (원문 그대로). 비어 있을 수 있다 */
  leftDate: z.string(),
  /** 아직 남아 있는 좌석. 이것이 그대로 과다 계상 금액이다 */
  seatKeys: z.array(z.string()),
});

/** 양쪽 명부에 모두 있는 사람. */
export type ResignedInActiveRow = z.infer<typeof resignedInActiveRowSchema>;

/** 명부 정리 대상 조회 결과. */
export const resignedInActiveSchema = z.object({
  rows: z.array(resignedInActiveRowSchema),
  /** 재직자 명부 인원 */
  activeCount: z.number(),
  /** 퇴사자 명부 인원 */
  resignedCount: z.number(),
  /** 성명이 다른 건수. 화면이 맨 위에서 센다 */
  nameMismatchCount: z.number(),
  /**
   * 퇴사일이 **미래라서** 이번에 제외된 사람 수.
   *
   * 세어서 알리는 이유: 숫자가 안 맞는데 이유가 화면에 없으면 기능이 고장난 줄 안다.
   * 날짜를 읽지 못한 사람은 제외하지 않는다 — 빈 칸이 사람을 조용히 숨기면 안 된다.
   */
  futureCount: z.number(),
  /**
   * 퇴사일이 아직 오지 않아 **지우지 않는** 사람 (Q-104).
   *
   * 수만 세고 버리면 양쪽 명부에 다 있는 사람이 화면 어디에도 없고, 전원이
   * 그 상태일 때 화면이 「지울 것이 없습니다」라고 **없는 사실을 말한다.**
   * 지우지 않는 것과 보여주지 않는 것은 다른 일이다.
   *
   * **선택 칸이다** — 구버전 백엔드는 보내지 않는다 (Q-71·Q-80과 같은 이유).
   */
  futureRows: z.array(resignedInActiveRowSchema).optional(),
  /**
   * 퇴사자 명부에는 있는데 **재직자 명부에서 못 찾은** 수 (Q-104).
   *
   * 대부분은 정상이다(이미 정리된 퇴사자). 그래도 세는 이유: 맞추는 키가
   * 사내이메일 하나뿐이라, 두 명부의 철자가 다르면 **양쪽에 다 있는 사람도**
   * 여기로 빠진다. 전원이 이것이면 화면이 이메일을 의심하라고 말한다.
   *
   * **선택 칸이다.**
   */
  notInActiveCount: z.number().optional(),
  /**
   * 서버가 **고른 사람만** 지울 수 있는지 (Q-87).
   *
   * **선택 칸이다.** GAS는 "붙여넣기 ≠ 배포"라(§9.2) 구버전이 살아 있을 수 있는데,
   * 구버전은 `emails`를 모르고 **전원을 지운다** — 되돌릴 수 없는 작업에서 가장
   * 나쁜 실패다. 그래서 화면은 이 칸이 `true`일 때만 체크박스를 그리고, 없으면
   * 전부 지우는 예전 버튼으로 돌아간다. 필수로 두면 스키마가 통째로 실패해
   * **화면이 아예 안 뜬다** (Q-71).
   */
  supportsSelection: z.boolean().optional(),
  /**
   * 서버가 **퇴사일이 아직 안 온 사람도** 골라 지울 수 있는지 (Q-110).
   *
   * `supportsSelection`과 **따로 두는 이유**: 선택 기능은 2026-12-17부터 있었지만
   * 퇴사 예정자는 서버의 삭제 후보에 아예 없어 이메일을 보내도 **조용히 버려졌다.**
   * 한 칸으로 묶으면 그 사이 버전에서 체크는 되는데 아무 일도 일어나지 않는다 —
   * 되돌릴 수 없는 작업 옆에서 「눌렀는데 안 됐다」가 가장 혼란스럽다.
   *
   * **선택 칸이다.** 없으면 그 표는 예전처럼 읽기 전용으로 그린다 (Q-71).
   */
  supportsFutureSelection: z.boolean().optional(),
});

/** 명부 정리 대상. */
export type ResignedInActive = z.infer<typeof resignedInActiveSchema>;

/** 퇴사자 명부에 통하는 칸이 없어 옮기지 못한 값 하나. */
export const unmatchedCellSchema = z.object({
  rowNumber: z.number(),
  group: z.string(),
  header: z.string(),
});

/** 옮기지 못해 **지우지도 않은** 사람. */
export const moveFailureSchema = z.object({
  email: z.string(),
  name: z.string(),
  reason: z.string(),
});

/** 명부 정리 실행 결과. */
export const rosterCleanupReportSchema = z.object({
  deletedRows: z.number(),
  people: z.array(resignedInActiveRowSchema),
  /** `confirm` 없이 불려 **아무것도 지우지 않은** 경우 true */
  skipped: z.boolean(),
  /** 퇴사자 명부로 옮긴 칸 수 */
  movedCells: z.number().optional(),
  /** 값을 받은 퇴사자 명부 행 수 */
  movedRows: z.number().optional(),
  /**
   * 옮기지 못해 **지우지도 않은** 사람. 재직자 명부에 그대로 남아 있다.
   *
   * 지우기 전에 옮기고, 옮기지 못하면 지우지 않는다 — 옮기지 못한 값을 지우는 것은
   * "일부만 성공"이 아니라 그냥 데이터 유실이다.
   */
  moveFailures: z.array(moveFailureSchema).optional(),
  /**
   * 퇴사자 명부에 통하는 칸이 없어 **넣지 못한** 값.
   *
   * 조용히 버리지 않는다 — 버리면 한도 값이 어디로 갔는지 모른 채 사라진다.
   */
  unmatchedCells: z.array(unmatchedCellSchema).optional(),
  /** 실제로 대상이 된 인원. 화면이 고른 수와 맞춰 본다 */
  selectedCount: z.number().optional(),
  /**
   * 지운 사람 중 **퇴사일이 아직 오지 않았던** 인원 (Q-110).
   *
   * 결과에 한 줄 적기 위해 센다. 그 사람의 좌석은 **이번 달 비용에서도 빠지는데**
   * (과거 달 좌석도 지금 명부에서 세기 때문이다 — Q-98), 말하지 않으면 금액이
   * 줄어든 이유를 알 수 없다.
   */
  futureDeletedCount: z.number().optional(),
});

/** 명부 정리 결과. */
export type RosterCleanupReport = z.infer<typeof rosterCleanupReportSchema>;
