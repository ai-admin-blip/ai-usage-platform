import type { ChangeDisplay } from '../lib/format';
import './stat-tile.css';

/** 상태 강조. 색만으로 의미를 전달하지 않으려고 기호·레이블을 함께 쓴다. */
export type StatTone = 'neutral' | 'warning' | 'critical';

/** `StatTile`의 입력. */
type StatTileProps = {
  /** 지표 이름 */
  readonly label: string;
  /** 주 수치 (이미 포맷된 문자열) */
  readonly value: string;
  /*
   * 선택 속성에 `| undefined`를 명시하는 이유: `exactOptionalPropertyTypes: true`에서는
   * "속성을 생략하는 것"과 "undefined를 넘기는 것"이 다르게 취급된다.
   * 호출 측이 `값이 없으면 undefined`를 계산해 넘기므로 받는 쪽도 그것을 허용해야 한다.
   */
  /** 보조 수치 (원화 환산, 분모 등) */
  readonly secondary?: string | undefined;
  /** 전기간 대비 증감 */
  readonly change?: ChangeDisplay | undefined;
  /** 상태 강조 */
  readonly tone?: StatTone | undefined;
  /** 수치의 의미를 보충하는 한 줄 */
  readonly hint?: string | undefined;
};

/** 증감 방향별 기호. 색각 이상에서도 읽히도록 색과 함께 기호를 둔다. */
const CHANGE_SYMBOL: Record<ChangeDisplay['direction'], string> = {
  up: '▲',
  down: '▼',
  none: '',
};

/**
 * KPI 카드 (스탯 타일).
 *
 * 차트가 아니라 타일인 이유: 값 하나(+증감)는 **막대 하나짜리 차트보다 숫자로 읽는 편**이
 * 빠르다 (dataviz 가이드 — "Is it even a chart?").
 *
 * 값을 이미 포맷된 문자열로 받는 이유: 포맷 규칙이 `src/lib/format.ts`에 모여 있어야
 * "계산 불가(`null`)"가 화면마다 다르게 표시되는 일이 없다. 타일은 숫자를 해석하지 않는다.
 * @param props 컴포넌트 입력
 * @param props.label 지표 이름
 * @param props.value 주 수치 (포맷된 문자열)
 * @param props.secondary 보조 수치
 * @param props.change 전기간 대비 증감
 * @param props.tone 상태 강조
 * @param props.hint 수치를 보충하는 한 줄
 * @returns KPI 카드 엘리먼트
 */
export function StatTile({
  label,
  value,
  secondary,
  change,
  tone = 'neutral',
  hint,
}: StatTileProps) {
  return (
    <article className={`stat-tile stat-tile--${tone}`}>
      <p className="stat-tile__label">{label}</p>
      <p className="stat-tile__value">{value}</p>

      {(secondary !== undefined || change !== undefined) && (
        <p className="stat-tile__meta">
          {secondary !== undefined && <span className="stat-tile__secondary">{secondary}</span>}
          {change !== undefined && (
            <span className={`stat-tile__change stat-tile__change--${change.direction}`}>
              {/* 기호를 숨기지 않고 레이블에 포함시켜, 색을 못 보는 경우에도 방향이 읽히게 한다. */}
              <span aria-hidden="true">{CHANGE_SYMBOL[change.direction]}</span>
              {change.text}
            </span>
          )}
        </p>
      )}

      {hint !== undefined && <p className="stat-tile__hint">{hint}</p>}
    </article>
  );
}
