import { describe, expect, it } from 'vitest';
import { DEFAULT_SORT, sortPeople, toggleSort } from './person-sort';
import type { PersonUsage } from '../types/usage';

/**
 * 테스트용 개인 집계 행을 만든다.
 * @param overrides 덮어쓸 필드
 * @returns 개인 집계 행
 */
function person(overrides: Partial<PersonUsage>): PersonUsage {
  return {
    month: '2026-11',
    subscriptionKey: 'claude-ent',
    email: 'a@thesmc.co.kr',
    name: '홍길동',
    position: 'P',
    company: '더에스엠씨',
    division: '경영본부',
    department: '총무팀',
    spendUsd: 100,
    limitUsd: 50,
    requests: 10,
    products: { Chat: 100, ClaudeCode: 0, ClaudeDesign: 0, Cowork: 0, Other: 0 },
    previousSpendUsd: 0,
    ...overrides,
  };
}

const PEOPLE: PersonUsage[] = [
  person({ name: '소현진', position: 'AM', spendUsd: 3471.68, limitUsd: 50, department: '전략셀' }),
  person({ name: '윤지호B', position: 'D', spendUsd: 2629.3, limitUsd: 981, department: '1팀' }),
  person({ name: '김웅지', position: 'P', spendUsd: 2231.92, limitUsd: null, department: '2팀' }),
];

describe('sortPeople', () => {
  it('원본을 바꾸지 않는다', () => {
    // 조회 결과를 직접 정렬하면 필터를 풀었을 때 순서가 되돌아오지 않는다.
    const original = [...PEOPLE];
    sortPeople(PEOPLE, { key: 'name', direction: 'asc' });
    expect(PEOPLE).toEqual(original);
  });

  it('기본은 사용금액 내림차순이다 (예시 이미지의 "순위별로")', () => {
    expect(sortPeople(PEOPLE).map((p) => p.name)).toEqual(['소현진', '윤지호B', '김웅지']);
    expect(DEFAULT_SORT).toEqual({ key: 'spendUsd', direction: 'desc' });
  });

  describe('문자열 열', () => {
    it('직급을 가나다순으로 정렬한다', () => {
      const sorted = sortPeople(PEOPLE, { key: 'position', direction: 'asc' });
      expect(sorted.map((p) => p.position)).toEqual(['AM', 'D', 'P']);
    });

    it('방향을 뒤집는다', () => {
      const sorted = sortPeople(PEOPLE, { key: 'position', direction: 'desc' });
      expect(sorted.map((p) => p.position)).toEqual(['P', 'D', 'AM']);
    });

    it('한글 부서를 가나다순으로 정렬한다', () => {
      const sorted = sortPeople(PEOPLE, { key: 'department', direction: 'asc' });
      expect(sorted.map((p) => p.department)).toEqual(['1팀', '2팀', '전략셀']);
    });
  });

  describe('숫자 열', () => {
    it('맞춤한도를 크기순으로 정렬한다', () => {
      const sorted = sortPeople(PEOPLE, { key: 'limitUsd', direction: 'asc' });
      expect(sorted.map((p) => p.limitUsd)).toEqual([50, 981, null]);
    });

    it('사용금액 오름차순', () => {
      const sorted = sortPeople(PEOPLE, { key: 'spendUsd', direction: 'asc' });
      expect(sorted.map((p) => p.name)).toEqual(['김웅지', '윤지호B', '소현진']);
    });

    it('한도 대비율로 정렬한다', () => {
      // 소현진 3471.68/50 = 6943%, 윤지호B 2629.3/981 = 268%, 김웅지 한도 미상
      const sorted = sortPeople(PEOPLE, { key: 'limitRatio', direction: 'desc' });
      expect(sorted.map((p) => p.name)).toEqual(['소현진', '윤지호B', '김웅지']);
    });

    it('전월 대비로 정렬한다', () => {
      const rows = [
        person({ name: '증가', spendUsd: 150, previousSpendUsd: 100 }),
        person({ name: '감소', spendUsd: 80, previousSpendUsd: 100 }),
        person({ name: '신규', spendUsd: 999, previousSpendUsd: 0 }),
      ];
      const sorted = sortPeople(rows, { key: 'changeRatio', direction: 'desc' });
      // 신규는 비율을 계산할 수 없어 뒤로 간다 (금액이 가장 커도).
      expect(sorted.map((p) => p.name)).toEqual(['증가', '감소', '신규']);
    });
  });

  describe('값을 알 수 없는 행', () => {
    it('오름차순에서도 뒤로 보낸다', () => {
      // 맨 앞에 "미상"이 몰리면 정렬을 눌렀는데 아무 정보도 안 보인다.
      const sorted = sortPeople(PEOPLE, { key: 'limitUsd', direction: 'asc' });
      expect(sorted[sorted.length - 1]?.limitUsd).toBeNull();
    });

    it('내림차순에서도 뒤로 보낸다', () => {
      const sorted = sortPeople(PEOPLE, { key: 'limitUsd', direction: 'desc' });
      expect(sorted[sorted.length - 1]?.limitUsd).toBeNull();
    });

    it('한도 0은 미상과 같게 취급한다 (분모 0)', () => {
      const rows = [
        person({ name: '한도0', limitUsd: 0, spendUsd: 10 }),
        person({ name: '정상', limitUsd: 100, spendUsd: 10 }),
      ];
      const sorted = sortPeople(rows, { key: 'limitRatio', direction: 'desc' });
      expect(sorted.map((p) => p.name)).toEqual(['정상', '한도0']);
    });

    it('전부 미상이면 금액 내림차순으로 떨어진다', () => {
      const rows = [
        person({ name: '적음', limitUsd: null, spendUsd: 10 }),
        person({ name: '많음', limitUsd: null, spendUsd: 999 }),
      ];
      const sorted = sortPeople(rows, { key: 'limitUsd', direction: 'asc' });
      expect(sorted.map((p) => p.name)).toEqual(['많음', '적음']);
    });
  });

  it('동점은 금액 큰 쪽을 위로 둔다', () => {
    // 직급처럼 같은 값이 많은 열은 2차 기준이 없으면 순서가 들쭉날쭉해 보인다.
    const rows = [
      person({ name: '적게', position: 'P', spendUsd: 10 }),
      person({ name: '많이', position: 'P', spendUsd: 500 }),
    ];
    expect(sortPeople(rows, { key: 'position', direction: 'asc' }).map((p) => p.name)).toEqual([
      '많이',
      '적게',
    ]);
    // 방향을 뒤집어도 2차 기준은 뒤집히지 않는다.
    expect(sortPeople(rows, { key: 'position', direction: 'desc' }).map((p) => p.name)).toEqual([
      '많이',
      '적게',
    ]);
  });

  it('빈 배열도 안전하다', () => {
    expect(sortPeople([])).toEqual([]);
  });
});

describe('toggleSort', () => {
  it('같은 열을 다시 누르면 방향이 뒤집힌다', () => {
    expect(toggleSort({ key: 'spendUsd', direction: 'desc' }, 'spendUsd')).toEqual({
      key: 'spendUsd',
      direction: 'asc',
    });
  });

  it('숫자 열은 처음에 내림차순으로 시작한다', () => {
    // 금액·사용률은 "많이 쓴 쪽"을 먼저 보려고 누른다.
    expect(toggleSort({ key: 'name', direction: 'asc' }, 'spendUsd')).toEqual({
      key: 'spendUsd',
      direction: 'desc',
    });
    expect(toggleSort({ key: 'name', direction: 'asc' }, 'limitRatio').direction).toBe('desc');
  });

  it('문자열 열은 처음에 오름차순으로 시작한다', () => {
    // 이름·부서는 가나다순이 자연스럽다.
    expect(toggleSort({ key: 'spendUsd', direction: 'desc' }, 'name')).toEqual({
      key: 'name',
      direction: 'asc',
    });
    expect(toggleSort({ key: 'spendUsd', direction: 'desc' }, 'position').direction).toBe('asc');
  });
});
