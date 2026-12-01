import { describe, expect, it } from 'vitest';
import { formatRole, hasRole, ROLE_RANK } from './roles';
import { ROLES } from '../types/auth';

describe('hasRole', () => {
  it('같은 역할은 충족한다', () => {
    expect(hasRole('ADMIN', 'ADMIN')).toBe(true);
    expect(hasRole('EMPLOYEE', 'EMPLOYEE')).toBe(true);
  });

  it('상위 역할은 하위 권한을 포함한다', () => {
    expect(hasRole('ADMIN', 'EMPLOYEE')).toBe(true);
  });

  it('하위 역할은 상위 권한을 가지지 못한다', () => {
    expect(hasRole('EMPLOYEE', 'ADMIN')).toBe(false);
  });
});

describe('ROLE_RANK', () => {
  it('정의된 모든 역할에 등급이 있다', () => {
    // 역할을 추가하고 등급 부여를 깜빡하면 `undefined` 비교가 되어 판정이 무너진다.
    for (const role of ROLES) {
      expect(typeof ROLE_RANK[role]).toBe('number');
    }
  });

  it('관리자가 임직원보다 상위다', () => {
    expect(ROLE_RANK.ADMIN).toBeGreaterThan(ROLE_RANK.EMPLOYEE);
  });
});

describe('formatRole', () => {
  it('역할을 한국어로 표시한다', () => {
    expect(formatRole('ADMIN')).toBe('관리자');
    expect(formatRole('EMPLOYEE')).toBe('임직원');
  });
});
