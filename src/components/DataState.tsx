import type { ReactNode } from 'react';
import './panel.css';

/** `DataState`의 입력. */
type DataStateProps = {
  /** 조회 진행 중인지 */
  readonly isLoading: boolean;
  /** 오류 메시지. 없으면 null */
  readonly error: string | null;
  /** 데이터가 비었는지 */
  readonly isEmpty: boolean;
  /** 비었을 때 보여줄 안내 */
  readonly emptyMessage?: string;
  /** 다시 조회 */
  readonly onRetry?: () => void;
  /** 정상일 때 보여줄 내용 */
  readonly children: ReactNode;
};

/**
 * 로딩·오류·빈 데이터 상태를 한 자리에서 처리한다.
 *
 * 위젯마다 세 상태를 따로 쓰면 하나씩 빠뜨린다. 특히 **빈 데이터**를 빠뜨리면
 * 차트가 빈 축만 그려서 "데이터가 없는 것"인지 "조회가 깨진 것"인지 구분되지 않는다
 * (로드맵 스텝 7 DoD: 모든 위젯에 세 상태가 존재할 것).
 *
 * 이미 데이터가 있는 상태에서 다시 조회할 때는 **기존 내용을 유지**한다. 기간을 바꿀 때마다
 * 차트가 사라지면 화면이 깜빡여 비교가 어렵다.
 * @param props 컴포넌트 입력
 * @param props.isLoading 조회 진행 중인지
 * @param props.error 오류 메시지
 * @param props.isEmpty 데이터가 비었는지
 * @param props.emptyMessage 비었을 때 안내 문구
 * @param props.onRetry 다시 조회 콜백
 * @param props.children 정상일 때 보여줄 내용
 * @returns 상태에 맞는 엘리먼트
 */
export function DataState({
  isLoading,
  error,
  isEmpty,
  emptyMessage = '표시할 데이터가 없습니다.',
  onRetry,
  children,
}: DataStateProps) {
  if (error !== null) {
    return (
      <div className="data-state" role="alert">
        <p className="data-state__message">{error}</p>
        {onRetry !== undefined && (
          <button className="data-state__retry" type="button" onClick={onRetry}>
            다시 시도
          </button>
        )}
      </div>
    );
  }

  if (isLoading && isEmpty) {
    return (
      <div className="data-state" role="status">
        <p className="data-state__message">불러오는 중…</p>
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="data-state">
        <p className="data-state__message">{emptyMessage}</p>
      </div>
    );
  }

  // 로딩 중이지만 이전 데이터가 있는 경우: 내용을 유지하고 흐리게만 표시한다.
  return <div className={isLoading ? 'data-state__content is-stale' : undefined}>{children}</div>;
}
