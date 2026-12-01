import { describe, expect, it } from 'vitest';
import {
  checkPassword,
  findPasswordChangeProblem,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES,
} from './password-policy';

describe('checkPassword', () => {
  it('모든 조건을 만족하면 통과한다', () => {
    expect(checkPassword('MyPassword12')).toEqual({ isValid: true, unmetRuleIds: [] });
  });

  it('충족하지 못한 규칙을 한꺼번에 돌려준다', () => {
    // 'abc' → 길이 부족 + 숫자 없음 (영문·공백 조건은 통과)
    expect(checkPassword('abc').unmetRuleIds).toEqual(['length', 'digit']);
  });

  describe('길이', () => {
    it('최소 길이 미만은 거부한다', () => {
      const tooShort = 'Ab1'.padEnd(PASSWORD_MIN_LENGTH - 1, 'x');
      expect(checkPassword(tooShort).isValid).toBe(false);
    });

    it('최소 길이 정확히는 통과한다 (경계값)', () => {
      const exact = 'Ab1'.padEnd(PASSWORD_MIN_LENGTH, 'x');
      expect(exact).toHaveLength(PASSWORD_MIN_LENGTH);
      expect(checkPassword(exact).isValid).toBe(true);
    });

    it('최대 길이 정확히는 통과한다 (경계값)', () => {
      const exact = 'Ab1'.padEnd(PASSWORD_MAX_LENGTH, 'x');
      expect(checkPassword(exact).isValid).toBe(true);
    });

    it('최대 길이 초과는 거부한다 (해시 계산 시간을 늘리는 입력)', () => {
      const tooLong = 'Ab1'.padEnd(PASSWORD_MAX_LENGTH + 1, 'x');
      expect(checkPassword(tooLong).unmetRuleIds).toContain('length');
    });

    it('빈 문자열은 거부한다', () => {
      expect(checkPassword('').isValid).toBe(false);
    });
  });

  describe('구성 문자', () => {
    it('숫자가 없으면 거부한다', () => {
      expect(checkPassword('abcdefghijkl').unmetRuleIds).toEqual(['digit']);
    });

    it('영문자가 없으면 거부한다', () => {
      expect(checkPassword('123456789012').unmetRuleIds).toEqual(['letter']);
    });

    it('한글만으로는 영문·숫자 조건을 채우지 못한다', () => {
      expect(checkPassword('비밀번호입니다조금길게').unmetRuleIds).toEqual(['letter', 'digit']);
    });

    it('특수문자는 영문·숫자를 대신하지 못한다', () => {
      expect(checkPassword('!@#$%^&*()_+').unmetRuleIds).toEqual(['letter', 'digit']);
    });

    it('특수문자가 섞여 있어도 통과한다 (금지하지는 않는다)', () => {
      expect(checkPassword('MyPass!@#12').isValid).toBe(true);
    });
  });

  describe('공백', () => {
    it('공백이 있으면 거부한다', () => {
      expect(checkPassword('My Password12').unmetRuleIds).toEqual(['no-space']);
    });

    it('탭·줄바꿈도 공백으로 본다', () => {
      expect(checkPassword('MyPassword1\t').unmetRuleIds).toEqual(['no-space']);
      expect(checkPassword('MyPassword1\n').unmetRuleIds).toEqual(['no-space']);
    });
  });

  it('임시 비밀번호(서버 생성 12자 영숫자)는 정책을 통과한다', () => {
    // `auth_generateTempPassword()`가 만드는 형태. 정책에 걸리면 최초 로그인 자체가 막힌다.
    expect(checkPassword('kRm7pQx3Bvn2').isValid).toBe(true);
  });
});

describe('PASSWORD_RULES', () => {
  it('규칙 식별자가 중복되지 않는다 (화면에서 key로 쓴다)', () => {
    const ids = PASSWORD_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('모든 규칙에 사용자에게 보여줄 문구가 있다', () => {
    for (const rule of PASSWORD_RULES) {
      expect(rule.label.length).toBeGreaterThan(0);
    }
  });
});

describe('findPasswordChangeProblem', () => {
  it('조건을 만족하고 이전과 다르면 문제가 없다', () => {
    expect(findPasswordChangeProblem('NewPassword12', 'OldPassword12')).toBeNull();
  });

  it('현재 비밀번호와 같으면 거부한다', () => {
    expect(findPasswordChangeProblem('SamePassword12', 'SamePassword12')).toBe(
      '이전과 다른 비밀번호를 사용하세요.',
    );
  });

  it('정책 위반을 먼저 알린다', () => {
    expect(findPasswordChangeProblem('short', 'OldPassword12')).toBe(
      '비밀번호 조건을 모두 만족해야 합니다.',
    );
  });
});
