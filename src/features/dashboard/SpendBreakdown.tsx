import { BarList, type BarItem } from '../../components/BarList';
import { formatCount, formatPercent } from '../../lib/format';
import { toShareSlices } from '../../lib/usage-metrics';
import { useCurrency } from '../currency/use-currency';
import type { SpendGroupRow } from '../../types/usage';

/**
 * 바의 길이를 무엇으로 잴지.
 *
 * `requests`가 필요한 이유: 선결제 구독은 **좌석 요금이 곧 비용**이라 모델·제품별로
 * 금액을 쪼갤 수 없다. 금액 축으로 그리면 전 항목이 $0이 되어 빈 차트가 된다.
 * 요청수로 재면 같은 데이터로 모델 편중은 그대로 읽힌다.
 */
export type BreakdownMetric = 'spend' | 'requests';

/** `SpendBreakdown`의 입력. */
type SpendBreakdownProps = {
  /** 축별 집계 행 */
  readonly rows: readonly SpendGroupRow[];
  /** `기타`를 포함한 최대 조각 수. 0이면 자르지 않는다 */
  readonly maxSlices?: number;
  /** 바의 길이를 재는 기준. 기본은 금액 */
  readonly metric?: BreakdownMetric;
};

/**
 * 축별 사용액을 순위 가로 바로 보여준다. (본부·모델·제품 공용)
 *
 * `toShareSlices`로 한 번 거치는 이유: 같은 이름이 여러 행으로 나뉘어 올 수 있고
 * (같은 모델이 제품별로 분리된다), `기타` 묶는 기준이 화면마다 달라지면 안 된다.
 * 비중 계산도 그 함수가 한다 — 전체가 0이면 `null`이고 0%가 아니다.
 * @param props 컴포넌트 입력
 * @param props.rows 축별 집계 행
 * @param props.maxSlices 최대 조각 수
 * @param props.metric 바의 길이를 재는 기준
 * @returns 바 목록 엘리먼트
 */
export function SpendBreakdown({ rows, maxSlices = 0, metric = 'spend' }: SpendBreakdownProps) {
  const { formatMoney } = useCurrency();
  const isSpend = metric === 'spend';
  const slices = toShareSlices(
    rows.map((row) => ({ label: row.label, value: isSpend ? row.spendUsd : row.requests })),
    maxSlices,
  );

  const items: BarItem[] = slices.map((slice) => ({
    label: slice.label,
    value: slice.value,
    valueText: isSpend
      ? formatMoney(slice.value, { compact: true })
      : formatCount(slice.value, '건'),
    secondaryText: formatPercent(slice.share, 0),
  }));

  return <BarList items={items} />;
}
