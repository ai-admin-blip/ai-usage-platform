import type { ReactNode } from 'react';
import './panel.css';

/** `Panel`의 입력. */
type PanelProps = {
  /** 패널 제목 */
  readonly title: string;
  /** 제목 아래 보조 설명 */
  readonly description?: string;
  /** 제목 줄 오른쪽에 둘 조작 요소 (기간 선택 등) */
  readonly action?: ReactNode;
  /** 패널 본문 */
  readonly children: ReactNode;
};

/**
 * 차트·표를 담는 카드. 도메인 지식이 없는 범용 UI다.
 *
 * 제목을 필수로 받는 이유: 계열이 하나인 차트는 범례를 두지 않는 대신
 * **제목이 그 계열의 이름을 맡는다**(dataviz 가이드). 제목 없는 차트는 읽을 수 없다.
 * @param props 컴포넌트 입력
 * @param props.title 패널 제목
 * @param props.description 보조 설명
 * @param props.action 제목 줄 오른쪽 조작 요소
 * @param props.children 패널 본문
 * @returns 패널 엘리먼트
 */
export function Panel({ title, description, action, children }: PanelProps) {
  return (
    <section className="panel">
      <header className="panel__header">
        <div>
          <h2 className="panel__title">{title}</h2>
          {description !== undefined && <p className="panel__description">{description}</p>}
        </div>
        {action !== undefined && <div className="panel__action no-print">{action}</div>}
      </header>
      <div className="panel__body">{children}</div>
    </section>
  );
}
