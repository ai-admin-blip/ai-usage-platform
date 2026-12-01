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
