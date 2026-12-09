import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { callGas, GasRequestError, setTokenProvider } from './gas-client';

const schema = z.object({ pong: z.literal(true) });

/**
 * fetch를 지정한 본문 문자열로 응답하도록 교체한다.
 * @param body 응답 본문으로 쓸 문자열
 * @returns 교체된 fetch 모의 함수
 */
function mockFetchText(body: string) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('callGas', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GAS_URL', 'https://script.google.com/macros/s/TEST/exec');
    setTokenProvider(() => null);
  });

  it('성공 봉투를 스키마로 검증해 데이터를 돌려준다', async () => {
    mockFetchText(JSON.stringify({ ok: true, data: { pong: true } }));

    await expect(callGas('ping', {}, schema)).resolves.toEqual({ pong: true });
  });

  it('프리플라이트를 피하려고 text/plain으로 전송한다', async () => {
    const fetchMock = mockFetchText(JSON.stringify({ ok: true, data: { pong: true } }));

    await callGas('ping', { a: 1 }, schema);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
    expect(JSON.parse(init.body as string)).toEqual({
      action: 'ping',
      token: null,
      payload: { a: 1 },
    });
  });

  it('등록된 공급자의 세션 토큰을 본문에 담는다', async () => {
    const fetchMock = mockFetchText(JSON.stringify({ ok: true, data: { pong: true } }));
    setTokenProvider(() => 'session-token');

    await callGas('ping', {}, schema);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ token: 'session-token' });
  });

  it('서버 오류 봉투를 오류 코드와 함께 던진다', async () => {
    mockFetchText(
      JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: '권한 없음' } }),
    );

    await expect(callGas('ping', {}, schema)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: '권한 없음',
    });
  });

  it('JSON이 아닌 응답(GAS 오류 HTML)은 INVALID_RESPONSE로 처리한다', async () => {
    mockFetchText('<html><body>Script function not found</body></html>');

    await expect(callGas('ping', {}, schema)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('응답 데이터가 스키마와 다르면 SCHEMA_MISMATCH로 처리한다', async () => {
    mockFetchText(JSON.stringify({ ok: true, data: { pong: 'yes' } }));

    await expect(callGas('ping', {}, schema)).rejects.toMatchObject({
      code: 'SCHEMA_MISMATCH',
    });
  });

  it('VITE_GAS_URL이 비어 있으면 CONFIG_MISSING을 던진다', async () => {
    vi.stubEnv('VITE_GAS_URL', '');

    await expect(callGas('ping', {}, schema)).rejects.toBeInstanceOf(GasRequestError);
  });

  it('네트워크 실패는 NETWORK_ERROR로 처리한다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(callGas('ping', {}, schema)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});

describe('묶음 전송', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GAS_URL', 'https://script.google.com/macros/s/TEST/exec');
    setTokenProvider(() => null);
  });

  it('같은 틱의 호출을 한 번에 보낸다', async () => {
    /*
      요청 하나하나가 비싸다 — `/exec`가 302를 거쳐 왕복이 두 번이고, GAS는 같은
      사용자의 실행을 줄 세운다. 대시보드가 여섯 번을 따로 보내던 것이 체감 로딩이었다.
    */
    const fetchMock = mockFetchText(
      JSON.stringify({
        ok: true,
        data: {
          results: [
            { action: 'ping', ok: true, data: { pong: true }, error: null },
            { action: 'ping', ok: true, data: { pong: true }, error: null },
          ],
        },
      }),
    );

    const both = await Promise.all([
      callGas('ping', { a: 1 }, schema),
      callGas('ping', { a: 2 }, schema),
    ]);

    expect(both).toEqual([{ pong: true }, { pong: true }]);
    // 두 호출인데 **전송은 한 번**이다.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sent = JSON.parse(init.body as string) as { action: string; payload: unknown };
    expect(sent.action).toBe('batch');
    expect(sent.payload).toEqual({
      requests: [
        { action: 'ping', payload: { a: 1 } },
        { action: 'ping', payload: { a: 2 } },
      ],
    });
  });

  it('하나만 있으면 묶지 않는다', async () => {
    // 묶음 한 겹을 괜히 씌울 이유가 없다.
    const fetchMock = mockFetchText(JSON.stringify({ ok: true, data: { pong: true } }));

    await callGas('ping', {}, schema);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((JSON.parse(init.body as string) as { action: string }).action).toBe('ping');
  });

  it('하나가 실패해도 나머지는 돌려준다', async () => {
    /*
      원래 조회를 쪼개 둔 이유가 **"하나가 실패해도 나머지는 보여야 한다"**였다.
      묶으면서 그 성질을 잃으면 사전 하나 깨졌을 때 KPI까지 사라져 묶기 전보다 나빠진다.
    */
    mockFetchText(
      JSON.stringify({
        ok: true,
        data: {
          results: [
            {
              action: 'ping',
              ok: false,
              data: null,
              error: { code: 'FORBIDDEN', message: '권한 없음' },
            },
            { action: 'ping', ok: true, data: { pong: true }, error: null },
          ],
        },
      }),
    );

    const first = callGas('ping', { a: 1 }, schema);
    const second = callGas('ping', { a: 2 }, schema);

    await expect(first).rejects.toThrow(GasRequestError);
    await expect(second).resolves.toEqual({ pong: true });
  });

  it('개수가 어긋나면 전부 실패로 돌린다', async () => {
    // 순서로 짝짓기 때문에 개수가 다르면 **섞인 값**을 보여주게 된다. 그보다 낫다.
    mockFetchText(
      JSON.stringify({
        ok: true,
        data: { results: [{ action: 'ping', ok: true, data: { pong: true }, error: null }] },
      }),
    );

    const first = callGas('ping', { a: 1 }, schema);
    const second = callGas('ping', { a: 2 }, schema);

    await expect(first).rejects.toThrow(GasRequestError);
    await expect(second).rejects.toThrow(GasRequestError);
  });
});
