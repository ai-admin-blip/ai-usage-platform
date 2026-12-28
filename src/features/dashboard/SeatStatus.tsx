import { formatCount, formatPercent, NOT_AVAILABLE } from '../../lib/format';
import { calculateAdoptionRate } from '../../lib/usage-metrics';
import type { SubscriptionInfo } from '../../types/usage';
import './dashboard.css';

/** `SeatStatus`의 입력. */
type SeatStatusProps = {
  /** 구독 레지스트리 정보 (등급까지 쪼개진 단위) */
  readonly subscriptions: readonly SubscriptionInfo[];
  /**
   * 그 달 썼지만 명부에 좌석이 없어 **사용 인원에서 빠진** 사람 수 (Q-105).
   *
   * 구버전 백엔드는 보내지 않는다 — 그때는 줄을 그리지 않는다 (Q-71).
   */
  readonly offRosterActiveCount?: number | undefined;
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
 * **배정 좌석 옆은 `잔여 좌석`이다** (2026-12-22). 전에는 `설정 좌석`이었는데,
 * `배정 + 잔여 = 설정`이라 담는 정보는 같으면서 **조치할 숫자**를 바로 읽게 한다 —
 * 질문은 늘 "아직 안 준 좌석이 몇 개인가"이고, 설정 좌석은 그 답을 암산으로만 준다.
 * 미배정 좌석을 감추는 것이 아니라 **그것만 꺼내 보여주는 것**이다 (Q-26).
 *
 * **도입률은 `설정 좌석 대비 보유 인원`이다** (2026-12-28, Q-106). 묻는 것은
 * "사 둔 좌석을 얼마나 나눠줬나"이고, 실제로 얼마나 쓰는지는 `사용 인원` 칸이
 * 따로 말한다. 둘을 한 숫자로 합치면 **안 나눠준 좌석과 받고도 안 쓴 사람이
 * 섞여** 어느 쪽을 손봐야 하는지 알 수 없다.
 *
 * **배정 좌석과 보유 인원은 같은 값이다** (2026-12-22). 한 좌석이 한 사람에게
 * 붙으므로 정의가 같다 — 중복이 아니다. **당월은 둘 다 제공사 API 실측이고
 * 과거 달은 명부다** (Q-107): 콘솔이 세는 수는 멤버 + 대기 중인 초대라(Q-38)
 * 명부로는 셀 수 없고, 잔여 좌석이 콘솔과 어긋나면 빈 좌석이 없는데 초대를
 * 보내 400을 본다 (Q-39). 출처가 둘이므로 표 밑에 **어느 쪽인지 적는다.**
 *
 * 사용 인원도 **명부에 좌석이 있는 사람만** 센다 (2026-12-28, Q-105). 전에는
 * 로우데이터를 그대로 세서 퇴사자와 명부에 없는 자회사 사람이 섞였고,
 * **사용 > 배정**이 되어 도입률이 102.3%로 찍혔다. 비율은 분자가 분모의
 * 부분집합일 때만 뜻이 있다. 빠진 사람은 표 밑에 **수로 적는다** — 그게
 * 「명부를 채우라」는 신호이고, 백분율 안에 묻어 두면 아무도 그렇게 읽지 못한다.
 *
 * **`계약 좌석`이 아니라 `설정 좌석`인 이유** (Q-95): Enterprise 2종만 계약서에서 오는
 * 수량이고, Claude Team·ChatGPT Business는 **관리자가 콘솔에서 좌석을 언제든 더할 수
 * 있어** `API연동`의 숫자는 사람이 적어 둔 값이다. `계약`이라고 적으면 **안 줘도 돈이
 * 나가는 수량**으로 읽히는데, 그 구독들은 실제로 부여된 좌석만큼만 나간다.
 * @param props 컴포넌트 입력
 * @param props.subscriptions 구독 레지스트리 정보
 * @param props.offRosterActiveCount 명부에 좌석이 없어 사용 인원에서 빠진 사람 수
 * @returns 좌석 현황 표
 */
export function SeatStatus({ subscriptions, offRosterActiveCount }: SeatStatusProps) {
  if (subscriptions.length === 0) return null;

  const missing = subscriptions.filter((item) => item.seatTotal === null);

  /*
    당월은 좌석 수가 **제공사 API 실측**이다 (Q-107). 한 칸에 출처가 둘이라
    밝히지 않으면 11월과 12월 숫자의 성격이 다르다는 것을 알 수 없고,
    「왜 지난달은 콘솔과 안 맞지」가 된다.
  */
  const apiSeatRows = subscriptions.filter((item) => item.seatSource === 'api');
  /*
    실측과 명부가 다른 구독. 차이는 **대기 중인 초대**이거나 **명부에 없는
    사용자**다. 숫자만 맞춰 놓고 차이를 숨기면 명부는 영영 안 채워진다.
  */
  const seatGaps = apiSeatRows.filter(
    (item) => item.rosterSeatCount !== undefined && item.rosterSeatCount !== item.personCount,
  );
  /*
    과거 달의 선결제 구독은 **설정 좌석도 명부**다 (2026-12-28). 좌석을 콘솔에서
    필요할 때 더하는 플랜이라 시트의 현재 값을 과거 달에 쓸 수 없는데, 그 달에
    몇 석을 사 두었는지는 **어디에도 기록이 없다.** 그래서 「그 달에 부여된 좌석
    만큼 있었다」고 본다 — 설정 = 배정이 되어 **도입률이 늘 100%**가 된다.
    측정이 아니라 가정이므로 적는다. 안 적으면 지표가 고장난 것으로 읽힌다.
  */
  const rosterTotalRows = subscriptions.filter((item) => item.seatTotalSource === 'roster');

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
              잔여 좌석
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
            /*
              **설정 좌석 대비 보유 인원**이다 (2026-12-28, Q-106). 분모가 `배정`이
              아닌 이유: 배정 좌석과 보유 인원은 **정의가 같아 늘 같은 값**이라
              (Q-98) 그 비율은 언제나 100%가 된다 — 아무것도 말하지 않는다.
              분자가 `사용 인원`이 아닌 이유는 `calculateAdoptionRate`에 적었다.
              설정 좌석을 못 찾으면 `null`이라 `—`가 된다 (§9.8).
            */
            const adoption = calculateAdoptionRate(item.personCount, item.seatTotal ?? 0);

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
                {/*
                  설정 좌석 자리에 **잔여**를 둔다 (2026-12-22). 설정은 사라지지 않는다 —
                  `배정 + 잔여 = 설정`이라 같은 정보를 담되, **조치해야 할 숫자**를
                  바로 읽게 한다. 아직 아무에게도 안 준 좌석이 몇 개인지가 질문이고,
                  설정 좌석은 그 답을 암산으로만 준다.

                  음수를 0으로 접지 않는다 (Q-57) — 배정이 설정을 넘었다는 것도 알아야
                  할 사실이다. 보통 `API연동`의 좌석수가 낡았다는 신호다.

                  설정 좌석을 못 찾았으면 잔여를 **셀 수 없다.** `0석`으로 찍으면
                  "빈 좌석이 없다"로 읽혀 정반대 뜻이 된다 (§9.8).
                */}
                <td role="cell" data-label="잔여 좌석" className="seat-status__num">
                  {item.seatTotal === null || assigned === null ? (
                    <span className="seat-status__unknown">설정 없음</span>
                  ) : (
                    formatCount(item.seatTotal - assigned, '석')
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

      {apiSeatRows.length > 0 && (
        <p className="dashboard__note" role="note">
          당월의 <strong>보유 인원·배정 좌석</strong>은 제공사 콘솔 실측입니다 (멤버 + 수락 대기
          중인 초대). 지난달을 고르면 <strong>명부 기준</strong>으로 바뀝니다 — 실측값은 현재 시점
          하나뿐이라 과거 달에 쓰면 어느 달을 골라도 같은 숫자가 나옵니다.
        </p>
      )}

      {rosterTotalRows.length > 0 && (
        <p className="dashboard__note" role="note">
          지난달의 <strong>설정 좌석</strong>은 그 달 명부에 부여돼 있던 좌석 수입니다 — 좌석을
          필요할 때 더하는 구독은 <strong>그 달에 몇 석을 두었는지 기록이 없어</strong>, 부여된 만큼
          있었다고 봅니다. 그래서 도입률이 100%로 나옵니다. 계약 수량이 정해진 Enterprise는 과거
          달에도 계약 좌석 그대로입니다.
        </p>
      )}

      {seatGaps.length > 0 && (
        <p className="dashboard__note" role="note">
          <span aria-hidden="true">⚠️ </span>
          {seatGaps
            .map(
              (item) =>
                `${item.label} 실측 ${formatCount(item.personCount, '석')} · 명부 ${formatCount(item.rosterSeatCount ?? 0, '석')}`,
            )
            .join(' / ')}
          . 차이는 <strong>수락 대기 중인 초대</strong>이거나 <strong>명부에 없는 사용자</strong>
          입니다 — 명부를 채우면 지난달 숫자도 맞아집니다.
        </p>
      )}

      {/*
        명부에 좌석이 없어 사용 인원에서 빠진 사람 (Q-105). **좌석수 경고보다 먼저**
        적는다 — 숫자가 왜 줄었는지가 먼저 궁금하다.
      */}
      {offRosterActiveCount !== undefined && offRosterActiveCount > 0 && (
        <p className="dashboard__note" role="note">
          <span aria-hidden="true">⚠️ </span>
          명부에 좌석이 없는 {formatCount(offRosterActiveCount, '명')}은 사용 인원과 도입률에서
          뺐습니다 — 퇴사했거나 명부에 아직 없는 사람입니다. 명부를 채우면 도입률에 반영됩니다.
        </p>
      )}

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
