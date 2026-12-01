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

  const data = schema.safeParse(envelope.data.data);
  if (!data.success) {
    throw new GasRequestError('SCHEMA_MISMATCH', '서버 응답 데이터가 기대한 형태가 아닙니다.');
  }
  return data.data;
}
