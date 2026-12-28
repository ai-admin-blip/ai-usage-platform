import { StatTile } from '../../components/StatTile';
import { formatChange, formatCount, formatPercent } from '../../lib/format';
import { calculateAdoptionRate, comparePeriods } from '../../lib/usage-metrics';
import { useCurrency } from '../currency/use-currency';
import type { UsageSummary } from '../../types/usage';
import './dashboard.css';

/** `KpiRow`의 입력. */
type KpiRowProps = {
  /** KPI 요약 */
  readonly summary: UsageSummary;
};

/**
 * 대시보드 상단 KPI 3장.
 *
 * **모든 탭이 같은 세 장을 보여준다** (2026-12-22). 전에는 등급이 갈린 선결제
 * 그룹(Claude Team·팀민트·ChatGPT Business)에서 좌석 카드 두 장을 숨겼다 —
 * 프리미엄·스탠다드가 따로 계약돼 합치면 어느 등급이 남는지 모른다는 이유였다.
 * 그런데 **`전체` 탭은 구독 8개를 이미 합쳐 보여준다.** 그 탭에서 괜찮은 합산이
 * 한 그룹 안에서만 문제가 될 이유가 없고, 등급별 내역은 바로 아래 좌석 현황 표에
 * 그대로 남아 있다. 탭마다 카드 장수가 달라지면 **탭을 옮길 때 화면이 흔들려**
 * 같은 지표를 비교하기 어렵다.
 *
 * 한도 초과자 카드를 뺀 이유: 선결제 구독(Enterprise 외 전부)은 한도 개념이 없고,
 * 후결제인 Claude Enterprise만 맞춤한도를 갖는다. 전 구독을 한 장으로 세면
 * **한도가 없는 사람까지 분모에 들어가** 초과 비율이 뜻을 잃는다 (2026-12-04).
 *
 * 지표 계산을 `src/lib`의 순수 함수로만 하는 이유: 같은 숫자가 화면·내보내기·GAS 집계에서
 * 달라지면 안 된다. 여기서 직접 나눗셈을 하면 **분모 0·무제한 처리가 또 갈린다.**
 * @param props 컴포넌트 입력
 * @param props.summary KPI 요약
 * @returns KPI 카드 행
 */
export function KpiRow({ summary }: KpiRowProps) {
  const { formatMoney } = useCurrency();
  const change = comparePeriods(summary.spendUsd, summary.previousSpendUsd);
  /*
    **설정 좌석을 아는 구독만 더해서** 도입률과 잔여석을 낸다 (2026-12-28, Q-106).

    `API연동`에서 좌석수를 못 찾은 구독은 `seatTotal`이 `null`이라 분모에 못 들어가는데
    (§9.8), 그 구독의 보유 인원은 `seatAssignedTotal`에 들어 있다. 섞으면 **분모에 없는
    사람이 분자에 남아** 도입률이 100%를 넘고 잔여석이 실제보다 적게 보인다 —
    Q-105에서 고친 것과 **같은 종류의 어긋남**이다.
  */
  const comparable = summary.subscriptions.filter((item) => item.seatTotal !== null);
  const seatTotalSum = comparable.reduce((sum, item) => sum + (item.seatTotal ?? 0), 0);
  const seatHolderSum = comparable.reduce((sum, item) => sum + (item.seatAssigned ?? 0), 0);

  /*
    도입률은 **설정 좌석 대비 보유 인원**이다 (Q-106). 분모를 `배정`으로 두면
    배정과 보유가 같은 값이라(Q-98) 언제나 100%가 되고, 분자를 `사용 인원`으로
    두면 **안 나눠준 좌석과 받고도 안 쓴 사람이 한 숫자에 섞인다.**
    실제 사용은 왼쪽 `활성 사용자` 카드와 좌석 현황 표의 `사용 인원`이 말한다.
  */
  const adoptionRate = calculateAdoptionRate(seatHolderSum, seatTotalSum);
  /*
    잔여석 = 설정 − 배정. **아직 아무에게도 안 준 좌석**이라 줄일지 더 나눠줄지를
    정하는 자리다. 음수가 나올 수 있다 — 배정이 설정을 넘으면(초과 배정) 그것도
    알아야 할 사실이라 0으로 접지 않는다.
    ⚠️ 이 좌석이 **돈이 나가는지는 구독마다 다르다** (Q-95). Enterprise는 계약 수량이라
    안 줘도 나가지만, Team·Business는 관리자가 좌석을 더하는 방식이라 부여한 만큼만 나간다.
  */
  const spareSeats = seatTotalSum - seatHolderSum;

  return (
    <div className="kpi-row">
      <StatTile
        label="월 사용액"
        value={formatMoney(summary.spendUsd, { compact: true })}
        change={formatChange(change.changeRatio)}
        hint={
          /*
            실청구는 **선택된 탭의 것**이다 (Q-44). 전에는 탭과 무관하게 그 달 전체를
            보여줘, Claude Enterprise 탭에서도 ChatGPT 청구액이 섞였다.
            `totalUsd`가 `null`일 수 있다 — 시트에 원화만 적혀 있고 그 달 환율도 없으면
            환산할 수 없다. `formatMoney`가 `—`로 바꾼다.
          */
          summary.billing.hasData
            ? `실청구 ${formatMoney(summary.billing.totalUsd, { compact: true })}`
            : '실청구 미입력'
        }
      />

      <StatTile
        label="활성 사용자"
        value={formatCount(summary.activeUserCount, '명')}
        /*
          요청수가 0이고 토큰이 있으면 **토큰을 보여준다** (Q-25·Q-50).
          ChatGPT 2종은 제공사가 요청수를 주지 않아 `요청 0건`이 뜨는데,
          그것은 "안 썼다"가 아니라 "모른다"이다. 토큰은 주므로 그걸 대신 센다.
        */
        secondary={
          summary.requests === 0 && summary.tokens > 0
            ? `토큰 ${formatCount(summary.tokens)}`
            : `요청 ${formatCount(summary.requests)}건`
        }
        hint="해당 월에 실제 사용 기록이 있는 인원"
      />

      {/*
        설정 좌석 대비 **배정** 좌석을 보여준다. 전에는 `사용 인원 / 배정`이었는데,
        그러면 **확보해 둔 좌석이 화면 어디에도 안 보였다.**
        사용 인원은 왼쪽 `활성 사용자` 카드가 이미 말해주고, 구독별 도입률은
        아래 좌석 현황 표에 남아 있다. 세 숫자를 한 칸에 몰면 어느 것도 안 읽힌다.
        잔여석을 **작게 밑에** 두는 이유는 그것이 주 지표가 아니라 조치 대상이기 때문이다.

        세 숫자가 **모두 같은 구독 집합**에서 나온다 (Q-106). 배정만 전체를 세고
        설정은 아는 것만 세면 `405 / 420`처럼 **서로 다른 모집단의 비**가 되고,
        그 비인 도입률도 덩달아 어긋난다. 좌석수를 못 찾은 구독은 아래 좌석 현황
        표가 ⚠️로 따로 알린다 — 여기서 조용히 섞는 것보다 낫다.
      */}
      <StatTile
        label="좌석 현황"
        value={`${formatCount(seatHolderSum)} / ${formatCount(seatTotalSum)}`}
        secondary={`잔여 ${formatCount(spareSeats, '석')}`}
        hint={`설정 좌석 대비 배정 좌석 · 도입률 ${formatPercent(adoptionRate)}`}
      />
    </div>
  );
}
