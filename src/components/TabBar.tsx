import './tab-bar.css';

/** 탭 하나. */
export type TabItem = {
  /** 탭 식별자. 빈 문자열은 "전체"를 뜻한다 */
  readonly id: string;
  /** 탭에 표시할 이름 */
  readonly label: string;
};

/** `TabBar`의 입력. */
type TabBarProps = {
  /** 탭 목록 */
  readonly tabs: readonly TabItem[];
  /** 현재 선택된 탭 식별자 */
  readonly activeId: string;
  /** 탭 선택 시 호출 */
  readonly onSelect: (id: string) => void;
  /** 스크린 리더용 그룹 이름 */
  readonly label: string;
};

/**
 * 가로 탭 막대. 도메인 지식이 없는 범용 UI다.
 *
 * `role="tablist"`를 쓰는 이유: 탭은 "링크"가 아니라 **같은 영역의 내용을 바꾸는 전환**이다.
 * 역할을 맞춰야 스크린 리더가 "탭 3/5"처럼 위치를 읽어준다.
 *
 * 좁은 화면에서 가로 스크롤을 허용한다. 구독 이름이 길어(`Claude Team Premium (팀민트)`)
 * 줄바꿈하면 탭 높이가 들쭉날쭉해지고, 카드로 접으면 전환이라는 성격이 사라진다.
 * @param props 컴포넌트 입력
 * @param props.tabs 탭 목록
 * @param props.activeId 현재 선택된 탭
 * @param props.onSelect 탭 선택 콜백
 * @param props.label 스크린 리더용 그룹 이름
 * @returns 탭 막대 엘리먼트
 */
export function TabBar({ tabs, activeId, onSelect, label }: TabBarProps) {
  return (
    <div className="tab-bar no-print" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id === '' ? '__all__' : tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={isActive ? 'tab-bar__tab is-active' : 'tab-bar__tab'}
            onClick={() => onSelect(tab.id)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
