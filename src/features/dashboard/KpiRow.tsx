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
  /**
   * 좌석 관련 카드(활성 사용자·좌석 현황)를 숨길지.
   *
   * 등급이 둘로 갈린 선결제 그룹에서 켠다. 그런 그룹은 **좌석이 프리미엄/스탠다드로
   * 나뉘어 따로 결제되는데**, 합쳐 한 장으로 보여주면 두 등급이 섞여 어느 쪽 좌석이
   * 남는지 알 수 없다. 아래 좌석 현황 표가 등급별로 나눠 보여주므로 그쪽에 맡긴다.
   */
  readonly hideSeatCards?: boolean;
};

/**
 * 대시보드 상단 KPI 카드.
 *
 * 장수가 고정이 아니다: 좌석 카드 두 장은 등급이 갈린 그룹에서 숨고,
 * 그룹별 금액 카드는 **서버가 고른 그룹 수**만큼 늘어난다.
 *
 * 한도 초과자 카드를 뺀 이유: 선결제 구독(Enterprise 외 전부)은 한도 개념이 없고,
 * 후결제인 Claude Enterprise만 맞춤한도를 갖는다. 전 구독을 한 장으로 세면
 * **한도가 없는 사람까지 분모에 들어가** 초과 비율이 뜻을 잃는다 (2026-12-04).
 *
 * 지표 계산을 `src/lib`의 순수 함수로만 하는 이유: 같은 숫자가 화면·내보내기·GAS 집계에서
 * 달라지면 안 된다. 여기서 직접 나눗셈을 하면 **분모 0·무제한 처리가 또 갈린다.**
 * @param props 컴포넌트 입력
 * @param props.summary KPI 요약
 * @param props.hideSeatCards 좌석 관련 카드를 숨길지
 * @returns KPI 카드 행
 */
export function KpiRow({ summary, hideSeatCards = false }: KpiRowProps) {
  const { formatMoney } = useCurrency();
  const change = comparePeriods(summary.spendUsd, summary.previousSpendUsd);
  /*
    도입률의 분모는 **배정된 좌석**이다 (설정 좌석이 아니다).
    Claude Enterprise는 420석을 계약했지만 실제 배정은 407석이다. 설정 좌석으로 나누면
    "배정받고도 안 쓰는 사람"과 "아직 아무에게도 안 준 좌석"이 한 숫자에 섞여,
    도입률이 낮을 때 어느 쪽을 손봐야 하는지 알 수 없다.
  */
  /*
    분자는 **활성 좌석 수**다 (2026-12-08 수정). 전에는 고유 인원을 썼는데
    분모는 구독별 좌석을 더한 값이라 **단위가 서로 달랐다.** Claude Enterprise와
    Team을 함께 쓰는 사람은 분자에 1, 분모에 2로 잡혀 도입률이 항상 낮게 나왔다.
  */
  const adoptionRate = calculateAdoptionRate(summary.activeSeatCount, summary.seatAssignedTotal);
  /*
    잔여석 = 설정 − 배정. **아직 아무에게도 안 준 좌석**이라 줄일지 더 나눠줄지를
    정하는 자리다. 음수가 나올 수 있다 — 배정이 설정을 넘으면(초과 배정) 그것도
    알아야 할 사실이라 0으로 접지 않는다.
    ⚠️ 이 좌석이 **돈이 나가는지는 구독마다 다르다** (Q-95). Enterprise는 계약 수량이라
    안 줘도 나가지만, Team·Business는 관리자가 좌석을 더하는 방식이라 부여한 만큼만 나간다.
  */
  const spareSeats = summary.seatTotal - summary.seatAssignedTotal;

  /*
    그룹별 금액 카드 (2026-12-22). **어느 그룹을 띄울지는 서버가 정한다** —
    프론트에 그룹 키를 박으면 구독이 늘거나 이름이 바뀔 때 조용히 갈린다 (§9.8).

    `kpiCard`·`spendUsd`가 **선택 칸**이라 구버전 백엔드에서는 목록이 비고 카드만
    안 그려진다. 스키마를 필수로 두면 대시보드가 통째로 안 뜬다 (Q-71·Q-80).
  */
  const groupCards = summary.groups.filter(
    (group) => group.kpiCard === true && group.spendUsd !== undefined,
  );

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

      {/*
        **탭과 무관하게 그 달 전체**를 보여준다. 선결제 좌석 요금이라 써도 안 써도
        같은 금액이 나가는데(Q-20), 탭을 눌러야만 보이면 총무팀이 매달 확인해야 할
        고정비가 화면에서 사라진다. 본사와 자회사를 **합치지 않는 이유**는 따로
        계약돼 있어 합산하면 어느 쪽이 늘었는지 안 보이기 때문이다 (D-2).

        `hideSeatCards`를 타지 않는다 — 그 플래그는 등급이 갈린 그룹에서 **좌석**
        카드가 뜻을 잃어 숨기는 것이고, 금액은 등급을 합쳐도 그대로 맞다.
      */}
      {groupCards.map((group) => (
        <StatTile
          key={group.groupKey}
          label={group.label}
          value={formatMoney(group.spendUsd ?? null, { compact: true })}
          hint="탭과 무관하게 그 달 전체 · 좌석 요금"
        />
      ))}

      {!hideSeatCards && (
        <>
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
          */}
          <StatTile
            label="좌석 현황"
            value={`${formatCount(summary.seatAssignedTotal)} / ${formatCount(summary.seatTotal)}`}
            secondary={`잔여 ${formatCount(spareSeats, '석')}`}
            hint={`설정 좌석 대비 배정 좌석 · 도입률 ${formatPercent(adoptionRate)}`}
          />
        </>
      )}
    </div>
  );
}
