import { BarList, type BarItem } from '../../components/BarList';
import { formatCount, formatPercent } from '../../lib/format';
import { useCurrency } from '../currency/use-currency';
import { calculateLimitUsage } from '../../lib/usage-metrics';
import type { SpendGroupRow, SubscriptionInfo } from '../../types/usage';
import './dashboard.css';

/** `SubscriptionMeters`의 입력. */
type SubscriptionMetersProps = {
  /** 구독 레지스트리 정보 */
  readonly subscriptions: readonly SubscriptionInfo[];
  /** 구독키별 사용액 (`_집계_월별`의 구독키 축) */
  readonly rows: readonly SpendGroupRow[];
};

/**
 * 구독별 사용액과 계약 상한 대비 사용률을 미터 목록으로 보여준다.
 *
 * **왜 "예산"이 아니라 "계약 상한"인가**: 총무팀이 정한 예산 데이터가 아직 없어
 * 예산 카드는 1차에서 제외했다. 대신 `좌석수 × 1인 한도`를 상한으로 써서
 * "계약한 만큼 중 얼마를 쓰는가"를 보여준다. **예산 대비 지출이 아니다.**
 *
 * 등급을 가리지 못한 사용량(Q-15)은 그룹 키(`claude-team` 등)로 들어온다.
 * 레지스트리에 없는 키이므로 **좌석·한도를 알 수 없고**, 그 경우 사용률을 비워 둔다.
 * @param props 컴포넌트 입력
 * @param props.subscriptions 구독 레지스트리 정보
 * @param props.rows 구독키별 사용액
 * @returns 미터 목록 엘리먼트
 */
export function SubscriptionMeters({ subscriptions, rows }: SubscriptionMetersProps) {
  const { formatMoney } = useCurrency();
  const spendByKey = new Map<string, number>();
  for (const row of rows) {
    spendByKey.set(row.label, (spendByKey.get(row.label) ?? 0) + row.spendUsd);
  }

  const items: BarItem[] = [];
  const unmatched: { key: string; spendUsd: number }[] = [];

  for (const subscription of subscriptions) {
    const spendUsd = spendByKey.get(subscription.key) ?? 0;
    spendByKey.delete(subscription.key);
    if (spendUsd === 0) continue;

    // 계약 상한 = 좌석수 × 1인 한도. 둘 중 하나라도 모르면 사용률을 계산하지 않는다.
    const capUsd =
      subscription.seatTotal !== null && subscription.limitUsd !== null
        ? subscription.seatTotal * subscription.limitUsd
        : null;
    const usage = calculateLimitUsage(
      spendUsd,
      capUsd === null ? { kind: 'unassigned' } : { kind: 'amount', limitUsd: capUsd },
    );

    items.push({
      label: subscription.label,
      value: spendUsd,
      valueText: formatMoney(spendUsd, { compact: true }),
      secondaryText:
        usage.ratio === null
          ? '상한 미상'
          : `상한 ${formatMoney(capUsd, { compact: true })}의 ${formatPercent(usage.ratio, 0)}`,
      isAlert: usage.state === 'over',
    });
  }

  // 레지스트리에 없는 키(= 등급 미해결 그룹 키)로 남은 사용액.
  // 서버가 붙여준 `groupLabel`을 쓴다 — 원문 키(`claude-team`)는 읽을 수 없다.
  const labelByKey = new Map(rows.map((row) => [row.label, row.groupLabel ?? row.label]));
  for (const [key, spendUsd] of spendByKey) {
    if (spendUsd > 0) unmatched.push({ key: labelByKey.get(key) ?? key, spendUsd });
  }

  return (
    <>
      <BarList items={items} />

      {unmatched.length > 0 && (
        <p className="dashboard__note" role="note">
          <span aria-hidden="true">⚠️ </span>
          등급을 가리지 못한 사용액{' '}
          {formatMoney(
            unmatched.reduce((sum, entry) => sum + entry.spendUsd, 0),
            { compact: true },
          )}
          이 있습니다 ({formatCount(unmatched.length)}개 묶음). 명부의 한도·라이선스 열이 채워지면
          프리미엄·스탠다드로 나뉩니다.
        </p>
      )}
    </>
  );
}
