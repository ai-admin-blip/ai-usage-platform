import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changePassword, fetchCurrentUser, login, logout } from './auth';
import { callGas } from './gas-client';
import type * as GasClientModule from './gas-client';

vi.mock('./gas-client', async (importOriginal) => {
  // `GasRequestError`는 실제 구현을 그대로 쓰고 `callGas`만 가로챈다.
  const actual = await importOriginal<typeof GasClientModule>();
  return { ...actual, callGas: vi.fn() };
});

const USER = { email: 'admin@thesmc.co.kr', role: 'ADMIN' as const, mustChangePassword: false };

describe('login', () => {
  beforeEach(() => {
    vi.mocked(callGas).mockResolvedValue({ token: 't', expiresInSeconds: 21600, user: USER });
  });

  it('이메일을 소문자로 정규화해 보낸다', async () => {
    // 시트의 `사내이메일` 표기가 혼재해 서버도 정규화해 비교한다.
    // 클라이언트에서 맞춰두지 않으면 "대문자로 입력하면 로그인이 안 된다"는 문의가 생긴다.
    await login('Admin@TheSMC.co.kr', 'MyPassword12');

    expect(vi.mocked(callGas)).toHaveBeenCalledWith(
      'login',
      { email: 'admin@thesmc.co.kr', password: 'MyPassword12' },
      expect.anything(),
    );
  });

  it('앞뒤 공백을 제거한다 (복사-붙여넣기로 흔히 섞인다)', async () => {
    await login('  admin@thesmc.co.kr  ', 'MyPassword12');

    expect(vi.mocked(callGas)).toHaveBeenCalledWith(
      'login',
      expect.objectContaining({ email: 'admin@thesmc.co.kr' }),
      expect.anything(),
    );
  });

  it('비밀번호는 손대지 않는다', async () => {
    // 공백도 유효한 문자다. 다듬으면 사용자가 설정한 비밀번호와 달라져 로그인에 실패한다.
    await login('admin@thesmc.co.kr', '  Spaced12  ');

    expect(vi.mocked(callGas)).toHaveBeenCalledWith(
      'login',
      expect.objectContaining({ password: '  Spaced12  ' }),
      expect.anything(),
    );
  });
});

describe('logout', () => {
  it('logout action을 호출한다', async () => {
    vi.mocked(callGas).mockResolvedValue({ loggedOut: true });

    await expect(logout()).resolves.toEqual({ loggedOut: true });
    expect(vi.mocked(callGas)).toHaveBeenCalledWith('logout', {}, expect.anything());
  });
});

describe('fetchCurrentUser', () => {
  it('봉투를 벗겨 사용자만 돌려준다', async () => {
    vi.mocked(callGas).mockResolvedValue({ user: USER });

    await expect(fetchCurrentUser()).resolves.toEqual(USER);
    expect(vi.mocked(callGas)).toHaveBeenCalledWith('me', {}, expect.anything());
  });
});

describe('changePassword', () => {
  it('현재·새 비밀번호를 그대로 전달한다', async () => {
    vi.mocked(callGas).mockResolvedValue({
      token: 'fresh',
      expiresInSeconds: 21600,
      user: USER,
    });

    const result = await changePassword('OldPassword12', 'NewPassword12');

    expect(vi.mocked(callGas)).toHaveBeenCalledWith(
      'changePassword',
      { currentPassword: 'OldPassword12', newPassword: 'NewPassword12' },
      expect.anything(),
    );
    // 서버가 기존 세션을 전부 끊으므로 호출한 쪽은 이 토큰으로 교체해야 한다.
    expect(result.token).toBe('fresh');
  });
});
