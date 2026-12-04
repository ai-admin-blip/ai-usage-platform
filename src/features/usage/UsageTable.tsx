import {
  calculateProductShares,
  PRODUCT_COLUMN_DEFS,
  summarizePeople,
} from '../../lib/person-filter';
import { formatChange, formatCount, formatPercent, NOT_AVAILABLE } from '../../lib/format';
import { useCurrency } from '../currency/use-currency';
import { calculateLimitUsage, comparePeriods } from '../../lib/usage-metrics';
import type { SortKey, SortState } from '../../lib/person-sort';
import type { PersonUsage } from '../../types/usage';
import { SortableHeader } from './SortableHeader';
import './usage-analysis.css';

/** `UsageTable`의 입력. */
type UsageTableProps = {
  /** 표시할 행 (호출 측이 정렬해 넘긴다) */
  readonly people: readonly PersonUsage[];
  /** 구독키 → 표시 이름 */
  readonly subscriptionLabels: ReadonlyMap<string, string>;
  /** 현재 정렬 상태 */
  readonly sort: SortState;
  /** 머리글을 눌렀을 때 호출 */
  readonly onSort: (key: SortKey) => void;
  /**
   * 맞춤한도를 쓰는 구독인지.
   *
   * `false`면 `맞춤한도`·`한도대비` 두 열을 **아예 그리지 않는다.** 선결제 구독은 좌석
   * 요금이 곧 금액이라 한도가 없고, 열을 남기면 전 행이 `—`로 채워져 자리만 차지한다.
   */
  readonly hasCustomLimit: boolean;
};

/**
 * 한도 값을 `calculateLimitUsage`가 받는 형태로 바꾼다.
 *
 * `null`을 `unassigned`로 보내는 이유: 서버에서 `null`은 "한도 없음"이 아니라
 * **알 수 없음**이다(무제한·좌석 미배정·등급 미상). 0으로 바꾸면 전원이 초과로 보인다.
 * @param limitUsd 서버가 준 한도
 * @returns 한도 값
 */
function toSpendLimit(limitUsd: number | null) {
  if (limitUsd === null) return { kind: 'unassigned' } as const;
  if (limitUsd === 0) return { kind: 'zero' } as const;
  return { kind: 'amount', limitUsd } as const;
}

/**
 * 비중에 따라 칸 배경 농도를 정한다.
 *
 * 색조는 하나(계열색)만 쓰고 **투명도로 농도**를 만든다. 비중별로 다른 색을 쓰면
 * 범주형 팔레트가 되어 색각 이상에서 인접 단계가 구분되지 않는다(dataviz 가이드).
 * 숫자를 칸에 함께 찍으므로 색은 보조일 뿐이다.
 * @param share 비중. null이면 농도 없음
 * @returns 인라인 스타일
 */
function toHeatStyle(share: number | null): { backgroundColor?: string } {
  if (share === null || share <= 0) return {};
  // 0.08~0.72 범위로 눌러 둔다. 1.0까지 쓰면 짙은 칸의 숫자가 읽히지 않는다.
  const alpha = Math.min(0.72, 0.08 + share * 0.64);
  return {
    backgroundColor: `color-mix(in srgb, var(--viz-series-1) ${alpha * 100}%, transparent)`,
  };
}

/**
 * 개인별 사용량 표.
 *
 * 열이 13개라 좁은 화면에서도 **카드로 접지 않고 가로 스크롤**을 쓴다
 * (CLAUDE.md 4.8의 예외 조항 — 10열 이상 상세 표). 대신 첫 두 열(부서·이름)을 고정해
 * 가로로 밀어도 누구의 행인지 잃지 않게 한다.
 * @param props 컴포넌트 입력
 * @param props.people 표시할 행
 * @param props.subscriptionLabels 구독키 → 표시 이름
 * @param props.sort 현재 정렬 상태
 * @param props.onSort 머리글 클릭 콜백
 * @param props.hasCustomLimit 맞춤한도 열을 그릴지
 * @returns 표 엘리먼트
 */
export function UsageTable({
  people,
  subscriptionLabels,
  sort,
  onSort,
  hasCustomLimit,
}: UsageTableProps) {
  const { formatMoney } = useCurrency();
  const totals = summarizePeople(people);
  // 합계 행의 colSpan은 열을 숨기면 같이 줄어야 한다. 안 줄이면 합계가 한 칸씩 밀린다.
  const noteSpan = hasCustomLimit ? 3 : 2;
  const tailSpan = (hasCustomLimit ? 2 : 1) + PRODUCT_COLUMN_DEFS.length;

  return (
    <div className="usage-table__scroll">
      <table className="usage-table">
        <caption className="visually-hidden">
          개인별 AI 사용량. 머리글을 눌러 정렬할 수 있습니다.
        </caption>
        <thead>
          <tr>
            <SortableHeader
              sortKey="department"
              sort={sort}
              onSort={onSort}
              label="부서"
              stickyClass="usage-table__sticky usage-table__sticky--first"
            />
            <SortableHeader
              sortKey="name"
              sort={sort}
              onSort={onSort}
              label="이름"
              stickyClass="usage-table__sticky usage-table__sticky--second"
            />
            <SortableHeader sortKey="position" sort={sort} onSort={onSort} label="직급" />
            <SortableHeader sortKey="subscriptionKey" sort={sort} onSort={onSort} label="사용 AI" />
            {hasCustomLimit && (
              <SortableHeader
                sortKey="limitUsd"
                sort={sort}
                onSort={onSort}
                label="맞춤한도"
                isNumeric
              />
            )}
            <SortableHeader
              sortKey="spendUsd"
              sort={sort}
              onSort={onSort}
              label="사용금액"
              isNumeric
            />
            {hasCustomLimit && (
              <SortableHeader
                sortKey="limitRatio"
                sort={sort}
                onSort={onSort}
                label="한도대비"
                isNumeric
              />
            )}
            <SortableHeader
              sortKey="changeRatio"
              sort={sort}
              onSort={onSort}
              label="전월대비"
              isNumeric
            />
            {/* 제품 비중은 정렬 대상에서 뺐다 — 열이 5개라 머리글이 비좁고, 비중으로
                사람을 찾는 일은 없다. 필요해지면 정렬 기준에 추가하면 된다. */}
            {PRODUCT_COLUMN_DEFS.map((column) => (
              <th scope="col" className="usage-table__num" key={column.key}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {people.map((person) => {
            const usage = calculateLimitUsage(person.spendUsd, toSpendLimit(person.limitUsd));
            const change = comparePeriods(person.spendUsd, person.previousSpendUsd ?? 0);
            const changeDisplay = formatChange(change.changeRatio);
            const shares = calculateProductShares(person.products);

            return (
              <tr key={`${person.subscriptionKey}:${person.email}`}>
                <th scope="row" className="usage-table__sticky usage-table__sticky--first">
                  {person.department === '' ? NOT_AVAILABLE : person.department}
                </th>
                <td className="usage-table__sticky usage-table__sticky--second">
                  <span className="usage-table__name">{person.name}</span>
                  <span className="usage-table__email">{person.email}</span>
                </td>
                <td>{person.position}</td>
                <td>
                  {subscriptionLabels.get(person.subscriptionKey) ?? person.subscriptionKey}
                  {/*
                    좌석은 있는데 그 달에 안 쓴 행. 선결제는 안 써도 요금이 나가므로
                    행을 지우지 않고 표시만 한다 — 지우면 합계가 총액과 어긋난다.
                  */}
                  {person.isUnused === true && (
                    <span className="usage-table__unused" title="좌석은 있으나 사용 기록이 없음">
                      미사용
                    </span>
                  )}
                </td>
                {hasCustomLimit && (
                  <td className="usage-table__num">
                    {usage.state === 'unassigned' ? '미상' : formatMoney(usage.limitUsd)}
                  </td>
                )}
                <td className="usage-table__num usage-table__spend">
                  {formatMoney(person.spendUsd)}
                </td>
                {hasCustomLimit && (
                  <td className={`usage-table__num usage-table__limit--${usage.state}`}>
                    {/*
                      색만으로 알리지 않는다. 기호를 함께 둔다 (색각 이상·흑백 인쇄).
                      초과(▲)와 검토 필요(△)를 **다른 기호**로 둔 이유: 둘은 해야 할 일이
                      다르다. 초과는 이미 넘은 것이고, 검토 필요는 아직 안 넘었다 (Q-43).
                    */}
                    {usage.state === 'over' && <span aria-hidden="true">▲ </span>}
                    {usage.state === 'review' && <span aria-hidden="true">△ </span>}
                    {usage.ratio === null ? NOT_AVAILABLE : formatPercent(usage.ratio, 0)}
                  </td>
                )}
                <td className={`usage-table__num usage-table__change--${changeDisplay.direction}`}>
                  {changeDisplay.text}
                </td>
                {shares.map((slice) => (
                  <td className="usage-table__num" key={slice.key} style={toHeatStyle(slice.share)}>
                    {slice.share === null ? NOT_AVAILABLE : formatPercent(slice.share, 0)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>

        <tfoot>
          <tr>
            <th scope="row" className="usage-table__sticky usage-table__sticky--first">
              합계
            </th>
            <td className="usage-table__sticky usage-table__sticky--second">
              {formatCount(totals.headcount, '명')}
            </td>
            <td colSpan={noteSpan} className="usage-table__foot-note">
              {/* 행 수와 인원이 다른 이유를 화면에서 알린다 — 한 사람이 구독마다 한 행씩 나온다. */}
              {totals.rowCount !== totals.headcount && `${formatCount(totals.rowCount)}행`}
            </td>
            <td className="usage-table__num usage-table__spend">
              {formatMoney(totals.totalSpendUsd)}
            </td>
            <td colSpan={tailSpan} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
