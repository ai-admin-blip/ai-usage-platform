import { useCallback, useMemo, useState } from 'react';
import {
  applyOrgMapping,
  fetchDictionary,
  fetchOrgCoverage,
  type OrgMappingChange,
} from '../../api/org-mapping';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { clearCache } from '../../hooks/response-cache';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatPercent } from '../../lib/format';
import type { MappingKind } from '../../types/org-mapping';
import { DictionaryList } from './DictionaryList';
import { UnmappedList } from './UnmappedList';
import './org-mapping.css';

/**
 * 조직 매핑 화면.
 *
 * 이 사전이 **본부별 금액의 기준**이다. 명부의 `본부`·`부서` 값을 공식 본부로 옮기는
 * 유일한 통로라, 사전에 없는 값은 `미지정`으로 떨어지고 그 사람의 사용액도 같이 떨어진다.
 * 그래서 화면 맨 위가 "지금 몇 명이 떨어지고 있나"이고, 그 아래가 **바로 고치는 자리**다.
 *
 * 사전을 고치면 **과거 달 금액이 달라진다** — 사전은 집계 결과가 아니라 집계의 입력이다.
 * 고친 뒤 재집계가 필요하다는 것을 화면이 알린다.
 * @returns 조직 매핑 화면
 */
export function OrgMappingPage() {
  const loadCoverage = useCallback(() => fetchOrgCoverage(), []);
  const loadDictionary = useCallback(() => fetchDictionary(), []);
  const coverage = useAsyncData(loadCoverage, 'org:coverage');
  const dictionary = useAsyncData(loadDictionary, 'org:dictionary');

  const [newDivision, setNewDivision] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [hasChanged, setHasChanged] = useState(false);

  const divisions = useMemo(
    () => (dictionary.data ?? []).map((row) => row.division),
    [dictionary.data],
  );

  /**
   * 사전 변경을 보내고 두 조회를 모두 새로 받는다.
   *
   * 둘 다 새로 받는 이유: 사전과 점검 결과는 **같은 데이터의 두 면**이다. 한쪽만
   * 갱신하면 "추가했는데 미매핑 목록에 그대로"인 상태가 보여 실패로 읽힌다.
   * @param change 변경 내용
   * @param describe 성공 메시지
   * @returns 없음
   */
  const apply = useCallback(
    async (change: OrgMappingChange, describe: string): Promise<void> => {
      setIsWorking(true);
      setMessage(null);
      try {
        await applyOrgMapping(change);
        /*
          쓰기 뒤에는 **캐시를 비운다.** 안 비우면 다른 메뉴가 옥 숫자를 보여줘
          "눌렀는데 안 바뀐다"가 된다 — 실제로는 바뀜는데 화면만 낡은 것이라 더 나쁜다.
        */
        clearCache();
        setMessage(describe);
        setHasChanged(true);
        coverage.reload();
        dictionary.reload();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '처리하지 못했습니다.');
      } finally {
        setIsWorking(false);
        setPendingRemoval(null);
      }
    },
    [coverage, dictionary],
  );

  const data = coverage.data;
  const coveredRatio = data !== null && data.total > 0 ? data.resolved / data.total : null;

  return (
    <div className="org-mapping">
      <header className="org-mapping__header">
        <div>
          <h1 className="org-mapping__title">조직 매핑</h1>
          <p className="org-mapping__subtitle">
            명부의 본부·부서를 공식 본부로 옮기는 사전 · 여기 없는 값은 `미지정`이 됩니다
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            coverage.reload();
            dictionary.reload();
          }}
          disabled={coverage.isLoading}
        >
          다시 조회
        </button>
      </header>

      {message !== null && (
        <p className="org-mapping__message" role="status">
          {message}
        </p>
      )}

      {/*
        사전을 고치면 과거 달 본부 배분이 달라진다. 사전은 집계 결과가 아니라 **입력**이다.
        고치고 나서 알려주지 않으면 대시보드가 옛 배분을 그대로 보여준다.
      */}
      {hasChanged && (
        <p className="org-mapping__notice" role="note">
          ⚠️ 사전이 바뀌었습니다. 본부별 금액은 <strong>재집계 후에</strong> 반영됩니다 (편집기
          `debug_rebuildAllRollups()`).
        </p>
      )}

      <Panel title="사전 점검" description="재직자 명부를 사전이 얼마나 덮고 있는지">
        <DataState
          isLoading={coverage.isLoading}
          error={coverage.error}
          isEmpty={data === null}
          onRetry={coverage.reload}
        >
          <dl className="org-stats">
            <div>
              <dt>재직자</dt>
              <dd>{formatCount(data?.total ?? 0, '명')}</dd>
            </div>
            <div>
              <dt>본부 확정</dt>
              <dd>
                {formatCount(data?.resolved ?? 0, '명')}
                <span className="org-stats__sub">{formatPercent(coveredRatio)}</span>
              </dd>
            </div>
            <div className={(data?.unassigned ?? 0) > 0 ? 'org-stats--alert' : undefined}>
              <dt>미지정</dt>
              <dd>{formatCount(data?.unassigned ?? 0, '명')}</dd>
            </div>
            <div>
              <dt>명부가 비어 있음</dt>
              {/* 사전으로 못 고친다. 이쪽은 명부를 채워야 한다 — 그래서 따로 센다. */}
              <dd>{formatCount(data?.noOrgInfo ?? 0, '명')}</dd>
            </div>
          </dl>

          {(data?.noOrgInfo ?? 0) > 0 && (
            <p className="org-mapping__hint">
              `명부가 비어 있음`은 <strong>사전으로 고칠 수 없습니다.</strong> 본부·부서가 모두
              공백이라 추가할 값 자체가 없습니다 — 명부를 채워야 합니다.
            </p>
          )}

          {(data?.conflicts ?? []).length > 0 && (
            <div className="org-mapping__conflicts" role="note">
              {/* 같은 값이 두 본부에 있으면 어느 쪽으로 갈지가 읽는 순서에 달린다. */}
              <strong>⚠️ 충돌 {formatCount(data?.conflicts.length ?? 0, '건')}</strong> — 같은 값이
              두 본부에 등록돼 있습니다. **먼저 나온 쪽**으로 집계됩니다.
              <ul>
                {(data?.conflicts ?? []).map((conflict) => (
                  <li key={`${conflict.kind}:${conflict.value}`}>
                    `{conflict.value}` → <strong>{conflict.keptDivision}</strong> (채택) ·{' '}
                    {conflict.ignoredDivision} (무시)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DataState>
      </Panel>

      <Panel
        title={`미매핑 값 ${formatCount(data?.unmapped.length ?? 0, '개')}`}
        description="인원이 많은 순 · 본부를 골라 바로 사전에 넣습니다"
      >
        <DataState
          isLoading={coverage.isLoading}
          error={coverage.error}
          isEmpty={(data?.unmapped ?? []).length === 0}
          emptyMessage="사전에 없는 값이 없습니다. 명부가 전부 덮여 있습니다."
          onRetry={coverage.reload}
        >
          <UnmappedList
            rows={data?.unmapped ?? []}
            divisions={divisions}
            isWorking={isWorking}
            onAssign={(division, value, kind: MappingKind) =>
              void apply(
                { action: 'addMapping', division, value, kind },
                `\`${value}\`를 ${division}에 넣었습니다.`,
              )
            }
          />
        </DataState>
      </Panel>

      <Panel
        title={`공식 본부 ${formatCount(divisions.length, '개')}`}
        description="`시트_내보내기`에 없는 본부는 내보내기에서 누락됩니다"
      >
        <form
          className="org-mapping__form"
          onSubmit={(event) => {
            event.preventDefault();
            void apply(
              { action: 'addDivision', division: newDivision.trim() },
              `${newDivision.trim()} 본부를 추가했습니다.`,
            );
            setNewDivision('');
          }}
        >
          <label className="org-mapping__field" htmlFor="org-new-division">
            <span>본부 추가</span>
            <input
              id="org-new-division"
              type="text"
              placeholder="예: AI Labs"
              value={newDivision}
              onChange={(event) => setNewDivision(event.target.value)}
            />
          </label>
          <button type="submit" disabled={isWorking || newDivision.trim() === ''}>
            추가
          </button>
        </form>

        <DataState
          isLoading={dictionary.isLoading}
          error={dictionary.error}
          isEmpty={(dictionary.data ?? []).length === 0}
          emptyMessage="사전이 비어 있습니다."
          onRetry={dictionary.reload}
        >
          <DictionaryList
            rows={dictionary.data ?? []}
            headcountByDivision={data?.byDivision ?? {}}
            missingInExportMap={data?.missingInExportMap ?? []}
            isWorking={isWorking}
            onRemoveMapping={(division, value, kind) =>
              void apply(
                { action: 'removeMapping', division, value, kind },
                `${division}에서 \`${value}\`를 뺐습니다.`,
              )
            }
            onRemoveDivision={setPendingRemoval}
          />
        </DataState>
      </Panel>

      {pendingRemoval !== null && (
        <div className="org-mapping__confirm" role="alertdialog" aria-labelledby="org-confirm">
          <div className="org-mapping__confirm-box">
            <h2 id="org-confirm">본부를 삭제합니다</h2>
            <p>
              <strong>{pendingRemoval}</strong>
            </p>
            {/* 별칭·부서가 함께 사라지고, 그 본부 사람들은 전부 미지정으로 떨어진다. */}
            <p>
              별칭과 부서가 <strong>함께 사라집니다.</strong> 그 본부에 속한 인원은 전부 `미지정`이
              되고, 되돌리려면 하나씩 다시 넣어야 합니다.
            </p>
            <div className="org-mapping__confirm-actions">
              <button type="button" onClick={() => setPendingRemoval(null)} disabled={isWorking}>
                취소
              </button>
              <button
                type="button"
                className="org-dict__danger"
                disabled={isWorking}
                onClick={() =>
                  void apply(
                    { action: 'removeDivision', division: pendingRemoval },
                    `${pendingRemoval} 본부를 삭제했습니다.`,
                  )
                }
              >
                {isWorking ? '처리 중…' : '삭제'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
