import { describe, expect, it } from 'vitest';
import { GUEST_NAV_IDS, NAV_SECTIONS, roleForScreen } from './nav-items';

describe('roleForScreen', () => {
  it('내 사용량은 임직원도 들어갈 수 있다', () => {
    /*
      전에는 셸이 모든 화면을 `ADMIN`으로 감쌌다. 그러면 임직원은 메뉴는 보이는데
      들어가면 `접근 권한 없음`이 뜨는 — 자기 데이터를 못 보는 상태가 된다.
    */
    expect(roleForScreen('my-usage')).toBe('EMPLOYEE');
  });

  it('관리 화면은 관리자 전용이다', () => {
    expect(roleForScreen('limits')).toBe('ADMIN');
    expect(roleForScreen('accounts')).toBe('ADMIN');
  });

  it('모르는 화면은 관리자 전용으로 본다', () => {
    // 서버 라우트와 같은 기본값이다 — 안 적으면 막힌다 (§5.3).
    expect(roleForScreen('존재하지-않는-화면')).toBe('ADMIN');
  });
});

describe('메뉴', () => {
  it('준비중인 항목이 남아 있지 않다', () => {
    const coming = NAV_SECTIONS.flatMap((section) =>
      section.items.filter((item) => item.isComingSoon === true),
    );

    expect(coming).toHaveLength(0);
  });

  it('손님에게는 조회 두 개만 보인다', () => {
    // 서버가 `guestReadable`로 연 라우트로 만들 수 있는 화면만 담는다 (Q-68).
    expect([...GUEST_NAV_IDS].sort()).toEqual(['dashboard', 'usage']);
  });
});
