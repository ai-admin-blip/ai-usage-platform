import { describe, expect, it } from 'vitest';
import {
  countAuditFailures,
  EMPTY_AUDIT_FILTER,
  filterAudit,
  listAuditActions,
} from './audit-filter';
import type { AuditEntry } from '../types/audit';

/**
 * 테스트용 감사 로그를 만든다.
 * @param overrides 덮어쓸 필드
 * @returns 감사 로그 한 줄
 */
function entry(overrides: Partial<AuditEntry>): AuditEntry {
  return {
    at: '2026-12-04T06:00:00.000Z',
    requestId: 'req-1',
    actor: 'hoon2@thesmc.co.kr',
    action: '로그인',
    subscriptionKey: '',
    targetEmail: 'hoon2@thesmc.co.kr',
    before: '',
    after: 'ADMIN',
    result: '성공',
    errorMessage: '',
    ...overrides,
  };
}

const ENTRIES: AuditEntry[] = [
  entry({ action: '로그인' }),
  entry({
    action: '한도동기화',
    actor: '(트리거)',
    targetEmail: 'staff@thesmc.co.kr',
    before: '(공백)',
    after: '200',
  }),
  entry({
    action: '라이선스해제',
    targetEmail: 'left@socialmc.co.kr',
    result: '실패',
    errorMessage: 'HTTP 400 · scim_managed',
  }),
  entry({ action: '환율수집', actor: '(트리거)', result: '실패', errorMessage: '인증키 만료' }),
];

describe('filterAudit', () => {
  it('기본값은 전부 보여준다', () => {
    expect(filterAudit(ENTRIES, EMPTY_AUDIT_FILTER)).toHaveLength(4);
  });

  it('액션으로 거른다', () => {
    const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, action: '한도동기화' });
    expect(result.map((item) => item.action)).toEqual(['한도동기화']);
  });

  describe('결과 필터', () => {
    it('실패만 남긴다', () => {
      // 운영에서 가장 자주 쓴다. 조용히 틀리면 "실패가 없다"로 읽힌다.
      const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, result: 'failure' });
      expect(result.map((item) => item.action)).toEqual(['라이선스해제', '환율수집']);
    });

    it('성공만 남긴다', () => {
      const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, result: 'success' });
      expect(result.map((item) => item.action)).toEqual(['로그인', '한도동기화']);
    });

    it('결과가 빈 줄은 성공에도 실패에도 들어가지 않는다', () => {
      // 시트 값과 정확히 비교하므로 빈 값은 어느 쪽도 아니다. 느슨하게 보면
      // 결과가 안 적힌 줄이 성공으로 둔갑한다.
      const unknown = [entry({ result: '' })];
      expect(filterAudit(unknown, { ...EMPTY_AUDIT_FILTER, result: 'success' })).toHaveLength(0);
      expect(filterAudit(unknown, { ...EMPTY_AUDIT_FILTER, result: 'failure' })).toHaveLength(0);
    });
  });

  describe('검색', () => {
    it('행위자로 찾는다', () => {
      const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, query: '트리거' });
      expect(result).toHaveLength(2);
    });

    it('대상으로도 찾는다', () => {
      // 권한 사고는 행위자로, 문의는 대상으로 찾는다. 둘 다 걸려야 한다.
      const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, query: 'socialmc' });
      expect(result.map((item) => item.action)).toEqual(['라이선스해제']);
    });

    it('대소문자를 가리지 않는다', () => {
      const result = filterAudit(ENTRIES, { ...EMPTY_AUDIT_FILTER, query: 'STAFF' });
      expect(result).toHaveLength(1);
    });
  });

  it('조건을 함께 적용한다', () => {
    const result = filterAudit(ENTRIES, {
      action: '환율수집',
      result: 'failure',
      query: '트리거',
    });
    expect(result).toHaveLength(1);
  });
});

describe('listAuditActions', () => {
  it('중복 없이 가나다순으로 돌려준다', () => {
    // 코드에 박지 않는 이유: 서버가 액션을 늘려도 자동으로 따라온다.
    expect(listAuditActions(ENTRIES)).toEqual(['라이선스해제', '로그인', '한도동기화', '환율수집']);
  });

  it('빈 액션은 넣지 않는다', () => {
    expect(listAuditActions([entry({ action: '' })])).toEqual([]);
  });
});

describe('countAuditFailures', () => {
  it('실패만 센다', () => {
    expect(countAuditFailures(ENTRIES)).toBe(2);
  });

  it('없으면 0이다', () => {
    expect(countAuditFailures([entry({})])).toBe(0);
  });
});
