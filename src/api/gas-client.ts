import { z } from 'zod';

/**
 * GAS 웹앱 응답 봉투(envelope).
 *
 * 성공/실패를 HTTP 상태가 아니라 본문으로 구분하는 이유:
 * GAS 웹앱은 오류 시에도 200과 HTML 오류 페이지를 돌려주는 경우가 있어
 * 상태 코드만으로는 판별이 불가능하다. 그래서 서버가 항상 이 형태의 JSON을 반환하도록 규약을 둔다.
 */
const responseEnvelopeSchema = z.union([
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

/** GAS 호출 실패를 나타내는 오류. 서버가 돌려준 오류 코드를 보존한다. */
export class GasRequestError extends Error {
  /**
   * @param code 서버가 반환한 오류 코드 또는 클라이언트 측 분류 코드
   * @param message 사용자에게 보여줄 수 있는 메시지
   */
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'GasRequestError';
  }
}

/** 세션 토큰을 읽어오는 함수. 인증 모듈(스텝 4)에서 주입한다. */
type TokenProvider = () => string | null;

let readToken: TokenProvider = () => null;

/**
 * 세션 토큰 공급자를 등록한다.
 *
 * 토큰을 이 모듈이 직접 저장소에서 읽지 않고 주입받는 이유:
 * 저장 위치(sessionStorage 등)가 바뀌어도 호출 계층을 고치지 않기 위해서다.
 * @param provider 호출 시점의 세션 토큰을 돌려주는 함수
 * @returns 없음
 */
export function setTokenProvider(provider: TokenProvider): void {
  readToken = provider;
}

/**
 * GAS 웹앱 URL을 반환한다.
 * @returns 배포된 GAS 웹앱의 `/exec` URL
 * @throws {GasRequestError} 환경 변수가 설정되지 않은 경우
 */
function resolveGasUrl(): string {
  // import.meta.env는 any로 추론되므로 unknown으로 받아 좁힌다 (CLAUDE.md 4.5: any 금지).
  const url: unknown = import.meta.env['VITE_GAS_URL'];
  if (typeof url !== 'string' || url.length === 0) {
    throw new GasRequestError(
      'CONFIG_MISSING',
      'VITE_GAS_URL이 설정되지 않았습니다. .env 파일을 확인해주세요.',
    );
  }
  return url;
}

/**
 * GAS 백엔드의 action 하나를 호출한다.
 *
 * `Content-Type: text/plain`을 쓰는 이유:
 * `application/json`이나 커스텀 헤더를 붙이면 브라우저가 CORS 프리플라이트(`OPTIONS`)를 보내는데,
 * GAS 웹앱은 `OPTIONS`를 처리하지 못해 요청이 통째로 실패한다. 본문은 JSON 문자열로 보내고
 * 서버에서 `JSON.parse`한다 (CLAUDE.md 2절 제약 4).
 * @param action 호출할 서버 action 이름 (예: `'ping'`)
 * @param payload action에 전달할 입력값
 * @param schema 응답 `data`를 검증할 Zod 스키마
 * @returns 스키마로 검증된 응답 데이터
 * @throws {GasRequestError} 네트워크 실패, 응답 형식 불일치, 서버가 반환한 오류
 * @example
 * const result = await callGas('ping', {}, z.object({ pong: z.boolean() }));
 */
export async function callGas<TData>(
  action: string,
  payload: unknown,
  schema: z.ZodType<TData>,
): Promise<TData> {
  const envelope = await enqueue(action, payload);
  const data = schema.safeParse(envelope);
  if (!data.success) {
    throw new GasRequestError('SCHEMA_MISMATCH', '서버 응답 데이터가 기대한 형태가 아닙니다.');
  }
  return data.data;
}

/** 같은 틱에 모인 요청 하나. */
type QueuedCall = {
  readonly action: string;
  readonly payload: unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: GasRequestError) => void;
};

/**
 * 한 묶음에 담는 최대 개수. 서버의 상한(`BATCH_MAX_REQUESTS`)과 맞춘다.
 *
 * 넘으면 나눠 보낸다 — 서버가 통째로 거절하면 화면 전체가 빈다.
 */
const MAX_BATCH = 12;

let queue: QueuedCall[] = [];

/**
 * 호출을 큐에 넣고 **같은 틱의 다른 호출과 묶어** 보낸다.
 *
 * 왜 호출 계층에서 묶는가: 화면마다 따로 묶으면 화면을 고칠 때마다 묶음도 손봐야 하고,
 * 빠뜨린 화면은 조용히 느린 채로 남는다. 여기서 묶으면 **모든 화면이 자동으로** 덕을 본다.
 *
 * React는 한 번의 렌더에서 effect들을 연달아 실행하므로, 대시보드의 여섯 조회가
 * 같은 틱에 들어온다. `queueMicrotask`로 그 틱이 끝나기를 기다렸다 한 번에 보낸다.
 *
 * 하나만 모였으면 **묶지 않고 그대로 보낸다** — 묶음 한 겹을 괜히 씌울 이유가 없다.
 * @param action 호출할 action
 * @param payload 입력값
 * @returns 서버가 돌려준 `data`
 */
async function enqueue(action: string, payload: unknown): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const wasEmpty = queue.length === 0;
    queue.push({ action, payload, resolve, reject });
    if (wasEmpty) {
      // `flushQueue`는 스스로 모든 오류를 각 호출의 `reject`로 돌리므로 여기서 기다릴 것이 없다.
      queueMicrotask(() => {
        void flushQueue();
      });
    }
  });
}

/**
 * 모인 호출을 보낸다.
 * @returns 완료 Promise
 */
async function flushQueue(): Promise<void> {
  const pending = queue;
  queue = [];
  if (pending.length === 0) return;

  if (pending.length === 1) {
    const only = pending[0];
    if (only === undefined) return;
    try {
      only.resolve(await requestOne(only.action, only.payload));
    } catch (caught) {
      only.reject(toRequestError(caught));
    }
    return;
  }

  for (let start = 0; start < pending.length; start += MAX_BATCH) {
    void sendBatch(pending.slice(start, start + MAX_BATCH));
  }
}

/** 묶음 응답의 한 칸. */
const batchItemSchema = z.object({
  action: z.string(),
  ok: z.boolean(),
  data: z.unknown(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});

/** 묶음 응답. */
const batchResultSchema = z.object({ results: z.array(batchItemSchema) });

/**
 * 묶음 하나를 보내고 결과를 각 호출에 나눠 준다.
 *
 * 순서로 짝짓는 이유: 같은 action이 다른 조건으로 두 번 들어올 수 있어(월이 다른 조회)
 * action 이름으로는 구분되지 않는다. 서버가 **받은 순서대로** 돌려주므로 그 순서를 쓴다.
 * 개수가 다르면 짝이 어긋나므로 **전부 실패로 돌린다** — 섞인 값을 보여주는 것보다 낫다.
 * @param batch 보낼 호출들
 * @returns 완료 Promise
 */
async function sendBatch(batch: QueuedCall[]): Promise<void> {
  try {
    const raw = await requestOne('batch', {
      requests: batch.map((item) => ({ action: item.action, payload: item.payload })),
    });
    const parsed = batchResultSchema.safeParse(raw);
    if (!parsed.success || parsed.data.results.length !== batch.length) {
      throw new GasRequestError('INVALID_RESPONSE', '묶음 응답 형식이 올바르지 않습니다.');
    }

    parsed.data.results.forEach((result, index) => {
      const call = batch[index];
      if (call === undefined) return;
      if (result.ok) call.resolve(result.data);
      else
        call.reject(
          new GasRequestError(
            result.error?.code ?? 'INTERNAL_ERROR',
            result.error?.message ?? '처리하지 못했습니다.',
          ),
        );
    });
  } catch (caught) {
    const error = toRequestError(caught);
    for (const call of batch) call.reject(error);
  }
}

/**
 * 잡은 값을 `GasRequestError`로 맞춘다.
 * @param caught 잡은 값
 * @returns 오류
 */
function toRequestError(caught: unknown): GasRequestError {
  if (caught instanceof GasRequestError) return caught;
  return new GasRequestError('INTERNAL_ERROR', '처리하지 못했습니다.');
}

/**
 * action 하나를 실제로 전송한다.
 * @param action 호출할 action
 * @param payload 입력값
 * @returns 서버가 돌려준 `data`
 * @throws {GasRequestError} 네트워크 실패·형식 불일치·서버 오류
 */
async function requestOne(action: string, payload: unknown): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(resolveGasUrl(), {
      method: 'POST',
      // 커스텀 헤더 금지 — 프리플라이트를 유발한다.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token: readToken(), payload }),
      redirect: 'follow',
    });
  } catch {
    throw new GasRequestError(
      'NETWORK_ERROR',
      '서버에 연결하지 못했습니다. 네트워크 상태 또는 브라우저의 제3자 쿠키 차단 설정을 확인해주세요.',
    );
  }

  const rawText = await response.text();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    // GAS가 오류 HTML을 돌려준 경우. 본문을 그대로 노출하면 내부 정보가 새므로 요약만 전달한다.
    throw new GasRequestError(
      'INVALID_RESPONSE',
      '서버가 예상과 다른 형식으로 응답했습니다. 배포 상태를 확인해주세요.',
    );
  }

  const envelope = responseEnvelopeSchema.safeParse(parsedJson);
  if (!envelope.success) {
    throw new GasRequestError('INVALID_RESPONSE', '서버 응답 형식이 올바르지 않습니다.');
  }
  if (!envelope.data.ok) {
    throw new GasRequestError(envelope.data.error.code, envelope.data.error.message);
  }

  return envelope.data.data;
}
