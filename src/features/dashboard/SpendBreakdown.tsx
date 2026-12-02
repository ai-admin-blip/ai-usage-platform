import { BarList, type BarItem } from '../../components/BarList';
import { formatPercent } from '../../lib/format';
import { toShareSlices } from '../../lib/usage-metrics';
import { useCurrency } from '../currency/use-currency';
import type { SpendGroupRow } from '../../types/usage';

/** `SpendBreakdown`의 입력. */
type SpendBreakdownProps = {
  /** 축별 집계 행 */
  readonly rows: readonly SpendGroupRow[];
  /** `기타`를 포함한 최대 조각 수. 0이면 자르지 않는다 */
  readonly maxSlices?: number;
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
 * @returns 바 목록 엘리먼트
 */
export function SpendBreakdown({ rows, maxSlices = 0 }: SpendBreakdownProps) {
  const { formatMoney } = useCurrency();
  const slices = toShareSlices(
    rows.map((row) => ({ label: row.label, valueUsd: row.spendUsd })),
    maxSlices,
  );

  const items: BarItem[] = slices.map((slice) => ({
    label: slice.label,
    value: slice.valueUsd,
    valueText: formatMoney(slice.valueUsd, { compact: true }),
    secondaryText: formatPercent(slice.share, 0),
  }));

  return <BarList items={items} />;
}
