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
 * @param props.caption 표 설명
 * @returns 대상 표
 */
export function LicenseTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  showLeftAt,
  caption,
}: LicenseTableProps) {
  const selectableRows = rows.filter((row) => isSelectable(row));
  const isAllSelected =
    selectableRows.length > 0 && selectableRows.every((row) => selected.has(row.email));

  return (
    <table className="license-table">
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className="license-table__check">
            <input
              type="checkbox"
              checked={isAllSelected}
              onChange={onToggleAll}
              aria-label="전체 선택"
              disabled={selectableRows.length === 0}
            />
          </th>
          <th scope="col">성명</th>
          <th scope="col">이메일</th>
          <th scope="col">본부</th>
          <th scope="col">부서</th>
          {showLeftAt && <th scope="col">퇴사일</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const canSelect = isSelectable(row);
          return (
            <tr key={row.email} className={canSelect ? undefined : 'license-table__row--locked'}>
              <td className="license-table__check">
                <input
                  type="checkbox"
                  checked={selected.has(row.email)}
                  onChange={() => onToggle(row.email)}
                  disabled={!canSelect}
                  aria-label={`${row.name} 선택`}
                />
              </td>
              <th scope="row">
                {row.name}
                {!canSelect && (
                  <span className="license-table__note" title="API로 해지할 수 없는 역할입니다">
                    {row.role} · 콘솔에서 처리
                  </span>
                )}
              </th>
              <td className="license-table__email">{row.email}</td>
              <td>{row.division}</td>
              <td>{row.department}</td>
              {showLeftAt && <td>{row.leftAt === '' ? '—' : (row.leftAt ?? '—')}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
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
