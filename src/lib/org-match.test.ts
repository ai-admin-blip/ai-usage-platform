import { describe, expect, it } from 'vitest';
import { buildOrgKey, matchDivision, normalizeOrgName, resolveDivision } from './org-match';
import type { OrgPath } from '@/types/domain';

/** 실제 `시트_내보내기` A열에 등록된 본부 목록(일부). */
const OFFICIAL = [
  '경영본부',
  '미래전략본부',
  '세마리토끼',
  '데이드',
  '광고사업 1본부',
  '광고사업 2본부',
  '소셜엠씨',
  '공공사업본부',
];

/**
 * 테스트용 조직 조합을 만든다.
 * @param partial 덮어쓸 필드
 * @returns 기본값이 채워진 조직 조합
 */
function org(partial: Partial<OrgPath>): OrgPath {
  return {
    company: '더에스엠씨',
    businessUnit: '-',
    division: '-',
    department: '-',
    ...partial,
  };
}

describe('normalizeOrgName', () => {
  it('공백과 괄호를 제거한다', () => {
    expect(normalizeOrgName('광고사업 1본부(신설)').normalized).toBe('광고사업1본부');
  });

  it('접미사를 제거한 어간을 함께 돌려준다', () => {
    expect(normalizeOrgName('경영관리본부').stem).toBe('경영관리');
    expect(normalizeOrgName('회계 1팀').stem).toBe('회계1');
  });

  it('빈 값과 하이픈은 null이 된다', () => {
    expect(normalizeOrgName('-')).toEqual({ normalized: null, stem: null });
    expect(normalizeOrgName('')).toEqual({ normalized: null, stem: null });
  });

  it('접미사만으로 이루어진 이름은 어간을 깎지 않는다', () => {
    expect(normalizeOrgName('본부').stem).toBe('본부');
  });
});

describe('matchDivision', () => {
  it('본부명이 정확히 일치하면 100점 자동 확정', () => {
    const result = matchDivision(org({ division: '소셜엠씨' }), OFFICIAL);
    expect(result).toMatchObject({ division: '소셜엠씨', score: 100, status: 'auto' });
  });

  it('공백 표기만 다르면 정규화 후 일치로 본다', () => {
    const result = matchDivision(org({ division: '광고사업1본부' }), OFFICIAL);
    expect(result.division).toBe('광고사업 1본부');
    expect(result.status).toBe('auto');
  });

  it('사업부 값으로도 매칭된다', () => {
    const result = matchDivision(org({ businessUnit: '공공사업본부' }), OFFICIAL);
    expect(result.division).toBe('공공사업본부');
    expect(result.status).toBe('auto');
  });

  it('어간이 겹치는 경우(경영관리본부 ↔ 경영본부)는 확인 필요로 내린다', () => {
    const result = matchDivision(org({ division: '경영관리본부' }), OFFICIAL);
    expect(result.division).toBe('경영본부');
    expect(result.status).toBe('review');
    expect(result.score).toBeLessThan(85);
  });

  it('조직 값이 전부 비어 있으면 미매칭', () => {
    const result = matchDivision(org({}), OFFICIAL);
    expect(result).toMatchObject({ division: null, status: 'unmatched', score: 0 });
  });

  it('어디에도 걸리지 않으면 미매칭', () => {
    const result = matchDivision(org({ division: '해외법인' }), OFFICIAL);
    expect(result.status).toBe('unmatched');
  });

  it('동점 후보가 둘 이상이면 자동 확정하지 않는다', () => {
    // '광고사업'은 1본부·2본부 양쪽에 포함 관계로 걸려 동점이 된다.
    const result = matchDivision(org({ division: '광고사업' }), [
      '광고사업 1본부',
      '광고사업 2본부',
    ]);
    expect(result.candidates.length).toBeGreaterThan(1);
    expect(result.status).toBe('review');
  });

  it('공식 목록이 비어 있으면 미매칭', () => {
    expect(matchDivision(org({ division: '소셜엠씨' }), []).status).toBe('unmatched');
  });

  it('부서명만으로 추정되는 경우는 점수 상한이 걸려 확인 필요가 된다', () => {
    const result = matchDivision(org({ department: '소셜엠씨' }), OFFICIAL);
    expect(result.score).toBeLessThanOrEqual(50);
    expect(result.status).toBe('unmatched');
  });
});

describe('resolveDivision', () => {
  const autoMatch = {
    division: '경영본부',
    score: 95,
    status: 'auto' as const,
    candidates: ['경영본부'],
  };

  it('확정값이 있으면 자동 추정보다 우선한다', () => {
    expect(resolveDivision('재무본부', autoMatch)).toBe('재무본부');
  });

  it('확정값이 비어 있으면 자동 추정을 쓴다', () => {
    expect(resolveDivision('', autoMatch)).toBe('경영본부');
    expect(resolveDivision('-', autoMatch)).toBe('경영본부');
  });

  it('둘 다 없으면 미지정으로 분류한다', () => {
    expect(
      resolveDivision('', { division: null, score: 0, status: 'unmatched', candidates: [] }),
    ).toBe('미지정');
  });
});

describe('buildOrgKey', () => {
  it('법인을 키에 포함해 법인 간 동명 조직을 구분한다', () => {
    const a = buildOrgKey(
      org({ company: '더에스엠씨', businessUnit: '경영부문', department: '총무팀' }),
    );
    const b = buildOrgKey(
      org({ company: '팀민트', businessUnit: '경영부문', department: '총무팀' }),
    );
    expect(a).not.toBe(b);
  });

  it('빈 값은 하이픈으로 채워 키 길이를 유지한다', () => {
    expect(buildOrgKey(org({}))).toBe('더에스엠씨|-|-');
  });
});
