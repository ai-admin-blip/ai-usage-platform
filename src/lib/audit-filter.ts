import type { AuditEntry } from '../types/audit';

/**
 * 감사 로그 필터 — 순수 함수.
 *
 * 화면이 아니라 `lib`에 두는 이유: 조건이 셋(액션·결과·검색어)이라 조합이 많고,
 * **실패만 보기**는 운영에서 가장 자주 쓰는데 조용히 틀리면 "실패가 없다"로 읽힌다.
 * 단위 테스트로 고정한다 (CLAUDE.md §4.7).
 */

/** 결과 필터. */
export const AUDIT_RESULT_FILTERS = ['all', 'success', 'failure'] as const;

/** 결과 필터 값. */
export type AuditResultFilter = (typeof AUDIT_RESULT_FILTERS)[number];

/** 감사 로그 필터 조건. */
export type AuditFilter = {
  /** 액션 이름. 빈 문자열이면 전체 */
  readonly action: string;
  /** 성공·실패 */
  readonly result: AuditResultFilter;
  /** 행위자·대상 이메일 검색어 */
  readonly query: string;
};

/** 비어 있는 필터. */
export const EMPTY_AUDIT_FILTER: AuditFilter = { action: '', result: 'all', query: '' };

/** 시트에 기록되는 결과 문자열 (`AUDIT_RESULT`와 쌍이다). */
const RESULT_TEXT = { success: '성공', failure: '실패' } as const;

/**
 * 조건에 맞는 로그만 남긴다.
 *
 * 검색을 **행위자와 대상 양쪽**에 거는 이유: "누가 했나"와 "누구에게 했나"를 둘 다
 * 찾는다. 권한 사고를 볼 때는 행위자로, 문의가 들어오면 대상으로 찾는다.
 * @param entries 감사 로그
 * @param filter 필터 조건
 * @returns 조건을 만족하는 로그
 * @example
 * filterAudit(entries, { action: '라이선스해제', result: 'failure', query: '' });
 */
export function filterAudit(entries: readonly AuditEntry[], filter: AuditFilter): AuditEntry[] {
  const query = filter.query.trim().toLowerCase();

  return entries.filter((entry) => {
    if (filter.action !== '' && entry.action !== filter.action) return false;

    if (filter.result !== 'all') {
      // 시트 값과 **정확히** 비교한다. `포함`으로 보면 `실패`가 `실패하지 않음` 같은
      // 문구에도 걸린다. 값은 코드가 쓰므로 정확히 일치하는 것이 정상이다.
      if (entry.result !== RESULT_TEXT[filter.result]) return false;
    }

    if (query === '') return true;
    return (
      entry.actor.toLowerCase().includes(query) || entry.targetEmail.toLowerCase().includes(query)
    );
  });
}

/**
 * 로그에 실제로 등장한 액션 목록을 돌려준다.
 *
 * 액션 이름을 코드에 박지 않는 이유: 서버가 액션을 늘릴 때마다 화면을 고쳐야 하고,
 * 빠뜨리면 **그 액션은 필터에서 영영 안 보인다.** 데이터에서 뽑으면 자동으로 따라온다.
 * @param entries 감사 로그
 * @returns 가나다순 액션 이름
 */
export function listAuditActions(entries: readonly AuditEntry[]): string[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.action !== '') seen.add(entry.action);
  }
  return [...seen].sort((a, b) => a.localeCompare(b, 'ko-KR'));
}

/**
 * 실패 건수를 센다.
 *
 * 따로 세는 이유: 트리거는 아무도 보고 있지 않아 **이 기록이 유일한 단서다**
 * (CLAUDE.md §9.7). 목록을 훑어야 알 수 있으면 아무도 안 본다.
 * @param entries 감사 로그
 * @returns 실패 건수
 */
export function countAuditFailures(entries: readonly AuditEntry[]): number {
  return entries.filter((entry) => entry.result === RESULT_TEXT.failure).length;
}
