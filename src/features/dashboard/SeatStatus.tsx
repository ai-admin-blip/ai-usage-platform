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
 * **보유 인원과 사용 인원을 나눔** 이유: 선결제는 좌석을 가지기만 해도 요금이
 * 나간다 (Q-21). 사용 인원만 보여주면 **돈은 나가는데 화면에는 없는** 좌석이 생긴다.
 *
 * **배정 좌석과 설정 좌석을 나란히** 두는 이유: 도입률의 분모는 배정 좌석이지만, 둘의
 * 차이(미배정 좌석)도 돈이 나가는 자리다. 한 칸만 보여주면 "도입률이 낮다"가 안 쓰는
 * 사람 탓인지 안 나눠준 좌석 탓인지 가려지지 않는다.
 *
 * **등급별 구독은 배정 좌석과 보유 인원이 같은 값이다** (2026-12-22). 그 구독들은
 * 제공사 API가 없어 **명부가 유일한 배정 기록**이고, 한 좌석이 한 사람에게 붙으므로
 * 좌석을 가진 사람 수가 곧 배정 좌석 수다. 중복이 아니라 정의가 같은 것이고,
 * Claude Enterprise는 둘이 다르다(API 배정 407석 / 사용 기록 333명).
 *
 * **`계약 좌석`이 아니라 `설정 좌석`인 이유** (Q-95): Enterprise 2종만 계약서에서 오는
 * 수량이고, Claude Team·ChatGPT Business는 **관리자가 콘솔에서 좌석을 언제든 더할 수
 * 있어** `API연동`의 숫자는 사람이 적어 둔 값이다. `계약`이라고 적으면 **안 줘도 돈이
 * 나가는 수량**으로 읽히는데, 그 구독들은 실제로 부여된 좌석만큼만 나간다.
 * @param props 컴포넌트 입력
 * @param props.subscriptions 구독 레지스트리 정보
 * @returns 좌석 현황 표
 */
export function SeatStatus({ subscriptions }: SeatStatusProps) {
  if (subscriptions.length === 0) return null;

  const missing = subscriptions.filter((item) => item.seatTotal === null);

  return (
    <>
      <table role="table" className="data-table seat-status">
        <caption className="visually-hidden">구독 등급별 좌석 현황과 도입률</caption>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              구독
            </th>
            <th role="columnheader" scope="col">
              등급
            </th>
            <th role="columnheader" scope="col" className="seat-status__num">
              보유 인원
            </th>
            <th role="columnheader" scope="col" className="seat-status__num">
              사용 인원
            </th>
            <th role="columnheader" scope="col" className="seat-status__num">
              배정 좌석
            </th>
            <th role="columnheader" scope="col" className="seat-status__num">
              설정 좌석
            </th>
            <th role="columnheader" scope="col" className="seat-status__num">
              도입률
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {subscriptions.map((item) => {
            /*
              서버가 배정 좌석을 정한다 — 제공사 항목이 있으면 그 값, 없으면 명부
              좌석 수다. 여기 폴백은 **구버전 백엔드**를 위한 것이다 (Q-80과 같은 이유).
              설정 좌석으로 되돌아가면 잔여석이 0으로 보이지만, 화면이 통째로
              비는 것보다는 낫다.
            */
            const assigned = item.seatAssigned ?? item.seatTotal;
            const adoption = calculateAdoptionRate(item.activeUserCount, assigned ?? 0);

            return (
              <tr role="row" key={item.key}>
                <th role="rowheader" scope="row">
                  {item.label}
                </th>
                <td role="cell" data-label="등급">
                  {TIER_LABEL[item.tier]}
                </td>
                {/*
                  보유 인원을 사용 인원보다 **먼저** 두는 이유: 선결제는 안 써도 돈이
                  나간다 (Q-21). 요금의 근거는 쓴 사람 수가 아니라 좌석을 가졌던 사람 수다.
                */}
                <td role="cell" data-label="보유 인원" className="seat-status__num">
                  {formatCount(item.personCount, '명')}
                </td>
                <td role="cell" data-label="사용 인원" className="seat-status__num">
                  {formatCount(item.activeUserCount, '명')}
                </td>
                <td role="cell" data-label="배정 좌석" className="seat-status__num">
                  {assigned === null ? (
                    <span className="seat-status__unknown">설정 없음</span>
                  ) : (
                    formatCount(assigned, '석')
                  )}
                </td>
                <td role="cell" data-label="설정 좌석" className="seat-status__num">
                  {item.seatTotal === null ? (
                    <span className="seat-status__unknown">설정 없음</span>
                  ) : (
                    formatCount(item.seatTotal, '석')
                  )}
                </td>
                <td role="cell" data-label="도입률" className="seat-status__num">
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
