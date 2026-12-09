import { hasRole } from '../../lib/roles';
import type { Role } from '../../types/auth';
import { filterNavSections } from './nav-items';
import './side-nav.css';

/** `SideNav`의 입력. */
type SideNavProps = {
  /** 사용자 역할 */
  readonly role: Role;
  /**
   * 보여줄 항목 아이디. 생략하면 역할로만 거른다.
   *
   * 임시 공개로 들어온 손님에게 쓸 수 없는 메뉴를 보여주지 않기 위해 쓴다.
   */
  readonly allowedIds?: readonly string[] | undefined;
  /** 현재 선택된 화면 식별자 */
  readonly activeId: string;
  /** 메뉴 선택 시 호출 */
  readonly onSelect: (id: string) => void;
  /** 모바일에서 열려 있는지. 1024px 이상에서는 무시된다 */
  readonly isOpen?: boolean;
};

/**
 * 좌측 네비게이션.
 *
 * 항목마다 한 줄 설명을 두는 이유: 처음 쓰는 사람이 **메뉴 이름만으로는** 무엇을 하는
 * 화면인지 알기 어렵다. "한도 관리"가 조회인지 변경인지 눌러봐야 아는 상태를 피한다.
 *
 * `준비중` 항목을 `disabled` 버튼으로 두는 이유: 숨기면 나중에 메뉴가 늘어나 위치를
 * 다시 익혀야 하고, 누를 수 있게 두면 빈 화면으로 보내게 된다.
 * @param props 컴포넌트 입력
 * @param props.role 사용자 역할
 * @param props.allowedIds 보여줄 항목 아이디 (생략 가능)
 * @param props.activeId 현재 선택된 화면
 * @param props.onSelect 메뉴 선택 콜백
 * @param props.isOpen 모바일에서 열려 있는지
 * @returns 네비게이션 엘리먼트
 */
export function SideNav({ role, allowedIds, activeId, onSelect, isOpen = false }: SideNavProps) {
  const sections = filterNavSections(role, hasRole, allowedIds);

  return (
    <nav
      /*
        모바일에서는 햄버거로 여닫는다. `hidden`이 아니라 클래스로 감추는 이유:
        1024px 이상에서는 항상 보여야 하는데 `hidden` 속성은 미디어 쿼리로 못 되돌린다.
      */
      className={isOpen ? 'side-nav side-nav--open no-print' : 'side-nav no-print'}
      aria-label="주 메뉴"
      id="app-nav"
    >
      {sections.map((section) => (
        <div className="side-nav__section" key={section.title}>
          <h2 className="side-nav__section-title">{section.title}</h2>
          <ul className="side-nav__list">
            {section.items.map((item) => {
              const isActive = item.id === activeId;
              const isDisabled = item.isComingSoon === true;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={isActive ? 'side-nav__item is-active' : 'side-nav__item'}
                    onClick={() => onSelect(item.id)}
                    disabled={isDisabled}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className="side-nav__item-label">
                      {item.label}
                      {isDisabled && <span className="side-nav__badge">준비중</span>}
                    </span>
                    {/*
                      설명이 없으면 **아예 그리지 않는다.** 빈 문자열을 넣으면 빈 줄이 남아
                      항목 간격이 제각각이 된다 — 설명 있는 항목과 없는 항목이 섞여 있기 때문이다.
                    */}
                    {item.description !== undefined && (
                      <span className="side-nav__item-description">{item.description}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
