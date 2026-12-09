/**
 * 조회 응답을 **이 탭이 열려 있는 동안만** 들고 있는 캐시.
 *
 * 왜 필요한가: 메뉴를 바꾸면 화면이 통째로 내려갔다 올라오므로, 되돌아올 때마다 같은
 * 데이터를 처음부터 다시 받는다. GAS 한 번 호출이 1~3초라 **눌렀던 메뉴로 돌아가는 데도
 * 매번 그만큼 기다린다.**
 *
 * `sessionStorage`에 두지 않는 이유: 탭을 닫았다 열면 그 사이 집계가 바뀌었을 수 있다.
 * 메모리에 두면 새로고침 한 번으로 확실히 비워진다 — 사람이 "새로고침하면 최신"이라고
 * 믿는 대로 동작한다.
 *
 * ⚠️ 이건 **보여주기를 빠르게 하는 장치일 뿐 정답의 출처가 아니다.** 캐시를 보여준
 * 직후에도 서버에 다시 물어 값이 다르면 조용히 갈아끼운다(stale-while-revalidate).
 * 그래서 낡은 숫자를 오래 들고 있지 않는다.
 */

/** 캐시에 담긴 값 하나. */
type CacheEntry = {
  /** 받아 둔 응답 */
  readonly value: unknown;
  /** 받은 시각(ms). 너무 오래된 것은 쓰지 않는다 */
  readonly storedAt: number;
};

/**
 * 캐시를 쓸 수 있는 시간(ms).
 *
 * 5분으로 둔 이유: 집계는 트리거가 하루 한 번 돌리고 사람이 `재집계` 버튼을 누를 때만
 * 바뀐다. 그보다 짧게 잡으면 캐시가 거의 안 맞고, 길게 잡으면 **재집계한 뒤에도 옛
 * 숫자가 남아** 버튼이 안 먹은 것처럼 보인다. 어차피 보여준 뒤 다시 물으므로
 * 이 시간은 "일단 보여줄 값이 있는가"의 기준일 뿐이다.
 */
const MAX_AGE_MS = 5 * 60 * 1000;

const CACHE = new Map<string, CacheEntry>();

/**
 * 캐시에서 값을 꺼낸다.
 * @param key 캐시 키
 * @returns 값. 없거나 너무 오래됐으면 `undefined`
 */
export function readCache<TData>(key: string): TData | undefined {
  const entry = CACHE.get(key);
  if (entry === undefined) return undefined;

  if (Date.now() - entry.storedAt > MAX_AGE_MS) {
    CACHE.delete(key);
    return undefined;
  }
  return entry.value as TData;
}

/**
 * 값을 캐시에 둔다.
 * @param key 캐시 키
 * @param value 저장할 값
 * @returns 없음
 */
export function writeCache(key: string, value: unknown): void {
  CACHE.set(key, { value, storedAt: Date.now() });
}

/**
 * 캐시를 비운다.
 *
 * **쓰기 액션 뒤에 부른다.** 한도를 반영하거나 재집계를 돌린 뒤에도 옛 값을 보여주면
 * "눌렀는데 안 바뀐다"가 된다 — 실제로는 바뀌었는데 화면만 낡은 것이라 더 나쁘다.
 * @param prefix 이 접두사로 시작하는 키만 지운다. 생략하면 전부
 * @returns 없음
 */
export function clearCache(prefix?: string): void {
  if (prefix === undefined) {
    CACHE.clear();
    return;
  }
  for (const key of [...CACHE.keys()]) {
    if (key.startsWith(prefix)) CACHE.delete(key);
  }
}
