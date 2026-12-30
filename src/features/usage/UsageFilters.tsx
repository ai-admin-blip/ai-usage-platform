import { EMPTY_PERSON_FILTER, type PersonFilter } from '../../lib/person-filter';
import './usage-analysis.css';

/** `UsageFilters`의 입력. */
type UsageFiltersProps = {
  /** 현재 필터 */
  readonly filter: PersonFilter;
  /** 맞춤한도를 쓰는 탭인지. 아니면 검토 필요 필터를 숨긴다 */
  readonly hasCustomLimit: boolean;
  /** 선택 가능한 본부 */
  readonly divisions: readonly string[];
  /** 선택 가능한 부서 (선택된 본부 기준) */
  readonly departments: readonly string[];
  /** 필터가 바뀔 때 호출 */
  readonly onChange: (filter: PersonFilter) => void;
};

/**
 * 사용량 분석의 필터 줄 — 본부·부서 드롭다운 + 이름/이메일 검색.
 *
 * 조작 요소를 표 위 **한 줄**에 모은다(dataviz 가이드 — 필터를 표 안에 섞지 않는다).
 *
 * 본부를 바꾸면 부서 선택을 **함께 비우는** 이유: 다른 본부의 부서가 남아 있으면
 * 결과가 0건이 되는데, 사용자는 그것을 "데이터가 없다"로 읽는다. 실제로는 고를 수 없는
 * 조합이 걸려 있는 것이다.
 * @param props 컴포넌트 입력
 * @param props.filter 현재 필터
 * @param props.divisions 선택 가능한 본부
 * @param props.departments 선택 가능한 부서
 * @param props.hasCustomLimit 맞춤한도를 쓰는 탭인지
 * @param props.onChange 필터 변경 콜백
 * @returns 필터 줄 엘리먼트
 */
export function UsageFilters({
  filter,
  divisions,
  departments,
  hasCustomLimit,
  onChange,
}: UsageFiltersProps) {
  return (
    <div className="usage-filters no-print">
      <label className="usage-filters__field" htmlFor="usage-division">
        <span className="usage-filters__label">본부</span>
        <select
          id="usage-division"
          value={filter.division}
          onChange={(event) =>
            onChange({ ...filter, division: event.target.value, department: '' })
          }
        >
          <option value="">전체</option>
          {divisions.map((division) => (
            <option key={division} value={division}>
              {division}
            </option>
          ))}
        </select>
      </label>

      <label className="usage-filters__field" htmlFor="usage-department">
        <span className="usage-filters__label">부서</span>
        <select
          id="usage-department"
          value={filter.department}
          onChange={(event) => onChange({ ...filter, department: event.target.value })}
        >
          <option value="">전체</option>
          {departments.map((department) => (
            <option key={department} value={department}>
              {department}
            </option>
          ))}
        </select>
      </label>

      <label className="usage-filters__field usage-filters__field--search" htmlFor="usage-search">
        <span className="usage-filters__label">이름 · 이메일 검색</span>
        <input
          id="usage-search"
          type="search"
          placeholder="예: 김웅지 또는 kim@thesmc.co.kr"
          value={filter.query}
          onChange={(event) => onChange({ ...filter, query: event.target.value })}
        />
      </label>

      {/*
        검토 필요(80% 이상) 필터. 맞춤한도를 쓰는 탭에서만 보인다 — 선결제 구독은 한도가
        없어 전원이 걸러져 **빈 표**가 되고, 사용자는 필터가 고장난 줄 안다 (Q-43).
      */}
      {hasCustomLimit && (
        <label className="usage-filters__field usage-filters__field--toggle" htmlFor="usage-review">
          <span className="usage-filters__label">검토 필요</span>
          <span className="usage-filters__checkbox">
            <input
              id="usage-review"
              type="checkbox"
              checked={filter.onlyReview}
              onChange={(event) => onChange({ ...filter, onlyReview: event.target.checked })}
            />
            <span>80% 이상만</span>
          </span>
        </label>
      )}

      {/*
        기본은 **보여주기**다. 선결제 구독은 안 써도 좌석 요금이 나가므로 그 행을 빼면
        표 합계가 대시보드 총액과 어긋난다. 숨기기는 "돈 내고 안 쓰는 좌석"을 솎아낼 때 쓴다.
      */}
      <label className="usage-filters__field usage-filters__field--toggle" htmlFor="usage-unused">
        <span className="usage-filters__label">미사용 좌석</span>
        <span className="usage-filters__checkbox">
          <input
            id="usage-unused"
            type="checkbox"
            checked={filter.hideUnused}
            onChange={(event) => onChange({ ...filter, hideUnused: event.target.checked })}
          />
          <span>숨기기</span>
        </span>
      </label>

      {/*
        퇴사자 포함 (Q-110). 기본은 **가리기**다 — 조치할 수 없는 행이기 때문이다 (Q-60).
        그래도 켤 수 있게 두는 이유: 과거 달에는 그 사람의 로우데이터가 **실제로 있어**,
        가린 채로 두면 이름으로 검색해도 안 나와 기록이 없는 것처럼 보인다.
        탭과 무관하게 **항상 보인다** — 어느 구독에서든 그 달에 퇴사자가 있을 수 있다.
      */}
      <label className="usage-filters__field usage-filters__field--toggle" htmlFor="usage-resigned">
        <span className="usage-filters__label">퇴사자</span>
        <span className="usage-filters__checkbox">
          <input
            id="usage-resigned"
            type="checkbox"
            checked={filter.includeResigned}
            onChange={(event) => onChange({ ...filter, includeResigned: event.target.checked })}
          />
          <span>포함</span>
        </span>
      </label>

      {(filter.division !== '' ||
        filter.department !== '' ||
        filter.query !== '' ||
        filter.hideUnused ||
        filter.includeResigned ||
        filter.onlyReview) && (
        <button
          className="usage-filters__reset"
          type="button"
          onClick={() => onChange(EMPTY_PERSON_FILTER)}
        >
          필터 초기화
        </button>
      )}
    </div>
  );
}
