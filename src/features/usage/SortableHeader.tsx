import type { SortKey, SortState } from '../../lib/person-sort';
import './usage-analysis.css';

/** `SortableHeader`의 입력. */
type SortableHeaderProps = {
  /** 이 열의 정렬 기준 */
  readonly sortKey: SortKey;
  /** 현재 정렬 상태 */
  readonly sort: SortState;
  /** 열을 눌렀을 때 호출 */
  readonly onSort: (key: SortKey) => void;
  /** 머리글 문구 */
  readonly label: string;
  /** 숫자 열이면 오른쪽 정렬 */
  readonly isNumeric?: boolean;
  /** 고정 열이면 추가 클래스 */
  readonly stickyClass?: string;
};

/** 방향 기호. 색이 아니라 **글자**로 알려야 색각 이상에서도 읽힌다. */
const DIRECTION_MARK = { asc: '▲', desc: '▼' } as const;

/**
 * 정렬 가능한 표 머리글.
 *
 * `aria-sort`를 쓰는 이유: 스크린 리더가 "오름차순 정렬됨"을 읽어준다. 기호(▲▼)만
 * 두면 보이는 사람에게만 전달된다.
 *
 * 머리글 전체를 버튼으로 두는 이유: 작은 화살표만 누르게 하면 터치에서 맞히기 어렵다
 * (터치 대상 최소 44px — CLAUDE.md 4.8).
 * @param props 컴포넌트 입력
 * @param props.sortKey 이 열의 정렬 기준
 * @param props.sort 현재 정렬 상태
 * @param props.onSort 열 클릭 콜백
 * @param props.label 머리글 문구
 * @param props.isNumeric 숫자 열 여부
 * @param props.stickyClass 고정 열 클래스
 * @returns 머리글 셀
 */
export function SortableHeader({
  sortKey,
  sort,
  onSort,
  label,
  isNumeric = false,
  stickyClass = '',
}: SortableHeaderProps) {
  const isActive = sort.key === sortKey;
  const classes = ['usage-table__head', isNumeric ? 'usage-table__num' : '', stickyClass]
    .filter((name) => name !== '')
    .join(' ');

  return (
    <th scope="col" className={classes} aria-sort={isActive ? `${sort.direction}ending` : 'none'}>
      <button
        type="button"
        className={isActive ? 'usage-table__sort is-active' : 'usage-table__sort'}
        onClick={() => onSort(sortKey)}
      >
        <span>{label}</span>
        {/* 정렬 중이 아닌 열에도 자리를 비워 둬, 누를 때 머리글 폭이 흔들리지 않게 한다. */}
        <span className="usage-table__sort-mark" aria-hidden="true">
          {isActive ? DIRECTION_MARK[sort.direction] : '⇅'}
        </span>
      </button>
    </th>
  );
}
