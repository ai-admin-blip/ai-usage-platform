import {
  calculateProductShares,
  PRODUCT_COLUMN_DEFS,
  resolveShareBasis,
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
   * `설정한도` 열을 그릴지.
   *
   * 레지스트리 플래그가 아니라 **데이터로** 정한다 — 한도가 적혀 있는 행이
   * 하나라도 있으면 그린다. 구독을 코드에 박아두면 새 구독이 한도를 갖게 됐을 때
   * 화면만 조용히 비어 보인다.
   */
  readonly showLimit: boolean;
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
 * @param props.showLimit `설정한도` 열을 그릴지
 * @returns 표 엘리먼트
 */
export function UsageTable({
  people,
  subscriptionLabels,
  sort,
  onSort,
  showLimit,
}: UsageTableProps) {
  const { formatMoney } = useCurrency();
  const totals = summarizePeople(people);
  /*
    요청수로 재는 행이 하나라도 있으면 **표 밑에 기준을 적는다.**
    칸에 붙은 점만 보고는 그게 무슨 뜻인지 알 수 없고, 기호를 설명 없이 두면
    해석을 사람에게 떠넘기는 셋이 된다.
  */
  const hasRequestBasis = people.some(
    (person) => resolveShareBasis(person.products, person.productRequests) === 'requests',
  );
  // 합계 행의 colSpan은 열을 숨기면 같이 줄어야 한다. 안 줄이면 합계가 한 칸씩 밀린다.
  const noteSpan = showLimit ? 3 : 2;
  const tailSpan = 1 + PRODUCT_COLUMN_DEFS.length;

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
            {showLimit && (
              <SortableHeader
                sortKey="limitUsd"
                sort={sort}
                onSort={onSort}
                label="설정한도"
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
            const shares = calculateProductShares(person.products, person.productRequests);
            // 같은 표에서 어떤 행은 금액 비율, 어떤 행은 요청수 비율이다.
            // 밝히지 않으면 두 숫자를 같은 뜻으로 읽게 된다.
            const basis = resolveShareBasis(person.products, person.productRequests);

            return (
              <tr key={`${person.subscriptionKey}:${person.email}`}>
                <th scope="row" className="usage-table__sticky usage-table__sticky--first">
                  {person.department === '' ? NOT_AVAILABLE : person.department}
                </th>
                <td className="usage-table__sticky usage-table__sticky--second">
                  <span className="usage-table__name">
                    {person.name}
                    {/*
                      퇴사자는 기본으로 가려져 있고, 「퇴사자 포함」을 켰을 때만 여기 있다
                      (Q-110). 그래도 **행에 표시를 단다** — 섞여 있으면 한도를 올려 주거나
                      라이선스를 챙겨 줄 대상으로 읽힌다. 이미 나간 사람이다.
                    */}
                    {person.isResigned === true && (
                      <span className="usage-table__tag usage-table__tag--resigned">퇴사</span>
                    )}
                    {/*
                      집계 당시에는 명부에 없던 사람. 이름은 서버가 되살렸지만 본부·부서는
                      집계 탭 값 그대로라 `미지정`으로 남는다 (Q-112). 표시하지 않으면
                      명부를 채웠는데도 본부가 안 붙는다고 읽힌다.
                    */}
                    {person.needsRollup === true && (
                      <span
                        className="usage-table__tag usage-table__tag--stale"
                        title="집계 당시 명부에 없던 사람입니다. 재집계하면 본부·부서가 채워집니다."
                      >
                        재집계 필요
                      </span>
                    )}
                  </span>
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
                {showLimit && (
                  <td className="usage-table__num">
                    {/*
                      `미상`과 `무제한`을 나눔다. 둘 다 금액이 `null`이지만
                      **할 일이 다르다** — 미상은 명부를 채워야 하고,
                      무제한은 그대로 두면 된다 (Q-4).
                    */}
                    {person.isUnlimited === true
                      ? '무제한'
                      : usage.state === 'unassigned'
                        ? '미상'
                        : formatMoney(usage.limitUsd)}
                  </td>
                )}
                {/*
                  한도 대비 비율 열은 없앤지만 **기호는 남긴다.** 그렇지 않으면
                  `검토 필요` 필터가 골라낸 행이 **왜 골랐는지 화면에 아무 흔적도 없다** (Q-43).
                  금액 칸에 붙이는 이유: 판정의 대상이 그 사람의 사용금액이기 때문이다.
                  색만으로 알리지 않는다 — 색각 이상·흑백 인쇄에서도 읽히게 기호를 함께 둔다.
                  초과(▲)와 검토 필요(△)를 다른 기호로 둔 이유: 초과는 이미 넘은 것이고
                  검토 필요는 아직 안 넘었다 — 급한 쪽을 골라낼 수 있어야 한다.
                */}
                <td
                  className={`usage-table__num usage-table__spend usage-table__limit--${usage.state}`}
                >
                  {usage.state === 'over' && <span aria-hidden="true">▲ </span>}
                  {usage.state === 'review' && <span aria-hidden="true">△ </span>}
                  {formatMoney(person.spendUsd)}
                </td>
                <td className={`usage-table__num usage-table__change--${changeDisplay.direction}`}>
                  {changeDisplay.text}
                </td>
                {shares.map((slice) => (
                  <td
                    className="usage-table__num"
                    key={slice.key}
                    style={toHeatStyle(slice.share)}
                    title={
                      basis === 'requests'
                        ? `${slice.label} · 요청수 기준 (선결제라 제품별 금액이 없습니다)`
                        : `${slice.label} · 금액 기준`
                    }
                  >
                    {/*
                      요청수로 재었으면 점을 찍는다. 툴팁에만 두면 마우스를 올린 사람만
                      알게 되고, 인쇄하면 기준이 통째로 사라진다.
                    */}
                    {slice.share === null ? NOT_AVAILABLE : formatPercent(slice.share, 0)}
                    {basis === 'requests' && slice.share !== null && (
                      <span className="usage-table__basis" aria-hidden="true">
                        ·
                      </span>
                    )}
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

      {hasRequestBasis && (
        <p className="usage-table__legend" role="note">
          <span aria-hidden="true">· </span>
          점이 붙은 비중은 요청수 기준입니다. 선결제 구독은 좌석 요금이 곧 비용이라 제품별 금액이
          없습니다 — 금액을 비율대로 나누면 청구서에 없는 숫자가 생깁니다.
        </p>
      )}
    </div>
  );
}
