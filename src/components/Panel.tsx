import { useId, useState, type ReactNode } from 'react';
import './panel.css';

/** `Panel`의 입력. */
type PanelProps = {
  /** 패널 제목 */
  readonly title: string;
  /** 제목 아래 보조 설명 */
  readonly description?: string;
  /** 제목 줄 오른쪽에 둘 조작 요소 (기간 선택 등) */
  readonly action?: ReactNode;
  /**
   * 제목을 눌러 본문을 접을 수 있게 한다.
   *
   * 목록이 수십 줄인 패널이 여럿 쌓이면 **아래 패널이 화면 밖으로 밀려** 있는 줄도
   * 모르게 된다. 접을 수 있으면 지금 보는 것만 펼쳐 둘 수 있다.
   *
   * 접었을 때 본문을 **감추지 않고 언마운트**한다: 감춰 둔 표가 접근성 트리에
   * 남아 스크린리더가 읽으면 "안 보이는 것이 읽힌다."
   */
  readonly collapsible?: boolean;
  /**
   * 처음에 펼쳐 둘지. 기본 `true`.
   *
   * 기본을 펼침으로 두는 이유: 닫힌 채로 뜨면 **데이터가 없는 것으로 읽힌다.**
   * 접는 것은 사람이 고르는 일이지 첫 화면이 정할 일이 아니다.
   */
  readonly defaultOpen?: boolean;
  /** 패널 본문 */
  readonly children: ReactNode;
};

/**
 * 차트·표를 담는 카드. 도메인 지식이 없는 범용 UI다.
 *
 * 제목을 필수로 받는 이유: 계열이 하나인 차트는 범례를 두지 않는 대신
 * **제목이 그 계열의 이름을 맡는다**(dataviz 가이드). 제목 없는 차트는 읽을 수 없다.
 *
 * `collapsible`일 때 제목 전체가 버튼이 된다. 작은 화살표만 누르게 하지 않는 이유는
 * 터치 대상이 44px를 넘어야 하기 때문이다 (CLAUDE.md §4.8) — 제목 줄은 그보다 넓다.
 * @param props 컴포넌트 입력
 * @param props.title 패널 제목
 * @param props.description 보조 설명
 * @param props.action 제목 줄 오른쪽 조작 요소
 * @param props.collapsible 제목을 눌러 접을 수 있게 할지
 * @param props.defaultOpen 처음에 펼쳐 둘지 (기본 `true`)
 * @param props.children 패널 본문
 * @returns 패널 엘리먼트
 */
export function Panel({
  title,
  description,
  action,
  collapsible = false,
  defaultOpen = true,
  children,
}: PanelProps) {
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const showBody = !collapsible || isOpen;

  const heading = (
    <>
      <h2 className="panel__title">{title}</h2>
      {description !== undefined && <p className="panel__description">{description}</p>}
    </>
  );

  return (
    <section className="panel">
      <header className="panel__header">
        {collapsible ? (
          <button
            type="button"
            className="panel__toggle"
            aria-expanded={isOpen}
            aria-controls={bodyId}
            onClick={() => setIsOpen(!isOpen)}
          >
            {/*
              화살표는 `aria-hidden`이다. 열림·닫힘은 `aria-expanded`가 이미
              말하므로, 기호까지 읽히면 같은 말을 두 번 듣는다.
            */}
            <span className="panel__chevron" aria-hidden="true">
              {isOpen ? '▾' : '▸'}
            </span>
            <span className="panel__toggle-text">{heading}</span>
          </button>
        ) : (
          <div>{heading}</div>
        )}
        {action !== undefined && <div className="panel__action no-print">{action}</div>}
      </header>
      {showBody && (
        <div className="panel__body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}
