import type { LicenseCandidate } from '../../types/license';
import './licenses.css';

/** `LicenseTable`의 입력. */
type LicenseTableProps = {
  /** 보여줄 대상 */
  readonly rows: readonly LicenseCandidate[];
  /** 체크된 이메일 */
  readonly selected: ReadonlySet<string>;
  /** 체크 상태가 바뀔 때 */
  readonly onToggle: (email: string) => void;
  /** 전체 선택/해제 */
  readonly onToggleAll: () => void;
  /** 퇴사일 열을 보일지 (해지 목록에만 있다) */
  readonly showLeftAt: boolean;
  /** 입사월·보유 구독 열을 보일지 (부여 목록에만 있다) */
  readonly showGrantInfo?: boolean;
  /** 표 설명 (스크린 리더용) */
  readonly caption: string;
};

/**
 * 라이선스 대상 표. **체크는 선택일 뿐 실행이 아니다.**
 *
 * 체크 즉시 처리하지 않는 이유: 기존 GAS는 체크박스 한 번에 조직 멤버가 삭제됐다
 * (CLAUDE.md §5 4항). 손이 미끄러진 순간 사람이 Claude를 못 쓰게 되고, 되돌리려면
 * 초대를 새로 보내야 한다. 그래서 체크로 **고르기만** 하고 실행은 버튼 + 확인을 거친다.
 *
 * `owner` 같은 관리 역할은 API로 해지할 수 없어 **체크를 막는다.** 눌러 놓고 실패를
 * 보는 것보다 처음부터 못 고르게 하는 편이 낫다 — 대신 사유를 적는다.
 * @param props 컴포넌트 입력
 * @param props.rows 보여줄 대상
 * @param props.selected 체크된 이메일
 * @param props.onToggle 체크 토글
 * @param props.onToggleAll 전체 토글
 * @param props.showLeftAt 퇴사일 열 표시 여부
 * @param props.showGrantInfo 입사월·보유 구독 열 표시 여부
 * @param props.caption 표 설명
 * @returns 대상 표
 */
export function LicenseTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  showLeftAt,
  showGrantInfo = false,
  caption,
}: LicenseTableProps) {
  const selectableRows = rows.filter((row) => isSelectable(row));
  const isAllSelected =
    selectableRows.length > 0 && selectableRows.every((row) => selected.has(row.email));

  return (
    <table role="table" className="data-table license-table">
      <caption className="visually-hidden">{caption}</caption>
      <thead role="rowgroup" className="data-table__head--select">
        <tr role="row">
          <th role="columnheader" scope="col" className="license-table__check data-table__keep">
            {/*
              `label`로 감싸는 이유: 터치 대상 44px(§4.8)을 **칸이** 맡고 네모 자체는
              보통 크기로 둔다. 전에는 `input`에 직접 44px를 걸어(`global.css`)
              모바일에서 네모가 글자보다 커 보였다 — `label`을 누르면 안의 입력이
              토글되므로 탭 영역은 그대로다 (Q-87).
            */}
            <label className="license-table__hit">
              <input
                type="checkbox"
                checked={isAllSelected}
                onChange={onToggleAll}
                aria-label="전체 선택"
                disabled={selectableRows.length === 0}
              />
              <span className="data-table__keep-text">전체 선택</span>
            </label>
          </th>
          <th role="columnheader" scope="col">
            성명
          </th>
          <th role="columnheader" scope="col">
            이메일
          </th>
          <th role="columnheader" scope="col">
            본부
          </th>
          <th role="columnheader" scope="col">
            부서
          </th>
          {showLeftAt && (
            <th role="columnheader" scope="col" className="license-table__date">
              퇴사일
            </th>
          )}
          {showGrantInfo && (
            <th role="columnheader" scope="col" className="license-table__date">
              입사월
            </th>
          )}
          {showGrantInfo && (
            <th role="columnheader" scope="col">
              보유 구독
            </th>
          )}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => {
          const canSelect = isSelectable(row);
          return (
            <tr
              role="row"
              key={row.email}
              className={canSelect ? undefined : 'license-table__row--locked'}
            >
              <td role="cell" data-label="선택" className="license-table__check">
                <label className="license-table__hit">
                  <input
                    type="checkbox"
                    checked={selected.has(row.email)}
                    onChange={() => onToggle(row.email)}
                    disabled={!canSelect}
                    aria-label={`${row.name} 선택`}
                  />
                </label>
              </td>
              <th role="rowheader" scope="row">
                {row.name}
                {!canSelect && (
                  <span className="license-table__note" title="API로 해지할 수 없는 역할입니다">
                    {row.role} · 콘솔에서 처리
                  </span>
                )}
              </th>
              <td role="cell" data-label="이메일" className="license-table__email">
                {row.email}
              </td>
              <td role="cell" data-label="본부">
                {row.division}
              </td>
              <td role="cell" data-label="부서">
                {row.department}
              </td>
              {showLeftAt && (
                <td role="cell" data-label="퇴사일" className="license-table__date">
                  {row.leftAt === '' ? '—' : (row.leftAt ?? '—')}
                </td>
              )}
              {showGrantInfo && (
                <td role="cell" data-label="입사월" className="license-table__date">
                  {row.joinedAt === '' ? '—' : (row.joinedAt ?? '—')}
                </td>
              )}
              {showGrantInfo && (
                <td role="cell" data-label="보유 구독">
                  {renderSeats(row)}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 보유 구독 칸 — **비어 있다는 사실 자체가 신호다** (Q-86).
 *
 * 아무 구독도 없으면 `없음`이라고 **적는다.** `—`로 두면 "값을 모른다"로 읽히는데,
 * 여기서는 "아직 아무것도 안 받았다" = 찾던 신규 입사자라는 뜻이다 (§9.8).
 * 명부에 Claude Ent 칸이 적혀 있는 사람은 **어긋남**이라 따로 표시한다.
 * @param row 부여 대상 한 명
 * @returns 보유 구독 표기
 */
function renderSeats(row: LicenseCandidate) {
  if (row.hasRosterSeat === true) {
    return <span className="license-table__tag license-table__tag--drift">명부에 좌석 있음</span>;
  }
  const seats = row.otherSeats ?? [];
  if (seats.length === 0) {
    return <span className="license-table__tag license-table__tag--new">없음</span>;
  }
  return seats.join(' · ');
}

/** API로 해지할 수 없는 역할. 문서상 `DELETE /users/{id}`가 400을 돌려준다. */
const LOCKED_ROLES = new Set(['owner', 'primary_owner', 'membership_admin']);

/**
 * 체크할 수 있는 행인지.
 * @param row 대상 한 명
 * @returns 체크 가능하면 true
 */
function isSelectable(row: LicenseCandidate): boolean {
  return row.role === undefined || !LOCKED_ROLES.has(row.role);
}
