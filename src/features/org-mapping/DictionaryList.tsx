import { formatCount } from '../../lib/format';
import type { DictionaryRow, MappingKind } from '../../types/org-mapping';
import './org-mapping.css';

/** `DictionaryList`의 입력. */
type DictionaryListProps = {
  /** 사전 전체 */
  readonly rows: readonly DictionaryRow[];
  /** 본부별 인원 (`byDivision`) */
  readonly headcountByDivision: Readonly<Record<string, number>>;
  /** `시트_내보내기`에 없는 본부 */
  readonly missingInExportMap: readonly string[];
  /** 처리 중이면 버튼을 막는다 */
  readonly isWorking: boolean;
  /** 별칭·부서 제거 */
  readonly onRemoveMapping: (division: string, value: string, kind: MappingKind) => void;
  /** 본부 삭제 요청 (확인 단계로 넘어간다) */
  readonly onRemoveDivision: (division: string) => void;
};

/**
 * 공식 본부 사전.
 *
 * 본부마다 **인원수를 함께** 보여주는 이유: 0명인 본부는 사전에는 있지만 명부에 아무도
 * 없다는 뜻이다. 오타로 만든 본부이거나 조직이 사라진 경우라, 지워도 되는지 판단하려면
 * 그 숫자가 필요하다.
 *
 * `시트_내보내기`에 없는 본부에 표시를 다는 이유: 거기 없는 본부의 인원은 내보내기에서
 * **조용히 누락된다**(§9.4). 사전에 있다고 끝이 아니다.
 * @param props 컴포넌트 입력
 * @param props.rows 사전 전체
 * @param props.headcountByDivision 본부별 인원
 * @param props.missingInExportMap 내보내기에 없는 본부
 * @param props.isWorking 처리 중 여부
 * @param props.onRemoveMapping 매핑 제거 콜백
 * @param props.onRemoveDivision 본부 삭제 콜백
 * @returns 사전 목록
 */
export function DictionaryList({
  rows,
  headcountByDivision,
  missingInExportMap,
  isWorking,
  onRemoveMapping,
  onRemoveDivision,
}: DictionaryListProps) {
  const missing = new Set(missingInExportMap);

  return (
    <ul className="org-dict">
      {rows.map((row) => {
        const headcount = headcountByDivision[row.division] ?? 0;

        return (
          <li className="org-dict__item" key={row.division}>
            <div className="org-dict__head">
              <h3 className="org-dict__name">
                {row.division}
                <span className="org-dict__count">{formatCount(headcount, '명')}</span>
                {missing.has(row.division) && (
                  <span
                    className="org-dict__warn"
                    title="`시트_내보내기`에 없어 내보내기에서 누락됩니다"
                  >
                    내보내기 누락
                  </span>
                )}
              </h3>
              <button
                type="button"
                className="org-dict__danger"
                disabled={isWorking}
                onClick={() => onRemoveDivision(row.division)}
              >
                본부 삭제
              </button>
            </div>

            <Chips
              label="별칭"
              values={row.aliases}
              isWorking={isWorking}
              onRemove={(value) => onRemoveMapping(row.division, value, 'alias')}
            />
            <Chips
              label="부서"
              values={row.departments}
              isWorking={isWorking}
              onRemove={(value) => onRemoveMapping(row.division, value, 'department')}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** `Chips`의 입력. */
type ChipsProps = {
  /** 묶음 이름 */
  readonly label: string;
  /** 값 목록 */
  readonly values: readonly string[];
  /** 처리 중이면 버튼을 막는다 */
  readonly isWorking: boolean;
  /** 제거 콜백 */
  readonly onRemove: (value: string) => void;
};

/**
 * 값 묶음을 칩으로 보여주고 하나씩 지울 수 있게 한다.
 *
 * 비어 있어도 **줄을 남기는** 이유: 별칭이 0개인지, 별칭 줄 자체가 없는 건지 구분돼야
 * "여기 추가할 수 있다"가 읽힌다.
 * @param props 컴포넌트 입력
 * @param props.label 묶음 이름
 * @param props.values 값 목록
 * @param props.isWorking 처리 중 여부
 * @param props.onRemove 제거 콜백
 * @returns 칩 묶음
 */
function Chips({ label, values, isWorking, onRemove }: ChipsProps) {
  return (
    <div className="org-dict__row">
      <span className="org-dict__label">{label}</span>
      {values.length === 0 ? (
        <span className="org-dict__empty">없음</span>
      ) : (
        <ul className="org-dict__chips">
          {values.map((value) => (
            <li key={value} className="org-dict__chip">
              {value}
              <button
                type="button"
                aria-label={`${value} 제거`}
                disabled={isWorking}
                onClick={() => onRemove(value)}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
