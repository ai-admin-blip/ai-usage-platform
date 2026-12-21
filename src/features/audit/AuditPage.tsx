import { useCallback, useMemo, useState } from 'react';
import { fetchRecentAudit } from '../../api/audit';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, NOT_AVAILABLE } from '../../lib/format';
import {
  countAuditFailures,
  EMPTY_AUDIT_FILTER,
  filterAudit,
  listAuditActions,
  type AuditFilter,
} from '../../lib/audit-filter';
import type { AuditEntry } from '../../types/audit';
import './audit.css';

/**
 * 가져올 건수 선택지.
 *
 * 서버가 탭 전체를 훑으므로 많이 가져올수록 느리다. 기본을 100으로 둔 이유: 50은 집계
 * 트리거 한 번만 돌아도 밀려 나가고, 1,000은 체감될 만큼 느리다.
 */
const LIMIT_OPTIONS = [100, 300, 1000] as const;

/**
 * 감사 로그 화면.
 *
 * **실패를 맨 위에서 세어 보여주는** 것이 이 화면의 핵심이다. 트리거는 아무도 보고 있지
 * 않아 실패가 여기에만 남는다 (CLAUDE.md §9.7) — 목록을 훑어야 알 수 있으면 아무도 안 본다.
 *
 * 이 화면은 **읽기 전용**이다. 감사 로그를 화면에서 고칠 수 있으면 기록의 뜻이 없다.
 * @returns 감사 로그 화면
 */
export function AuditPage() {
  const [limit, setLimit] = useState<number>(LIMIT_OPTIONS[0]);
  const load = useCallback(() => fetchRecentAudit(limit), [limit]);
  const audit = useAsyncData(load, `audit:${limit}`);

  const [filter, setFilter] = useState<AuditFilter>(EMPTY_AUDIT_FILTER);

  const entries = useMemo(() => audit.data?.entries ?? [], [audit.data]);
  const actions = useMemo(() => listAuditActions(entries), [entries]);
  const failures = useMemo(() => countAuditFailures(entries), [entries]);
  const visible = useMemo(() => filterAudit(entries, filter), [entries, filter]);

  return (
    <div className="audit">
      <header className="audit__header">
        <div>
          <h1 className="audit__title">감사 로그</h1>
          <p className="audit__subtitle">
            누가 언제 무엇을 바꿨는지 · 트리거 실패도 여기에만 남습니다
          </p>
        </div>
        <label className="audit__limit" htmlFor="audit-limit">
          <span>가져올 건수</span>
          <select
            id="audit-limit"
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            {LIMIT_OPTIONS.map((option) => (
              <option key={option} value={option}>
                최근 {formatCount(option, '건')}
              </option>
            ))}
          </select>
        </label>
      </header>

      {/*
        실패는 **맨 위에서** 알린다. 트리거 실패(키 만료·권한 변경)는 조용히 일어나고
        이 기록이 유일한 단서다. 누르면 실패만 걸러 보여준다.
      */}
      {failures > 0 && (
        <button
          type="button"
          className="audit__alert"
          onClick={() => setFilter({ ...filter, result: 'failure' })}
        >
          ⚠️ 실패 {formatCount(failures, '건')} — 눌러서 실패만 보기
        </button>
      )}

      <Panel
        title={`최근 기록 ${formatCount(visible.length, '건')}`}
        description={
          visible.length === entries.length
            ? '새것부터'
            : `전체 ${formatCount(entries.length, '건')} 중 필터 결과`
        }
      >
        <div className="audit__filters">
          <label className="audit__field" htmlFor="audit-action">
            <span>액션</span>
            {/* 액션 목록은 **데이터에서 뽑는다.** 코드에 박으면 새 액션이 필터에서 안 보인다. */}
            <select
              id="audit-action"
              value={filter.action}
              onChange={(event) => setFilter({ ...filter, action: event.target.value })}
            >
              <option value="">전체</option>
              {actions.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>
          </label>

          <label className="audit__field" htmlFor="audit-result">
            <span>결과</span>
            <select
              id="audit-result"
              value={filter.result}
              onChange={(event) =>
                setFilter({ ...filter, result: event.target.value as AuditFilter['result'] })
              }
            >
              <option value="all">전체</option>
              <option value="failure">실패만</option>
              <option value="success">성공만</option>
            </select>
          </label>

          <label className="audit__field audit__field--search" htmlFor="audit-query">
            <span>행위자 · 대상 검색</span>
            <input
              id="audit-query"
              type="search"
              placeholder="이메일 일부"
              value={filter.query}
              onChange={(event) => setFilter({ ...filter, query: event.target.value })}
            />
          </label>

          <button type="button" onClick={audit.reload} disabled={audit.isLoading}>
            다시 조회
          </button>
        </div>

        <DataState
          isLoading={audit.isLoading}
          error={audit.error}
          isEmpty={visible.length === 0}
          emptyMessage={
            entries.length === 0 ? '기록이 아직 없습니다.' : '조건에 맞는 기록이 없습니다.'
          }
          onRetry={audit.reload}
        >
          <AuditTable entries={visible} />
        </DataState>
      </Panel>
    </div>
  );
}

/** `AuditTable`의 입력. */
type AuditTableProps = {
  /** 보여줄 기록 */
  readonly entries: readonly AuditEntry[];
};

/**
 * 감사 로그 표.
 *
 * `변경전 → 변경후`를 한 칸에 붙이는 이유: 둘을 다른 열에 두면 가로로 멀어져 **무엇이
 * 무엇으로 바뀌었는지** 눈으로 잇기 어렵다. 한도 동기화처럼 숫자만 바뀌는 기록이 많다.
 * @param props 컴포넌트 입력
 * @param props.entries 보여줄 기록
 * @returns 감사 로그 표
 */
function AuditTable({ entries }: AuditTableProps) {
  return (
    <table role="table" className="data-table audit-table">
      <caption className="visually-hidden">감사 로그 목록</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            시각
          </th>
          <th role="columnheader" scope="col">
            액션
          </th>
          <th role="columnheader" scope="col">
            행위자
          </th>
          <th role="columnheader" scope="col">
            대상
          </th>
          <th role="columnheader" scope="col">
            변경
          </th>
          <th role="columnheader" scope="col">
            결과
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {entries.map((entry, position) => (
          // 같은 밀리초에 여러 줄이 쌓이므로(배치 기록) 시각만으로는 키가 겹친다.
          <tr role="row" key={`${entry.requestId}:${entry.targetEmail}:${String(position)}`}>
            <td role="cell" data-label="시각" className="audit-table__at">
              {formatStamp(entry.at)}
            </td>
            <td role="cell" data-label="액션">
              {entry.action}
            </td>
            <td role="cell" data-label="행위자" className="audit-table__email">
              {entry.actor}
            </td>
            <td role="cell" data-label="대상" className="audit-table__email">
              {entry.targetEmail === '' ? NOT_AVAILABLE : entry.targetEmail}
            </td>
            <td role="cell" data-label="변경" className="audit-table__change">
              {entry.before === '' && entry.after === ''
                ? NOT_AVAILABLE
                : `${entry.before === '' ? '(없음)' : entry.before} → ${entry.after}`}
            </td>
            <td role="cell" data-label="결과">
              <span className={entry.result === '실패' ? 'audit-table__failure' : undefined}>
                {entry.result === '' ? NOT_AVAILABLE : entry.result}
              </span>
              {/* 실패 사유를 접지 않는 이유: 펼쳐야 보이면 아무도 안 펼친다. */}
              {entry.errorMessage !== '' && (
                <span className="audit-table__reason">{entry.errorMessage}</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * ISO 시각을 날짜+시:분으로 보여준다.
 *
 * 초까지 보여주지 않는 이유: 한 작업이 여러 줄을 남길 때 초가 다 달라 **같은 작업으로
 * 안 보인다.** 같은 작업을 묶는 것은 `requestId`가 한다.
 * @param iso ISO 문자열 또는 null
 * @returns `12. 4. 15:38` 또는 `—`
 */
function formatStamp(iso: string | null): string {
  if (iso === null || iso === '') return NOT_AVAILABLE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return NOT_AVAILABLE;
  return date.toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
