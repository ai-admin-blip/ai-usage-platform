import { useCallback } from 'react';
import {
  fetchSpendByDivision,
  fetchSpendByModel,
  fetchSpendByProduct,
  fetchSpendTrend,
  fetchUsageSummary,
} from '../../api/usage';
import { useAsyncData, type AsyncState } from '../../hooks/use-async-data';
import type { SpendGroupRow, TrendPoint, UsageSummary } from '../../types/usage';

/** 대시보드가 쓰는 조회 묶음. */
export type DashboardData = {
  /** 상단 KPI */
  readonly summary: AsyncState<UsageSummary>;
  /** 월별 추이 */
  readonly trend: AsyncState<TrendPoint[]>;
  /** 본부별 */
  readonly byDivision: AsyncState<SpendGroupRow[]>;
  /** 모델별 */
  readonly byModel: AsyncState<SpendGroupRow[]>;
  /** 제품별 */
  readonly byProduct: AsyncState<SpendGroupRow[]>;
};

/**
 * 대시보드에 필요한 데이터를 모아 조회한다.
 *
 * **위젯별로 따로 조회하는 이유**: 하나가 실패해도 나머지는 보여야 한다.
 * 한 번에 묶어 받으면 본부 사전에 문제가 생겼을 때 KPI까지 함께 사라진다.
 * 또 GAS는 action당 실행 시간이 따로 잡히므로, 쪼개면 6분 제한에서도 유리하다.
 *
 * 조회 함수를 `useCallback`으로 감싸는 이유: `useAsyncData`의 의존성에 들어가므로
 * 참조가 매번 바뀌면 **무한 조회**가 된다.
 * @param month `YYYY-MM`
 * @param groupKey 구독 그룹(탭). 빈 문자열이면 전체
 * @param trendMonths 추이에 쓸 개월 수
 * @returns 위젯별 조회 상태
 */
export function useDashboardData(month: string, groupKey: string, trendMonths = 6): DashboardData {
  const loadSummary = useCallback(() => fetchUsageSummary(month, groupKey), [month, groupKey]);
  // 추이는 **그룹 필터를 적용하지 않는다.** 탭을 바꿀 때마다 추세선이 갈아엎어지면
  /*
    추이도 탭을 따른다 (2026-12-04). 전에는 전사 합계만 그렸는데, 탭을 바꾸면 위의
    카드·차트는 그 구독으로 좁혀지고 추이만 전사로 남아 **한 화면에 범위가 다른 두
    숫자**가 놓였다. 어느 쪽이 이 탭의 값인지 읽는 사람이 알 수 없다.
  */
  const loadTrend = useCallback(
    () => fetchSpendTrend(trendMonths, groupKey),
    [trendMonths, groupKey],
  );
  const loadByDivision = useCallback(
    () => fetchSpendByDivision(month, groupKey),
    [month, groupKey],
  );
  const loadByModel = useCallback(() => fetchSpendByModel(month, groupKey), [month, groupKey]);
  const loadByProduct = useCallback(() => fetchSpendByProduct(month, groupKey), [month, groupKey]);

  return {
    /*
      캐시 키에 **조회 조건을 전부** 담는다. 하나라도 빠지면 달을 바꿨을 때 전 달 숫자가
      그대로 떠 **틀린 숫자를 맞다고 믿게** 된다.
    */
    summary: useAsyncData(loadSummary, `summary:${month}:${groupKey}`),
    trend: useAsyncData(loadTrend, `trend:${trendMonths}:${groupKey}`),
    byDivision: useAsyncData(loadByDivision, `division:${month}:${groupKey}`),
    byModel: useAsyncData(loadByModel, `model:${month}:${groupKey}`),
    byProduct: useAsyncData(loadByProduct, `product:${month}:${groupKey}`),
  };
}
