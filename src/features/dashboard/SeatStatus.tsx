import { formatCount, formatPercent, NOT_AVAILABLE } from '../../lib/format';
import { calculateAdoptionRate } from '../../lib/usage-metrics';
import type { SubscriptionInfo } from '../../types/usage';
import './dashboard.css';

/** `SeatStatus`의 입력. */
type SeatStatusProps = {
  /** 구독 레지스트리 정보 (등급까지 쪼개진 단위) */
  readonly subscriptions: readonly SubscriptionInfo[];
};

/** 등급 표시 이름. 코드값을 그대로 쓰면 화면에 `premium`이 뜬다. */
const TIER_LABEL: Record<SubscriptionInfo['tier'], string> = {
  none: '단일',
  premium: '프리미엄',
  standard: '스탠다드',
};

/**
 * 좌석 현황을 **등급별로** 보여준다.
 *
 * KPI 카드 한 장으로 합쳐 세지 않는 이유: 좌석수가 `API연동`에서 **등급별로 따로** 관리된다.
 * Claude Team의 프리미엄 25석과 스탠다드 1석을 26석으로 합치면, 프리미엄 좌석을
 * 스탠다드 사용자가 채운 것처럼 보여 도입률이 뜻을 잃는다. 좌석의 값과 권한이 다르기 때문이다.
 *
 * 좌석수가 `null`일 때 `0석`으로 찍지 않는 이유: `API연동`의 그룹 헤더가 한 글자만 달라져도
 * 조용히 못 찾는다. "좌석이 없다"와 "설정을 못 찾았다"가 화면에서 같아 보이면
 * 시트가 어긋난 줄 모른 채 0석을 사실로 믿게 된다.
 *
 * **배정 좌석과 계약 좌석을 나란히** 두는 이유: 도입률의 분모는 배정 좌석이지만, 둘의
 * 차이(미배정 좌석)도 돈이 나가는 자리다. 한 칸만 보여주면 "도입률이 낮다"가 안 쓰는
 * 사람 탓인지 안 나눠준 좌석 탓인지 가려지지 않는다.
 * @param props 컴포넌트 입력
 * @param props.subscriptions 구독 레지스트리 정보
 * @returns 좌석 현황 표
 */
export function SeatStatus({ subscriptions }: SeatStatusProps) {
  if (subscriptions.length === 0) return null;

  const missing = subscriptions.filter((item) => item.seatTotal === null);

  return (
    <>
      <table className="seat-status">
        <caption className="visually-hidden">구독 등급별 좌석 현황과 도입률</caption>
        <thead>
          <tr>
            <th scope="col">구독</th>
            <th scope="col">등급</th>
            <th scope="col" className="seat-status__num">
              사용 인원
            </th>
            <th scope="col" className="seat-status__num">
              배정 좌석
            </th>
            <th scope="col" className="seat-status__num">
              계약 좌석
            </th>
            <th scope="col" className="seat-status__num">
              도입률
            </th>
          </tr>
        </thead>
        <tbody>
          {subscriptions.map((item) => {
            // 할당 항목이 없는 구독(등급별)은 계약 좌석으로 되돌아간다.
            const assigned = item.seatAssigned ?? item.seatTotal;
            const adoption = calculateAdoptionRate(item.activeUserCount, assigned ?? 0);

            return (
              <tr key={item.key}>
                <th scope="row">{item.label}</th>
                <td>{TIER_LABEL[item.tier]}</td>
                <td className="seat-status__num">{formatCount(item.activeUserCount, '명')}</td>
                <td className="seat-status__num">
                  {assigned === null ? (
                    <span className="seat-status__unknown">설정 없음</span>
                  ) : (
                    formatCount(assigned, '석')
                  )}
                </td>
                <td className="seat-status__num">
                  {item.seatTotal === null ? (
                    <span className="seat-status__unknown">설정 없음</span>
                  ) : (
                    formatCount(item.seatTotal, '석')
                  )}
                </td>
                <td className="seat-status__num">
                  {adoption === null ? NOT_AVAILABLE : formatPercent(adoption)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {missing.length > 0 && (
        <p className="dashboard__note" role="note">
          <span aria-hidden="true">⚠️ </span>
          좌석수를 찾지 못한 구독이 {formatCount(missing.length)}개 있습니다 (
          {missing.map((item) => item.label).join(' / ')}). `API연동` 탭의 그룹 헤더와 항목명을
          확인해주세요 — 이름이 바뀌면 조용히 0석이 됩니다.
        </p>
      )}
    </>
  );
}
