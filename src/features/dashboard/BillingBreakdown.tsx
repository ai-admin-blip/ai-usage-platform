import { useCurrency } from '../currency/use-currency';
import { NOT_AVAILABLE } from '../../lib/format';
import type { BillingRow } from '../../types/usage';
import './dashboard.css';

/** `BillingBreakdown`의 입력. */
type BillingBreakdownProps = {
  /** 구독별 실청구 (선택된 탭으로 걸러진 것) */
  readonly rows: readonly BillingRow[];
  /** 합계. 한 줄이라도 모르면 null */
  readonly totalUsd: number | null;
};

/**
 * 구독별 **실청구** 내역 (Q-44).
 *
 * API 집계와 나란히 두지 않고 **따로 보여주는** 이유: Q-9대로 실청구는 표시 전용이고
 * 한도 대비율·배분·비중 어떤 계산에도 쓰지 않는다. 같은 막대에 섞으면 둘 중 어느 쪽이
 * 계산에 쓰이는지 화면에서 구분되지 않는다.
 *
 * 환산한 값에 `환산` 표시를 붙이는 이유: 시트에는 원화만 적혀 있고 USD는 비어 있다.
 * 환산값을 청구서 금액처럼 보여주면, 환율이 바뀐 뒤 같은 달을 다시 열었을 때 숫자가
 * 달라져 "청구액이 바뀐" 것으로 읽힌다.
 * @param props 컴포넌트 입력
 * @param props.rows 구독별 실청구
 * @param props.totalUsd 합계
 * @returns 실청구 표
 */
export function BillingBreakdown({ rows, totalUsd }: BillingBreakdownProps) {
  const { formatMoney, currency } = useCurrency();
  // 선택된 통화 쪽이 환산값인지 본다. USD 보기면 `isUsdDerived`를 봐야 한다.
  const derivedKey = currency === 'USD' ? 'isUsdDerived' : 'isKrwDerived';

  return (
    <table role="table" className="data-table billing-table">
      <caption className="visually-hidden">구독별 실청구 금액</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            구독
          </th>
          <th role="columnheader" scope="col" className="billing-table__num">
            실청구
          </th>
          <th role="columnheader" scope="col">
            비고
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => (
          <tr role="row" key={row.subscriptionKey}>
            <th role="rowheader" scope="row">
              {row.label}
            </th>
            <td role="cell" data-label="실청구" className="billing-table__num">
              {formatMoney(row.billedUsd)}
              {row[derivedKey] && (
                <span className="billing-table__derived" title="청구서 금액이 아니라 환산값입니다">
                  환산
                </span>
              )}
            </td>
            <td role="cell" data-label="비고" className="billing-table__note">
              {row.note === '' ? NOT_AVAILABLE : row.note}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row">
          <th role="rowheader" scope="row">
            합계
          </th>
          <td role="cell" data-label="실청구" className="billing-table__num">
            {formatMoney(totalUsd)}
          </td>
          <td role="cell" />
        </tr>
      </tfoot>
    </table>
  );
}
