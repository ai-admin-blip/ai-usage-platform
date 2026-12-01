import { StatTile } from '../../components/StatTile';
import {
  formatChange,
  formatCount,
  formatKrwCompact,
  formatPercent,
  formatUsd,
} from '../../lib/format';
import { calculateAdoptionRate, calculateShare, comparePeriods } from '../../lib/usage-metrics';
import { convertUsdToKrw } from '../../lib/usage-metrics';
import type { UsageSummary } from '../../types/usage';
import './dashboard.css';

/** `KpiRow`의 입력. */
type KpiRowProps = {
  /** KPI 요약 */
  readonly summary: UsageSummary;
};

/**
 * 대시보드 상단 KPI 4장.
 *
 * 지표 계산을 `src/lib`의 순수 함수로만 하는 이유: 같은 숫자가 화면·내보내기·GAS 집계에서
 * 달라지면 안 된다. 여기서 직접 나눗셈을 하면 **분모 0·무제한 처리가 또 갈린다.**
 * @param props 컴포넌트 입력
 * @param props.summary KPI 요약
 * @returns KPI 카드 행
 */
export function KpiRow({ summary }: KpiRowProps) {
  const change = comparePeriods(summary.spendUsd, summary.previousSpendUsd);
  const spendKrw = convertUsdToKrw(summary.spendUsd, summary.exchangeRateKrwPerUsd ?? 0);
  const adoptionRate = calculateAdoptionRate(summary.activeUserCount, summary.seatTotal);
  const overLimitShare = calculateShare(summary.overLimitCount, summary.activeUserCount);

  return (
    <div className="kpi-row">
      <StatTile
        label="월 사용액"
        value={formatUsd(summary.spendUsd, { compact: true })}
        secondary={spendKrw === null ? undefined : `${formatKrwCompact(spendKrw)} 환산`}
        change={formatChange(change.changeRatio)}
        hint={
          summary.billing.hasData
            ? `실청구 ${formatUsd(summary.billing.totalUsd, { compact: true })}`
            : '실청구 미입력'
        }
      />

      <StatTile
        label="활성 사용자"
        value={formatCount(summary.activeUserCount, '명')}
        secondary={`요청 ${formatCount(summary.requests)}건`}
        hint="해당 월에 실제 사용 기록이 있는 인원"
      />

      <StatTile
        label="좌석 현황"
        value={`${formatCount(summary.activeUserCount)} / ${formatCount(summary.seatTotal)}`}
        secondary={`도입률 ${formatPercent(adoptionRate)}`}
        hint="계약 좌석 대비 실제 사용 인원"
      />

      <StatTile
        label="한도 초과자"
        value={formatCount(summary.overLimitCount, '명')}
        secondary={`사용자의 ${formatPercent(overLimitShare)}`}
        tone={summary.overLimitCount > 0 ? 'critical' : 'neutral'}
        hint="1인 한도를 넘긴 인원"
      />
    </div>
  );
}
