import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { TabBar, type TabItem } from '../../components/TabBar';
import { fetchDrilldown } from '../../api/usage';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatMonthLabel } from '../../lib/format';
import { useCurrency } from '../currency/use-currency';
import {
  EMPTY_PERSON_FILTER,
  filterPeople,
  listDepartments,
  listDivisions,
  summarizePeople,
  type PersonFilter,
} from '../../lib/person-filter';
import { MonthPicker } from '../dashboard/MonthPicker';
import { resolveLatestMonth } from '../../lib/usage-metrics';
import { UsageFilters } from './UsageFilters';
import { UsageTable } from './UsageTable';
import './usage-analysis.css';

/**
 * 사용량 분석 — 구독 그룹 탭 + 본부·부서 필터 + 이름/이메일 검색 + 개인별 표.
 *
 * **필터를 서버와 화면에 나눠 건 이유**
 * 구독 그룹과 월은 **서버**에서 거른다 — 480명 × 구독 조합을 전부 내려받으면 응답이 커지고,
 * 등급 미해결 키를 그룹에 묶는 규칙이 프론트에 한 벌 더 생긴다.
 * 본부·부서·검색은 **화면**에서 거른다 — 타이핑할 때마다 서버를 때리면 느리고,
 * 드롭다운 선택지 자체를 현재 데이터에서 뽑아야 고를 수 없는 조합이 안 생긴다.
 * @returns 사용량 분석 화면
 */
export function UsageAnalysisPage() {
  const { formatMoney, setRateMonth } = useCurrency();
  const [latestMonth] = useState(resolveLatestMonth);
  const [month, setMonth] = useState(latestMonth);
  const [groupKey, setGroupKey] = useState('');
  const [filter, setFilter] = useState<PersonFilter>(EMPTY_PERSON_FILTER);

  // 선택된 달의 환율로 환산하도록 통화 레이어에 알린다.
  // 알려주지 않으면 모든 달이 폴백(수기) 환율 하나로 환산된다.
  useEffect(() => {
    setRateMonth(month);
  }, [month, setRateMonth]);

  const load = useCallback(() => fetchDrilldown(month, groupKey), [month, groupKey]);
  const drilldown = useAsyncData(load);

  const people = useMemo(() => drilldown.data?.people ?? [], [drilldown.data]);
  const divisions = useMemo(() => listDivisions(people), [people]);
  const departments = useMemo(
    () => listDepartments(people, filter.division),
    [people, filter.division],
  );
  const visible = useMemo(() => filterPeople(people, filter), [people, filter]);
  const totals = useMemo(() => summarizePeople(visible), [visible]);

  // 탭은 서버 레지스트리로 그린다. 조회가 실패해도 직전 목록이 남아 탭이 사라지지 않는다.
  const tabs: TabItem[] = [
    { id: '', label: '전체' },
    ...(drilldown.data?.groups ?? []).map((group) => ({
      id: group.groupKey,
      label: group.label,
    })),
  ];

  // 구독키 → 표시 이름. 등급을 가리지 못한 행은 그룹 키로 들어오므로 그룹 이름으로 받는다.
  const subscriptionLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const group of drilldown.data?.groups ?? []) {
      labels.set(group.groupKey, group.label);
    }
    return labels;
  }, [drilldown.data]);

  return (
    <div className="usage-analysis">
      <header className="usage-analysis__header">
        <div>
          <h1 className="usage-analysis__title">사용량 분석</h1>
          <p className="usage-analysis__subtitle">
            개인별 사용금액과 제품 비중 · 사용금액 내림차순
          </p>
        </div>
        <MonthPicker value={month} latestMonth={latestMonth} onChange={setMonth} />
      </header>

      <TabBar tabs={tabs} activeId={groupKey} onSelect={setGroupKey} label="구독 선택" />

      <Panel
        title={`${formatMonthLabel(month)} 사용 내역`}
        description={`필터 결과 ${formatCount(totals.headcount, '명')} · 합계 ${formatMoney(
          totals.totalSpendUsd,
        )}`}
      >
        <UsageFilters
          filter={filter}
          divisions={divisions}
          departments={departments}
          onChange={setFilter}
        />

        <DataState
          isLoading={drilldown.isLoading}
          error={drilldown.error}
          isEmpty={visible.length === 0}
          emptyMessage={
            people.length === 0
              ? `${formatMonthLabel(month)} 집계가 없습니다. 사전 집계를 먼저 생성해주세요.`
              : '조건에 맞는 사용자가 없습니다. 필터를 조정해보세요.'
          }
          onRetry={drilldown.reload}
        >
          <UsageTable people={visible} subscriptionLabels={subscriptionLabels} />
        </DataState>
      </Panel>
    </div>
  );
}
