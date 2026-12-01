import { useHealthCheck } from './use-health-check';

/**
 * GAS 백엔드 연결 상태를 보여주는 컴포넌트.
 *
 * 조회 로직은 `useHealthCheck` 훅에, 렌더링만 여기에 둔다 (CLAUDE.md 4.1).
 * @returns 연결 상태 표시 엘리먼트
 */
export function ConnectionCheck() {
  const { status, serverTime, errorMessage, check } = useHealthCheck();

  return (
    <section>
      <h2>백엔드 연결 확인</h2>
      <button type="button" onClick={check} disabled={status === 'loading'}>
        {status === 'loading' ? '확인 중…' : '연결 확인'}
      </button>

      {status === 'success' && <p>✅ 연결됨 · 서버 시각 {serverTime}</p>}
      {status === 'error' && <p role="alert">❌ {errorMessage}</p>}
    </section>
  );
}
