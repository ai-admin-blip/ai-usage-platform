import { useCallback, useEffect, useState } from 'react';
import { GasRequestError } from '../api/gas-client';
import { readCache, writeCache } from './response-cache';

/** 비동기 조회 상태. */
export type AsyncState<TData> = {
  /** 조회된 데이터. 아직 없으면 null */
  readonly data: TData | null;
  /** 조회 진행 중인지 */
  readonly isLoading: boolean;
  /** 오류 메시지. 없으면 null */
  readonly error: string | null;
  /** 오류 코드 (서버가 준 것). 권한·세션 구분에 쓴다 */
  readonly errorCode: string | null;
  /** 다시 조회한다 */
  readonly reload: () => void;
};

/**
 * 비동기 조회의 로딩·오류·데이터 상태를 관리한다.
 *
 * 위젯마다 `useState` 3개를 반복하지 않기 위해 추출했다 (CLAUDE.md 4.3).
 * 모든 위젯이 **로딩·빈 데이터·오류 상태를 반드시 갖도록** 강제하는 장치이기도 하다
 * (로드맵 스텝 7 DoD).
 *
 * 이전 데이터를 유지하는 이유: 기간을 바꿀 때마다 차트가 사라졌다 다시 그려지면
 * 화면이 깜빡여 비교가 어렵다. 새 데이터가 올 때까지 옛 값을 보여주고 로딩만 표시한다.
 * @param load 데이터를 가져오는 함수. **`useCallback`으로 감싸 넘겨야 한다** (참조가 매번 바뀌면 무한 조회)
 * @param cacheKey 주면 응답을 기억해 다음에 즉시 보여준다. **조회 조건을 전부 담은** 문자열이어야 한다
 * @returns 조회 상태와 재시도 함수
 * @example
 * const load = useCallback(() => fetchSpendByModel(month), [month]);
 * const { data, isLoading, error } = useAsyncData(load);
 */
export function useAsyncData<TData>(
  load: () => Promise<TData>,
  cacheKey?: string,
): AsyncState<TData> {
  /*
    캐시가 있으면 **그걸 먼저 보여주고** 뒤에서 다시 묻는다(stale-while-revalidate).
    메뉴를 되돌아올 때마다 빈 화면을 1~3초 보는 것이 체감 로딩의 본체다.
    값이 달라졌으면 조용히 갈아끼우므로 낡은 숫자를 오래 들고 있지 않는다.
  */
  const cached = cacheKey === undefined ? undefined : readCache<TData>(cacheKey);

  const [data, setData] = useState<TData | null>(cached ?? null);
  // 보여줄 것이 이미 있으면 로딩 표시를 띄우지 않는다 — 깜빡임만 늘어난다.
  const [isLoading, setIsLoading] = useState(cached === undefined);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let isCancelled = false;
    // 옛 값이 화면에 남아 있으면 로딩으로 덮지 않는다. 갈아끼울 때만 바뀐다.
    const hasShownValue = cacheKey !== undefined && readCache(cacheKey) !== undefined;
    if (!hasShownValue) setIsLoading(true);
    setError(null);
    setErrorCode(null);

    const run = async (): Promise<void> => {
      try {
        const result = await load();
        if (cacheKey !== undefined) writeCache(cacheKey, result);
        if (isCancelled) return;
        setData(result);
      } catch (caught) {
        if (isCancelled) return;
        if (caught instanceof GasRequestError) {
          setError(caught.message);
          setErrorCode(caught.code);
        } else {
          setError('데이터를 불러오지 못했습니다.');
          setErrorCode(null);
        }
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    void run();
    return () => {
      // 기간을 빠르게 바꾸면 늦게 온 응답이 새 응답을 덮어쓸 수 있다. 취소 플래그로 막는다.
      isCancelled = true;
    };
  }, [load, reloadCount, cacheKey]);

  const reload = useCallback(() => {
    setReloadCount((count) => count + 1);
  }, []);

  return { data, isLoading, error, errorCode, reload };
}
