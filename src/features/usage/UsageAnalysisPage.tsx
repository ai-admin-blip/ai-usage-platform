import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { TabBar, type TabItem } from '../../components/TabBar';
import { fetchDrilldown } from '../../api/usage';
import { clearCache } from '../../hooks/response-cache';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatCount, formatMonthLabel } from '../../lib/format';
import { useCurrency } from '../currency/use-currency';
import {
  EMPTY_PERSON_FILTER,
  countHiddenMatches,
  countResigned,
  countUnmatched,
  filterPeople,
  isReviewTarget,
  listDepartments,
  listDivisions,
  summarizePeople,
  type HiddenMatches,
  type PersonFilter,
} from '../../lib/person-filter';
import {
  DEFAULT_SORT,
  LIMIT_SORT_KEYS,
  sortPeople,
  toggleSort,
  type SortKey,
  type SortState,
} from '../../lib/person-sort';
import { refreshMonth } from '../../api/usage';
import { MonthPicker } from '../dashboard/MonthPicker';
import { resolveCurrentMonth } from '../../lib/usage-metrics';
import { UsageFilters } from './UsageFilters';
import { UsageTable } from './UsageTable';
import './usage-analysis.css';

/**
 * 빈 표에 **왜 비었는지**를 적는다 (Q-112).
 *
 * 미매칭을 먼저 말하는 이유: 그 행은 토글이 없어 「퇴사자 포함」을 켜도 안 나온다.
 * 둘 다인 행을 퇴사자로 안내하면 **켜도 안 나오는 것을 켜 보라고** 하게 된다.
 * @param hidden 조건에는 맞지만 가려진 행 수
 * @returns 화면에 적을 한 줄
 */
function describeEmpty(hidden: HiddenMatches): string {
  if (hidden.unmatched > 0) {
    return `검색 조건에 맞는 ${formatCount(hidden.unmatched, '행')}이 명부에서 찾히지 않아 가려져 있습니다. 명부에 추가한 뒤 위의 「재집계」를 눌러주세요.`;
  }
  if (hidden.resigned > 0) {
    return `검색 조건에 맞는 ${formatCount(hidden.resigned, '행')}이 퇴사자라 가려져 있습니다. 필터의 「퇴사자 포함」을 켜보세요.`;
  }
  return '조건에 맞는 사용자가 없습니다. 필터를 조정해보세요.';
}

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
  // 목록의 상한도 기본 선택값도 **당월**이다 (Q-99). 전에는 기본값만 전월이었는데,
  // 달의 나머지 29일 동안 매번 당월로 바꿔 줘야 했고 **지난달이 최신인 줄 알고 보는**
  // 사고가 났다. 달 초의 빈 화면은 한 번 고르면 되돌아오지만, 틀린 달을 보고 있다는
  // 것은 화면이 말해주지 않는다.
  // 두 값을 따로 두는 이유: 목록의 기준점은 마운트 때 한 번만 정해야 한다. 선택값에서
  // 다시 계산하면 월을 고를 때마다 목록이 밀려 더 최근 달이 사라진다.
  const [latestMonth] = useState(resolveCurrentMonth);
  const [month, setMonth] = useState(resolveCurrentMonth);
  const [groupKey, setGroupKey] = useState('');
  const [filter, setFilter] = useState<PersonFilter>(EMPTY_PERSON_FILTER);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // 선택된 달의 환율로 환산하도록 통화 레이어에 알린다.
  // 알려주지 않으면 모든 달이 폴백(수기) 환율 하나로 환산된다.
  useEffect(() => {
    setRateMonth(month);
  }, [month, setRateMonth]);

  const load = useCallback(() => fetchDrilldown(month, groupKey), [month, groupKey]);
  const drilldown = useAsyncData(load, `drilldown:${month}:${groupKey}`);

  const people = useMemo(() => drilldown.data?.people ?? [], [drilldown.data]);
  const divisions = useMemo(() => listDivisions(people), [people]);
  const departments = useMemo(
    () => listDepartments(people, filter.division),
    [people, filter.division],
  );
  // 선택한 탭이 맞춤한도를 쓰는 구독인지. `전체`는 Claude Enterprise를 포함하므로 보여준다.
  const hasCustomLimit = useMemo(() => {
    const groups = drilldown.data?.groups ?? [];
    if (groupKey === '') return groups.length === 0 || groups.some((g) => g.hasCustomLimit);
    return groups.find((g) => g.groupKey === groupKey)?.hasCustomLimit ?? true;
  }, [drilldown.data, groupKey]);

  /*
    `설정한도` 열은 **데이터로** 결정한다. 레지스트리 플래그(`hasCustomLimit`)로
    가르면 ChatGPT Enterprise처럼 **선결제이면서 설정한도가 있는** 구독의 값이
    화면에서 통째로 사라진다. 한도가 적혀 있는 행이 하나라도 있으면 그린다.
    `hasCustomLimit`은 여전히 `검토 필요` 필터·한도 정렬을 가르는 데만 쓴다 —
    둘은 같은 질문이 아니다.
  */
  const showLimit = useMemo(
    // `무제한`도 **적혀 있는 한도**다. 금액이 `null`이라고 열을 숨기면
    // 무제한인 사람만 있는 탭에서 그 사실이 통째로 사라진다 (Q-4).
    () => people.some((person) => person.limitUsd !== null || person.isUnlimited === true),
    [people],
  );

  /*
    가린 퇴사자 수를 **보여준다.** 가리기만 하면 여기 합계가 대시보드 총액과
    어긋나는데 그 이유가 화면 어디에도 없다. 숫자가 안 맞는 것보다
    왜 안 맞는지 모르는 쪽이 나쁜다.
  */
  /*
    「조건에 맞는 사용자가 없습니다」가 **사실이 아닐 때**가 있다 (Q-112).
    퇴사자·미매칭은 조용히 빠지므로 이름으로 검색해도 안 나오고, 그러면 기록 자체가
    없는 것으로 읽힌다. 몇 행이 왜 가려졌는지는 빈 화면이 말해야 한다.
  */
  const hidden = useMemo(() => countHiddenMatches(people, filter), [people, filter]);
  const staleCount = useMemo(
    () => people.filter((person) => person.needsRollup === true).length,
    [people],
  );
  const resignedCount = useMemo(() => countResigned(people), [people]);
  const unmatchedCount = useMemo(() => countUnmatched(people), [people]);

  /*
    숨긴 열로 정렬된 채 남지 않게 기준을 되돌린다.
    상태를 effect로 고치지 않고 **파생값으로 계산**하는 이유: effect로 setState를 하면
    한 프레임 동안 "안 보이는 열로 정렬된 표"가 그려지고, 탭을 되돌렸을 때 사용자가
    고른 정렬도 잃는다. 파생으로 두면 Claude Enterprise로 돌아갈 때 그대로 복원된다.
  */
  const effectiveSort = useMemo(
    () => (!hasCustomLimit && LIMIT_SORT_KEYS.has(sort.key) ? DEFAULT_SORT : sort),
    [hasCustomLimit, sort],
  );

  /*
    맞춤한도를 안 쓰는 탭에서는 `검토 필요` 필터를 **꺼진 것으로 본다** (Q-43).
    선결제 구독은 한도가 없어 전원이 걸러져 빈 표가 되는데, 사용자는 필터가 고장난 줄 안다.
    정렬과 같은 이유로 상태를 고치지 않고 **파생값**으로 둔다 — 탭을 되돌리면 그대로 살아난다.
  */
  const effectiveFilter = useMemo(
    () => (hasCustomLimit ? filter : { ...filter, onlyReview: false }),
    [hasCustomLimit, filter],
  );

  // 필터 → 정렬 순서로 거치는 이유: 정렬을 먼저 하면 걸러낼 행까지 비교하게 된다.
  const visible = useMemo(
    () => sortPeople(filterPeople(people, effectiveFilter), effectiveSort),
    [people, effectiveFilter, effectiveSort],
  );
  const totals = useMemo(() => summarizePeople(visible), [visible]);

  /*
    검토 필요 인원 (Q-43). **필터를 켜지 않아도** 몇 명인지 보여준다 — 숫자를 보려면
    필터를 켜야 한다면, 켜 본 사람만 알게 된다.
    `onlyReview`를 뺀 필터로 세는 이유: 필터를 켜면 분모가 그 자신이 되어 항상
    "N명 중 N명"이 된다.
  */
  const reviewCount = useMemo(() => {
    if (!hasCustomLimit) return 0;
    const base = filterPeople(people, { ...effectiveFilter, onlyReview: false });
    return base.filter((candidate) => isReviewTarget(candidate)).length;
  }, [hasCustomLimit, people, effectiveFilter]);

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
            개인별 사용금액과 제품 비중 · 머리글을 눌러 정렬
          </p>
        </div>
        <div className="usage-analysis__actions no-print">
          <MonthPicker value={month} latestMonth={latestMonth} onChange={setMonth} />
          {/*
            시트에 수기로 채운 데이터를 즉시 올리는 버튼.
            API 연동 전까지는 사람이 사용량 탭을 채우는데, 매일 새벽 트리거를 기다리지 않고
            바로 확인할 수 있어야 한다.
          */}
          <button
            type="button"
            className="usage-analysis__refresh"
            disabled={isRefreshing}
            onClick={() => {
              setIsRefreshing(true);
              void refreshMonth(month)
                .then(() => {
                  // 재집계했으니 다른 메뉴의 옥 숫자도 버린다 (대시보드·내보내기 포함).
                  clearCache();
                  drilldown.reload();
                })
                .finally(() => {
                  setIsRefreshing(false);
                });
            }}
          >
            {isRefreshing ? '집계 중…' : '재집계'}
          </button>
        </div>
      </header>

      <TabBar tabs={tabs} activeId={groupKey} onSelect={setGroupKey} label="구독 선택" />

      <Panel
        title={`${formatMonthLabel(month)} 사용 내역`}
        description={`필터 결과 ${formatCount(totals.headcount, '명')} · 합계 ${formatMoney(
          totals.totalSpendUsd,
        )}${reviewCount > 0 ? ` · 검토 필요 ${formatCount(reviewCount, '명')}` : ''}${
          /*
            퇴사자를 **제외했는지 포함했는지** 적는다 (Q-110). 켜고 끌 수 있게 된 뒤로는
            수만 적으면 그 숫자가 합계에 들어간 것인지 빠진 것인지 알 수 없다 —
            합계가 달라지는 토글이라 어느 쪽인지가 숫자만큼 중요하다.
          */
          resignedCount > 0
            ? ` · 퇴사자 ${formatCount(resignedCount, '명')} ${filter.includeResigned ? '포함' : '제외'}`
            : ''
        }${unmatchedCount > 0 ? ` · 명부 미매칭 ${formatCount(unmatchedCount)}행 제외` : ''}`}
      >
        <UsageFilters
          filter={filter}
          divisions={divisions}
          departments={departments}
          hasCustomLimit={hasCustomLimit}
          onChange={setFilter}
        />

        {/*
          툴팁에만 두지 않는 이유: 마우스를 올린 사람만 알고 **인쇄하면 사라진다** (Q-63).
        */}
        {staleCount > 0 && (
          <p className="usage-analysis__note">
            {formatCount(staleCount, '행')}은 집계 당시 명부에 없던 사람입니다. 이름은 지금 명부에서
            찾아 채웠지만 <strong>본부·부서는 비어 있습니다</strong> — 위의 「재집계」를 누르면
            채워집니다.
          </p>
        )}

        <DataState
          isLoading={drilldown.isLoading}
          error={drilldown.error}
          isEmpty={visible.length === 0}
          emptyMessage={
            people.length === 0
              ? `${formatMonthLabel(month)} 집계가 없습니다. 사전 집계를 먼저 생성해주세요.`
              : describeEmpty(hidden)
          }
          onRetry={drilldown.reload}
        >
          <UsageTable
            people={visible}
            subscriptionLabels={subscriptionLabels}
            sort={effectiveSort}
            onSort={(key: SortKey) => setSort((current) => toggleSort(current, key))}
            showLimit={showLimit}
          />
        </DataState>
      </Panel>
    </div>
  );
}
