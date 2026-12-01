import { formatMonthLabel } from '../../lib/format';
import { monthRange, previousMonth } from '../../lib/usage-metrics';
import './dashboard.css';

/** `MonthPicker`의 입력. */
type MonthPickerProps = {
  /** 현재 선택된 월 `YYYY-MM` */
  readonly value: string;
  /**
   * 선택지의 **가장 최근 월**. 선택값과 무관하게 고정돼야 한다.
   *
   * 이것을 `value`에서 거슬러 만들면 월을 고를 때마다 목록이 그 선택값 기준으로 다시 만들어져
   * **더 최근 달이 목록에서 사라진다**(뒤로만 갈 수 있게 된다). 실제로 그렇게 짰다가 고쳤다.
   */
  readonly latestMonth: string;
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
 * @param props.latestMonth 선택지의 가장 최근 월 (선택값과 무관하게 고정)
 * @param props.onChange 선택 변경 콜백
 * @param props.monthCount 선택지 개월 수
 * @returns 월 선택 엘리먼트
 */
export function MonthPicker({ value, latestMonth, onChange, monthCount = 12 }: MonthPickerProps) {
  // **고정된 최신 월**을 기준으로 과거 N개월을 만든다. 선택값을 기준으로 만들면 목록이
  // 선택할 때마다 밀려 더 최근 달이 사라진다. 미래 달은 넣지 않는다 — 고를 이유가 없다.
  let oldest = latestMonth;
  for (let step = 1; step < monthCount; step += 1) oldest = previousMonth(oldest);

  const months = monthRange(oldest, latestMonth).reverse();

  // 선택값이 목록 밖이면 `<select>`가 빈 칸으로 보인다. 그 경우 선택값을 앞에 끼워 넣어
  // "무엇이 선택돼 있는지"가 항상 보이게 한다.
  if (!months.includes(value)) months.unshift(value);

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
