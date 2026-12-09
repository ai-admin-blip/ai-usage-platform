import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { DataState } from '../../components/DataState';
import { Panel } from '../../components/Panel';
import { TabBar, type TabItem } from '../../components/TabBar';
import { fetchSpendBySubscription } from '../../api/usage';
import { useAsyncData } from '../../hooks/use-async-data';
import { formatMonthLabel } from '../../lib/format';
import { resolveCurrentMonth, resolveLatestMonth } from '../../lib/usage-metrics';
import { useCurrency } from '../currency/use-currency';
import { KpiRow } from './KpiRow';
import { MonthPicker } from './MonthPicker';
import { SeatStatus } from './SeatStatus';
import { SpendBreakdown } from './SpendBreakdown';
import { BillingBreakdown } from './BillingBreakdown';
import { SubscriptionMeters } from './SubscriptionMeters';
import { useDashboardData } from './use-dashboard-data';
import './dashboard.css';

/**
 * 추이 차트만 따로 내려받는다.
 *
 * recharts가 번들의 대부분(gzip 기준 절반 이상)을 차지한다. 통째로 묶으면 **로그인 화면에서도**
 * 차트 라이브러리를 전부 받게 된다. 차트를 쓰는 화면은 관리자 대시보드뿐이므로 떼어낸다.
 * 나머지 차트(본부·모델·제품·구독)는 CSS 막대라 추가 내려받기가 없다.
 */
const TrendChart = lazy(async () => {
  const module = await import('./TrendChart');
  return { default: module.TrendChart };
});

/**
 * 관리자 대시보드.
 *
 * 위젯마다 조회를 분리했다. 하나가 실패해도 나머지는 보여야 하고, GAS는 action당
 * 실행 시간이 따로 잡혀 쪼개는 편이 6분 제한에도 유리하다.
 * @returns 대시보드 화면
 */
export function DashboardPage() {
  // 선택지의 기준점은 **마운트 시점에 한 번만** 정한다. 선택값에서 다시 계산하면
  // 월을 고를 때마다 목록이 밀려 더 최근 달이 사라진다.
  const { setRateMonth } = useCurrency();
  // 목록의 최신 월은 **당월**, 기본 선택값은 **전월**이다.
  // 둘을 같은 값으로 두면 이번 달 집계를 아예 고를 수 없고, 둘 다 당월로 두면
  // 달 초에 빈 대시보드가 첫인상이 된다.
  const [latestMonth] = useState(resolveCurrentMonth);
  const [month, setMonth] = useState(resolveLatestMonth);
  const [groupKey, setGroupKey] = useState('');
  const data = useDashboardData(month, groupKey);

  // 선택된 달의 환율로 환산하도록 통화 레이어에 알린다.
  // 알려주지 않으면 모든 달이 폴백(수기) 환율 하나로 환산된다.
  useEffect(() => {
    setRateMonth(month);
  }, [month, setRateMonth]);

  const loadBySubscription = useCallback(
    () => fetchSpendBySubscription(month, groupKey),
    [month, groupKey],
  );
  const bySubscription = useAsyncData(loadBySubscription, `subscription:${month}:${groupKey}`);

  /*
    선결제 구독 탭에서는 모델·제품 차트를 **요청수**로 잰다.
    좌석 요금은 모델별로 쪼개지지 않아 금액 축으로 그리면 전 항목이 $0이 된다.
    본부별은 금액을 유지한다 — 좌석 요금은 사람에게, 따라서 본부에 귀속된다.
  */
  const activeGroup = (data.summary.data?.groups ?? []).find(
    (group) => group.groupKey === groupKey,
  );
  const isPrepaid = activeGroup?.billingMode === 'prepaid';
  const detailMetric = isPrepaid ? 'requests' : 'spend';
  const detailUnit = isPrepaid ? '요청수' : '사용액';

  /*
    제공사가 주지 않는 축은 패널을 **숨긴다** (Q-25). 빈 차트를 그리면 "데이터가 없다"와
    "값이 0이다"가 화면에서 같아 보인다.
    기본값을 전부 true로 두는 이유: 조회 전·전체 탭에서는 그리는 쪽이 맞다. false로 두면
    로딩 중에 패널이 사라졌다 나타나며 깜빡인다.
  */
  const detailAxes = activeGroup?.detailAxes ?? { product: true, model: true, requests: true };

  /*
    등급이 둘로 갈린 선결제 그룹에서는 좌석 카드 두 장을 **숨긴다.**
    그런 그룹은 프리미엄·스탠다드가 **따로 계약되고 단가도 다르다.** 한 장으로
    합쳐 보여주면 어느 등급의 좌석이 남는지 알 수 없고, 바로 아래 좌석 현황 표가
    같은 숫자를 등급별로 다시 보여준다 — 같은 것을 두 번 그리는 셋이 된다.

    특정 구독을 코드에 박지 않고 **레지스트리 모양으로** 판정한다 — 구독이 늘거나
    등급이 생길 때마다 이 파일을 고쳐야 하면 빠뜨린 구독이 조용히 틀린 카드를 보여준다.
  */
  const tieredSeats = (data.summary.data?.subscriptions ?? []).filter(
    (item) => item.groupKey === groupKey && item.tier !== 'none',
  );
  const hideSeatCards = groupKey !== '' && isPrepaid && tieredSeats.length > 1;
  const hasNoDetail = !detailAxes.model && !detailAxes.product;

  // 탭은 서버 레지스트리로 그린다. 조회가 실패해도 직전 목록이 남아 탭이 사라지지 않는다.
  const tabs: TabItem[] = [
    { id: '', label: '전체' },
    ...(data.summary.data?.groups ?? []).map((group) => ({
      id: group.groupKey,
      label: group.label,
    })),
  ];

  return (
    <div className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1 className="dashboard__title">AI 사용량 대시보드</h1>
          <p className="dashboard__subtitle">AI 구독의 사용량 및 결과(제품수)</p>
        </div>
        <MonthPicker value={month} latestMonth={latestMonth} onChange={setMonth} />
      </header>

      {/*
        구독 그룹 탭. 좌석 총 시트와 사용 시트가 계정마다 달라, KPI의 분모(좌석수)도
        탭마다 달라져야 한다. 전체 좌석을 그대로 두면 도입률이 전부 틀린다.
      */}
      <TabBar tabs={tabs} activeId={groupKey} onSelect={setGroupKey} label="구독 선택" />

      <DataState
        isLoading={data.summary.isLoading}
        error={data.summary.error}
        isEmpty={data.summary.data === null}
        emptyMessage={`${formatMonthLabel(month)} 집계가 없습니다. 사전 집계를 먼저 생성해주세요.`}
        onRetry={data.summary.reload}
      >
        {data.summary.data !== null && (
          <KpiRow summary={data.summary.data} hideSeatCards={hideSeatCards} />
        )}
      </DataState>

      <div className="dashboard__grid dashboard__grid--wide">
        <Panel title="월별 비용 추이" description="사용액 기준 · 점에 커서를 올리면 상세">
          <DataState
            isLoading={data.trend.isLoading}
            error={data.trend.error}
            isEmpty={(data.trend.data ?? []).length === 0}
            emptyMessage="집계된 달이 없습니다."
            onRetry={data.trend.reload}
          >
            <Suspense fallback={<p className="dashboard__note">차트를 불러오는 중…</p>}>
              <TrendChart points={data.trend.data ?? []} />
            </Suspense>
            {(data.trend.data ?? []).length === 1 && (
              <p className="dashboard__note" role="note">
                <span aria-hidden="true">⚠️ </span>
                집계된 달이 1개뿐이라 추세를 읽을 수 없습니다. 과거 달도 집계해주세요.
              </p>
            )}
          </DataState>
        </Panel>

        <Panel title="좌석 현황" description="`API연동` 기준 · 등급별">
          <DataState
            isLoading={data.summary.isLoading}
            error={data.summary.error}
            isEmpty={(data.summary.data?.subscriptions ?? []).length === 0}
            onRetry={data.summary.reload}
          >
            <SeatStatus subscriptions={data.summary.data?.subscriptions ?? []} />
          </DataState>
        </Panel>

        <Panel title="구독별 현황" description="계약 상한 대비 사용액 (예산 아님)">
          <DataState
            isLoading={bySubscription.isLoading || data.summary.isLoading}
            error={bySubscription.error ?? data.summary.error}
            isEmpty={(bySubscription.data ?? []).length === 0}
            onRetry={bySubscription.reload}
          >
            <SubscriptionMeters
              subscriptions={data.summary.data?.subscriptions ?? []}
              rows={bySubscription.data ?? []}
            />
          </DataState>
        </Panel>

        {/*
          실청구는 **집계와 나란히 두지 않는다** (Q-9·Q-44). 같은 막대에 섞으면 둘 중
          어느 쪽이 계산에 쓰이는지 구분되지 않는다. 실청구는 표시 전용이다.
        */}
        <Panel title="실청구">
          <DataState
            isLoading={data.summary.isLoading}
            error={data.summary.error}
            isEmpty={!(data.summary.data?.billing.hasData ?? false)}
            emptyMessage="이 달 실청구가 아직 입력되지 않았습니다."
            onRetry={data.summary.reload}
          >
            <BillingBreakdown
              rows={data.summary.data?.billing.rows ?? []}
              totalUsd={data.summary.data?.billing.totalUsd ?? null}
            />
          </DataState>
        </Panel>
      </div>

      <div className="dashboard__grid">
        <Panel title="본부별 사용액" description="금액 내림차순">
          <DataState
            isLoading={data.byDivision.isLoading}
            error={data.byDivision.error}
            isEmpty={(data.byDivision.data ?? []).length === 0}
            onRetry={data.byDivision.reload}
          >
            <SpendBreakdown rows={data.byDivision.data ?? []} maxSlices={10} />
          </DataState>
        </Panel>

        {detailAxes.model && (
          <Panel title={`모델별 ${detailUnit}`} description="상위 5개 · 나머지는 기타">
            <DataState
              isLoading={data.byModel.isLoading}
              error={data.byModel.error}
              isEmpty={(data.byModel.data ?? []).length === 0}
              onRetry={data.byModel.reload}
            >
              <SpendBreakdown rows={data.byModel.data ?? []} maxSlices={6} metric={detailMetric} />
            </DataState>
          </Panel>
        )}

        {detailAxes.product && (
          <Panel title={`제품별 ${detailUnit}`} description="Chat · Claude Code · Cowork 등">
            <DataState
              isLoading={data.byProduct.isLoading}
              error={data.byProduct.error}
              isEmpty={(data.byProduct.data ?? []).length === 0}
              onRetry={data.byProduct.reload}
            >
              <SpendBreakdown rows={data.byProduct.data ?? []} metric={detailMetric} />
            </DataState>
          </Panel>
        )}

        {hasNoDetail && (
          <Panel title="상세 분해 없음" description="제공사가 주는 데이터의 한계">
            <p className="dashboard__note" role="note">
              이 구독은 제공사가 <strong>계정별 금액만</strong> 제공해 모델·제품·요청수로 나눌 수
              없습니다. 금액은 {isPrepaid ? '좌석 요금' : '사용량 탭'} 기준으로 집계됩니다.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
