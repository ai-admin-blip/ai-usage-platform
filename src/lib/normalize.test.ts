import { describe, expect, it } from 'vitest';
import {
  cleanText,
  normalizeDate,
  normalizeOrgName,
  normalizeEmail,
  normalizeMonth,
  parseLicenseState,
  parseSpendLimit,
} from './normalize';

describe('normalizeEmail', () => {
  it('소문자로 바꾸고 앞뒤 공백을 제거한다', () => {
    expect(normalizeEmail('  Kyt@TheSMC.co.kr ')).toBe('kyt@thesmc.co.kr');
  });

  it('눈에 보이지 않는 특수문자를 제거한다', () => {
    expect(normalizeEmail('​kyt@thesmc.co.kr﻿')).toBe('kyt@thesmc.co.kr');
    expect(normalizeEmail('kyt@thesmc.co.kr ')).toBe('kyt@thesmc.co.kr');
  });

  it('앞뒤에 잘못 붙은 쉼표·따옴표를 제거한다', () => {
    expect(normalizeEmail('"kyt@thesmc.co.kr",')).toBe('kyt@thesmc.co.kr');
  });

  it('빈 값은 빈 문자열이 된다', () => {
    expect(normalizeEmail(null)).toBe('');
    expect(normalizeEmail(undefined)).toBe('');
    expect(normalizeEmail('')).toBe('');
  });
});

describe('parseSpendLimit', () => {
  it('공백과 하이픈은 미배정으로 본다', () => {
    expect(parseSpendLimit('')).toEqual({ kind: 'unassigned' });
    expect(parseSpendLimit('  ')).toEqual({ kind: 'unassigned' });
    expect(parseSpendLimit('-')).toEqual({ kind: 'unassigned' });
    expect(parseSpendLimit(null)).toEqual({ kind: 'unassigned' });
  });

  it('0은 미배정이 아니라 "한도 0"으로 구분한다', () => {
    expect(parseSpendLimit(0)).toEqual({ kind: 'zero' });
    expect(parseSpendLimit('0')).toEqual({ kind: 'zero' });
  });

  it('무제한 문자열을 인식한다', () => {
    expect(parseSpendLimit('무제한')).toEqual({ kind: 'unlimited' });
  });

  it('숫자와 천 단위 구분자를 금액으로 읽는다', () => {
    expect(parseSpendLimit(125)).toEqual({ kind: 'amount', limitUsd: 125 });
    expect(parseSpendLimit('1,000')).toEqual({ kind: 'amount', limitUsd: 1000 });
    expect(parseSpendLimit('33.5')).toEqual({ kind: 'amount', limitUsd: 33.5 });
  });

  it('숫자로 해석할 수 없는 값은 미배정으로 처리한다', () => {
    expect(parseSpendLimit('미정')).toEqual({ kind: 'unassigned' });
  });
});

describe('parseLicenseState', () => {
  it('불리언 TRUE와 문자열 표기를 모두 부여로 읽는다', () => {
    expect(parseLicenseState(true)).toBe('granted');
    expect(parseLicenseState('TRUE')).toBe('granted');
    expect(parseLicenseState('Y')).toBe('granted');
    expect(parseLicenseState('완료')).toBe('granted');
    expect(parseLicenseState('부여됨')).toBe('granted');
  });

  it('해지 표기를 구분한다', () => {
    expect(parseLicenseState('해지됨')).toBe('revoked');
    expect(parseLicenseState('해지')).toBe('revoked');
  });

  it('빈 값과 하이픈은 미부여로 본다', () => {
    expect(parseLicenseState('')).toBe('none');
    expect(parseLicenseState('-')).toBe('none');
    expect(parseLicenseState(null)).toBe('none');
    expect(parseLicenseState(false)).toBe('none');
  });
});

describe('normalizeDate', () => {
  it('명부의 공백 섞인 날짜 문자열을 읽는다', () => {
    expect(normalizeDate('2025. 11. 11')).toBe('2025-11-11');
    expect(normalizeDate('2026. 3. 9')).toBe('2026-03-09');
  });

  it('하이픈·슬래시 표기도 읽는다', () => {
    expect(normalizeDate('2026-11-30')).toBe('2026-11-30');
    expect(normalizeDate('2026/11/30')).toBe('2026-11-30');
  });

  it('Date 객체를 처리한다', () => {
    expect(normalizeDate(new Date(2026, 10, 30))).toBe('2026-11-30');
  });

  it('해석할 수 없으면 null을 돌려준다', () => {
    expect(normalizeDate('')).toBeNull();
    expect(normalizeDate('미정')).toBeNull();
    expect(normalizeDate(new Date('invalid'))).toBeNull();
  });
});

describe('normalizeMonth', () => {
  it('YYYY-MM 형식을 유지한다', () => {
    expect(normalizeMonth('2026-07')).toBe('2026-07');
  });

  it('한 자리 월을 두 자리로 맞춘다', () => {
    expect(normalizeMonth('2026-7')).toBe('2026-07');
  });

  it('Date 객체를 처리한다', () => {
    expect(normalizeMonth(new Date(2026, 6, 15))).toBe('2026-07');
  });

  it('해석할 수 없으면 null을 돌려준다', () => {
    expect(normalizeMonth('7월')).toBeNull();
    expect(normalizeMonth('')).toBeNull();
  });
});

describe('cleanText', () => {
  it('하이픈과 빈 값을 기본값으로 바꾼다', () => {
    expect(cleanText('-', '미지정')).toBe('미지정');
    expect(cleanText('', '미지정')).toBe('미지정');
    expect(cleanText(null, '미지정')).toBe('미지정');
  });

  it('정상 값은 공백만 정리해 돌려준다', () => {
    expect(cleanText('  경영관리본부 ')).toBe('경영관리본부');
  });
});

describe('normalizeOrgName', () => {
  it('공백을 제거해 같은 조회 키로 만든다', () => {
    // 같은 본부가 시트마다 `광고사업 1본부` / `광고사업1본부`로 적혀 있다.
    expect(normalizeOrgName('광고사업 1본부')).toBe('광고사업1본부');
    expect(normalizeOrgName('광고사업1본부')).toBe('광고사업1본부');
  });

  it('괄호와 그 안의 내용을 제거한다', () => {
    expect(normalizeOrgName('광고사업 1본부(신설)')).toBe('광고사업1본부');
    expect(normalizeOrgName('Claude Team Premium (팀민트)')).toBe('claudeteampremium');
  });

  it('영문은 소문자로 맞춘다', () => {
    expect(normalizeOrgName('CEO Office팀')).toBe('ceooffice팀');
    expect(normalizeOrgName('ceo office팀')).toBe('ceooffice팀');
  });

  it('접미사를 떼지 않는다', () => {
    // `본부`·`팀`을 떼던 어간 계산은 폐기된 점수 추론 전용이었다.
    // 지금은 사전과 **정확히 일치**로만 찾으므로 어간을 만들면 오히려 엉뚱한 값이 매칭된다.
    expect(normalizeOrgName('경영본부')).toBe('경영본부');
    expect(normalizeOrgName('총무팀')).toBe('총무팀');
  });

  it('제로폭 문자와 non-breaking space도 흡수한다', () => {
    expect(normalizeOrgName('경영​본부')).toBe('경영본부');
    expect(normalizeOrgName('경영 본부')).toBe('경영본부');
  });

  it('빈 값과 시트의 `-`는 null이다', () => {
    // 명부의 `본부` 열은 대부분 `-`다. 이것을 키로 쓰면 전원이 한 버킷에 묶인다.
    expect(normalizeOrgName('')).toBeNull();
    expect(normalizeOrgName('-')).toBeNull();
    expect(normalizeOrgName('   ')).toBeNull();
    expect(normalizeOrgName(null)).toBeNull();
    expect(normalizeOrgName(undefined)).toBeNull();
  });

  it('괄호만 있으면 null이다 (경계값)', () => {
    expect(normalizeOrgName('(미정)')).toBeNull();
  });
});
