import { formatMonthLabel } from '../../lib/format';
import { monthRange, previousMonth } from '../../lib/usage-metrics';
import './dashboard.css';

/** `MonthPicker`의 입력. */
type MonthPickerProps = {
  /** 현재 선택된 월 `YYYY-MM` */
  readonly value: string;
  /** 선택이 바뀔 때 호출 */
  readonly onChange: (month: string) => void;
  /** 선택지로 보여줄 개월 수 */
  readonly monthCount?: number;
};

/**
 * 조회 월 선택.
 *
 * `<input type="month">`를 쓰지 않는 이유: 브라우저마다 생김새와 동작이 달라
 * 같은 화면을 보는 사람끼리 조작 방법이 달라진다. 또 **집계되지 않은 달**까지 고를 수 있어
 * "데이터가 없다"는 결과를 사용자가 자주 만나게 된다.
 *
 * 필터는 차트 위 한 줄에 둔다 (dataviz 가이드 — 조작 요소를 차트 안에 섞지 않는다).
 * @param props 컴포넌트 입력
 * @param props.value 현재 선택된 월
 * @param props.onChange 선택 변경 콜백
 * @param props.monthCount 선택지 개월 수
 * @returns 월 선택 엘리먼트
 */
export function MonthPicker({ value, onChange, monthCount = 12 }: MonthPickerProps) {
  // 선택된 달을 기준으로 과거 N개월을 만든다. 미래 달은 넣지 않는다 — 고를 이유가 없다.
  let oldest = value;
  for (let step = 1; step < monthCount; step += 1) oldest = previousMonth(oldest);
  const months = monthRange(oldest, value).reverse();

  return (
    <label className="month-picker" htmlFor="dashboard-month">
      <span className="month-picker__label">조회 월</span>
      <select
        id="dashboard-month"
        className="month-picker__select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {months.map((month) => (
          <option key={month} value={month}>
            {formatMonthLabel(month)}
          </option>
        ))}
      </select>
    </label>
  );
}
