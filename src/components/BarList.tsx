import './bar-list.css';

/** 바 하나. */
export type BarItem = {
  /** 항목 이름 */
  readonly label: string;
  /** 막대 길이를 정하는 값 */
  readonly value: number;
  /** 값 자리에 찍을 포맷된 문자열 */
  readonly valueText: string;
  /** 비중 등 보조 표기 */
  readonly secondaryText?: string;
  /** 강조 여부 (초과 등). 색과 함께 레이블로도 알린다 */
  readonly isAlert?: boolean;
};

/** `BarList`의 입력. */
type BarListProps = {
  /** 항목 배열. 호출 측이 정렬해 넘긴다 */
  readonly items: readonly BarItem[];
  /** 최대 표시 개수. 넘치면 잘라낸다 */
  readonly maxItems?: number;
};

/**
 * 순위 가로 바 목록.
 *
 * **도넛 대신 이것을 쓰는 이유**: 부분끼리 비교·순위 매기기·근접값 구분은
 * 한 기준선 위의 막대가 조각보다 정확하다 (dataviz 가이드 — "Part-to-whole — which bar").
 * 모델이 6개를 넘으면 도넛은 읽을 수 없다.
 *
 * **단일 색조를 쓴다.** 막대 길이가 이미 크기를 나타내므로 색으로 구분할 이유가 없고,
 * 범주형 팔레트를 쓰면 항목이 늘어날 때 색각 이상에서 구분되지 않는 짝이 생긴다.
 * 항목 식별은 **이름 레이블**이 맡는다.
 * @param props 컴포넌트 입력
 * @param props.items 항목 배열 (정렬된 상태로 전달)
 * @param props.maxItems 최대 표시 개수
 * @returns 바 목록 엘리먼트
 */
export function BarList({ items, maxItems }: BarListProps) {
  const visible = maxItems === undefined ? items : items.slice(0, maxItems);

  // 최댓값 기준으로 길이를 잡는다. 합계 기준으로 잡으면 1위 막대가 늘 짧아 비교가 어렵다.
  const maxValue = visible.reduce((max, item) => Math.max(max, item.value), 0);

  return (
    <ul className="bar-list">
      {visible.map((item) => {
        const widthPercent = maxValue > 0 ? (item.value / maxValue) * 100 : 0;
        return (
          <li className="bar-list__row" key={item.label}>
            <span className="bar-list__label" title={item.label}>
              {item.label}
            </span>

            <span className="bar-list__track">
              <span
                className={item.isAlert === true ? 'bar-list__fill is-alert' : 'bar-list__fill'}
                style={{ width: `${String(widthPercent)}%` }}
              />
            </span>

            <span className="bar-list__value">
              {item.valueText}
              {item.secondaryText !== undefined && (
                <span className="bar-list__secondary">{item.secondaryText}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
