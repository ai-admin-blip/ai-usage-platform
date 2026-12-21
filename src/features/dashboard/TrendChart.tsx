import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMonthLabel, formatMonthTick } from '../../lib/format';
import type { TrendPoint } from '../../types/usage';
import { useCurrency } from '../currency/use-currency';
import './trend-chart.css';

/** `TrendChart`의 입력. */
type TrendChartProps = {
  /** 월 오름차순 추이 */
  readonly points: readonly TrendPoint[];
};

/**
 * 차트에서 쓰는 색을 CSS 변수에서 읽는다.
 *
 * recharts는 SVG 속성으로 색을 받기 때문에 CSS 변수를 직접 넘길 수 없는 속성이 있다.
 * 하드코딩하면 다크 모드에서 **자동 반전이 아니라 같은 램프에서 다시 고른 값**(가이드 요구사항)을
 * 쓸 수 없으므로, 실제 적용된 값을 런타임에 읽어 쓴다.
 * @param name CSS 변수 이름
 * @param fallback 변수를 읽지 못했을 때 쓸 값
 * @returns 색 문자열
 */
function readCssColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

/**
 * 툴팁 항목에서 요청수를 안전하게 꺼낸다.
 *
 * 단계마다 좁히는 이유: recharts가 넘기는 항목의 형태를 타입으로 보장받을 수 없다.
 * 캐스팅 한 번으로 끝내면 구조가 바뀌었을 때 `undefined.toLocaleString`으로 터진다.
 * @param item 툴팁 항목
 * @returns 요청수. 읽을 수 없으면 0
 */
function readRequests(item: unknown): number {
  if (typeof item !== 'object' || item === null) return 0;

  const payload: unknown = (item as { payload?: unknown }).payload;
  if (typeof payload !== 'object' || payload === null) return 0;

  const requests: unknown = (payload as { requests?: unknown }).requests;
  return typeof requests === 'number' ? requests : 0;
}

/**
 * 월별 비용 추이 라인 차트.
 *
 * **계열이 하나라 범례를 두지 않는다.** 제목이 그 계열의 이름을 맡는다 (dataviz 가이드).
 * 점마다 값을 찍지 않고 **툴팁**으로 읽게 한다 — 모든 점에 숫자를 쓰면 선이 가려진다.
 *
 * 축을 하나만 쓴다. 금액과 요청수를 한 차트에 두면 두 개의 y축이 필요해지는데,
 * 이중 축은 가이드가 가장 강하게 금지하는 형태다(눈금을 어떻게 잡느냐로 결론이 바뀐다).
 * 요청수는 툴팁에만 보조로 담는다.
 * @param props 컴포넌트 입력
 * @param props.points 월 오름차순 추이
 * @returns 라인 차트 엘리먼트
 */
export function TrendChart({ points }: TrendChartProps) {
  const { formatMoney } = useCurrency();
  const seriesColor = readCssColor('--viz-series-1', '#257de0');
  const gridColor = readCssColor('--viz-grid', '#e7e7e7');
  const axisColor = readCssColor('--viz-axis', '#c2c2c2');
  const inkColor = readCssColor('--viz-ink', '#666666');

  const data = points.map((point) => ({ ...point }));

  return (
    <div className="trend-chart">
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          {/* 격자는 가로만. 세로선까지 그리면 데이터보다 격자가 먼저 보인다. */}
          <CartesianGrid stroke={gridColor} strokeDasharray="0" vertical={false} />
          <XAxis
            dataKey="month"
            tickFormatter={formatMonthTick}
            tick={{ fill: inkColor, fontSize: 12 }}
            stroke={axisColor}
            tickLine={false}
          />
          <YAxis
            tickFormatter={(value: number) => formatMoney(value, { compact: true })}
            tick={{ fill: inkColor, fontSize: 12 }}
            stroke={axisColor}
            tickLine={false}
            width={72}
          />
          <Tooltip
            cursor={{ stroke: axisColor, strokeWidth: 1 }}
            /*
             * 인자를 `unknown`으로 받는 이유: recharts v3의 포매터 시그니처는 `ReactNode`·
             * `ValueType` 같은 넓은 타입을 넘긴다. 좁은 타입으로 선언하면 대입이 거부되고,
             * `any`로 받으면 규칙 위반이다. `unknown`은 어떤 값이든 받을 수 있어 대입이 되고,
             * 안에서 좁혀 쓰면 타입 안전성도 지켜진다.
             */
            labelFormatter={(label: unknown) =>
              formatMonthLabel(typeof label === 'string' ? label : '')
            }
            formatter={(value: unknown, _name: unknown, item: unknown) => [
              `${formatMoney(typeof value === 'number' ? value : null)} · 요청 ${readRequests(
                item,
              ).toLocaleString('ko-KR')}건`,
              '사용액',
            ]}
            contentStyle={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.8125rem',
            }}
            labelStyle={{ color: 'var(--color-text)', fontWeight: 600 }}
          />
          <Line
            type="monotone"
            dataKey="spendUsd"
            stroke={seriesColor}
            strokeWidth={2}
            /* 점을 8px 이상으로 두어 손가락으로도 집을 수 있게 한다. */
            dot={{ r: 4, fill: seriesColor, strokeWidth: 0 }}
            activeDot={{ r: 6 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>

      {/* 색·차트를 못 읽는 경우를 위한 표 대체. 스크린 리더도 이쪽을 읽는다. */}
      <details className="trend-chart__table">
        <summary>표로 보기</summary>
        <table role="table" className="data-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                월
              </th>
              <th role="columnheader" scope="col">
                사용액
              </th>
              <th role="columnheader" scope="col">
                요청수
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {points.map((point) => (
              <tr role="row" key={point.month}>
                <th role="rowheader" scope="row">
                  {formatMonthLabel(point.month)}
                </th>
                <td role="cell" data-label="사용액">
                  {formatMoney(point.spendUsd)}
                </td>
                <td role="cell" data-label="요청수">
                  {point.requests.toLocaleString('ko-KR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
