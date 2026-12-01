import { useCallback, useState } from 'react';
import { z } from 'zod';
import { callGas, GasRequestError } from '@/api/gas-client';

/** `ping` action의 응답 형태. */
const pingResponseSchema = z.object({
  pong: z.literal(true),
  serverTime: z.string(),
  version: z.string(),
});

/** 연결 확인의 진행 상태. */
export type HealthStatus = 'idle' | 'loading' | 'success' | 'error';

/** `useHealthCheck`가 돌려주는 값. */
export interface HealthCheckState {
  /** 현재 진행 상태 */
  status: HealthStatus;
  /** 서버가 보고한 시각 (성공 시에만 채워짐) */
  serverTime: string | null;
  /** 실패 사유 (실패 시에만 채워짐) */
  errorMessage: string | null;
  /** 연결 확인을 실행한다 */
  check: () => void;
}

/**
 * GAS 백엔드에 `ping` action을 호출해 연결 상태를 확인한다.
 *
 * 스텝 2의 목적은 **Pages ↔ GAS 왕복이 CORS 없이 성립하는지** 확인하는 것이므로
 * 인증 없이 호출 가능한 action 하나만 사용한다.
 * @returns 연결 상태와 실행 함수
 */
export function useHealthCheck(): HealthCheckState {
  const [status, setStatus] = useState<HealthStatus>('idle');
  const [serverTime, setServerTime] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const check = useCallback(() => {
    setStatus('loading');
    setErrorMessage(null);

    callGas('ping', {}, pingResponseSchema)
      .then((result) => {
        setServerTime(result.serverTime);
        setStatus('success');
      })
      .catch((error: unknown) => {
        const message =
          error instanceof GasRequestError ? error.message : '알 수 없는 오류가 발생했습니다.';
        setErrorMessage(message);
        setStatus('error');
      });
  }, []);

  return { status, serverTime, errorMessage, check };
}
