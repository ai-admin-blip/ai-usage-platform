import { z } from 'zod';

/**
 * 본부 사전(`_조직_본부매핑`) 스키마.
 *
 * 이 사전이 **본부별 금액의 기준**이다. 명부의 `본부`·`부서` 값을 공식 본부로 옮기는
 * 유일한 통로라, 여기 없는 값은 `미지정`으로 떨어지고 그 사람의 사용액도 같이 떨어진다.
 */

/** 매핑 종류. `alias`는 본부의 다른 표기, `department`는 그 본부에 속한 부서. */
export const MAPPING_KINDS = ['alias', 'department'] as const;

/** 매핑 종류. */
export type MappingKind = (typeof MAPPING_KINDS)[number];

/** 사전 한 줄 — 공식 본부 하나. */
export const dictionaryRowSchema = z.object({
  /** 시트 행 번호 (1-based) */
  rowIndex: z.number(),
  division: z.string(),
  /** 같은 본부를 가리키는 다른 표기 */
  aliases: z.array(z.string()),
  /** 이 본부에 속한 부서 */
  departments: z.array(z.string()),
});

/** 사전 한 줄. */
export type DictionaryRow = z.infer<typeof dictionaryRowSchema>;

/** 사전 목록. */
export const dictionaryListSchema = z.object({
  rows: z.array(dictionaryRowSchema),
});

/** 사전에 없어 `미지정`으로 떨어진 값. */
export const unmappedValueSchema = z.object({
  value: z.string(),
  /** 명부의 `본부` 칸에서 왔는지 `부서` 칸에서 왔는지 */
  kind: z.enum(['division', 'department']),
  /** 이 값 때문에 미지정이 된 인원 */
  headcount: z.number(),
});

/** 미매핑 값. */
export type UnmappedValue = z.infer<typeof unmappedValueSchema>;

/** 같은 값이 두 본부에 등록된 충돌. */
export const mappingConflictSchema = z.object({
  value: z.string(),
  kind: z.string(),
  divisions: z.array(z.string()),
});

/** 매핑 충돌. */
export type MappingConflict = z.infer<typeof mappingConflictSchema>;

/** 사전 점검 결과. */
export const orgCoverageSchema = z.object({
  /** 재직자 전체 */
  total: z.number(),
  /** 사전으로 본부가 정해진 인원 */
  resolved: z.number(),
  /** 미지정 인원 */
  unassigned: z.number(),
  /**
   * 본부·부서가 **둘 다 비어 있는** 인원.
   *
   * 미매핑과 나눠 세는 이유: 이쪽은 사전에 추가할 값 자체가 없어 **명부를 고쳐야**
   * 한다. 섞어 세면 "미매핑 값 합계"와 "미지정 인원"이 안 맞아 혼란을 준다.
   */
  noOrgInfo: z.number(),
  byDivision: z.record(z.string(), z.number()),
  unmapped: z.array(unmappedValueSchema),
  conflicts: z.array(mappingConflictSchema),
  /**
   * 사전에는 있는데 `시트_내보내기`에 없는 본부.
   *
   * 거기 없는 본부의 인원은 내보내기에서 **조용히 누락된다** (§9.4).
   */
  missingInExportMap: z.array(z.string()),
});

/** 사전 점검 결과. */
export type OrgCoverage = z.infer<typeof orgCoverageSchema>;
