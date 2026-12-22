import { describe, expect, it } from 'vitest';
import {
  calculateAdoptionRate,
  calculateLimitUsage,
  calculateShare,
  comparePeriods,
  convertUsdToKrw,
  monthRange,
  OTHER_SLICE_LABEL,
  previousMonth,
  resolveCurrentMonth,
  sameMonthLastYear,
  toShareSlices,
} from './usage-metrics';
import type { SpendLimit } from '../types/domain';

const UNLIMITED: SpendLimit = { kind: 'unlimited' };
const UNASSIGNED: SpendLimit = { kind: 'unassigned' };
const ZERO: SpendLimit = { kind: 'zero' };

/**
 * 금액 한도를 만든다.
 * @param limitUsd 한도 금액 (USD)
 * @returns 금액 한도
 */
function amount(limitUsd: number): SpendLimit {
  return { kind: 'amount', limitUsd };
}

describe('calculateLimitUsage', () => {
  it('한도 안에서 쓰면 비율과 잔여를 계산한다', () => {
    expect(calculateLimitUsage(30, amount(50))).toEqual({
      spendUsd: 30,
      limitUsd: 50,
      ratio: 0.6,
      remainingUsd: 20,
      state: 'within',
    });
  });

  it('한도와 정확히 같으면 초과가 아니다 (경계값)', () => {
    const result = calculateLimitUsage(50, amount(50));
    expect(result.ratio).toBe(1);
    expect(result.remainingUsd).toBe(0);
    // 100%는 **아직 초과가 아니다.** 다만 80%를 넘었으므로 검토 대상이다 (Q-43).
    expect(result.state).toBe('review');
  });

  describe('검토 필요 기준선 80% (Q-43)', () => {
    it('정확히 80%면 검토 필요다 (경계값)', () => {
      // 이상(>=)으로 두는 이유: 기준선 위에 정확히 걸친 사람을 놓치면 기준선의 뜻이 없다.
      expect(calculateLimitUsage(40, amount(50)).state).toBe('review');
    });

    it('80% 바로 아래는 정상이다', () => {
      expect(calculateLimitUsage(39.99, amount(50)).state).toBe('within');
    });

    it('초과는 검토 필요가 아니라 초과로 남는다', () => {
      // 둘을 섞으면 "이미 넘은 사람"과 "아직 안 넘은 사람"을 골라낼 수 없다.
      expect(calculateLimitUsage(50.01, amount(50)).state).toBe('over');
    });

    it('무제한·미배정은 검토 대상이 아니다', () => {
      // 한도를 0으로 접어 비율을 만들면 무제한인 사람이 전부 초과로 보인다.
      expect(calculateLimitUsage(9999, { kind: 'unlimited' }).state).toBe('unlimited');
      expect(calculateLimitUsage(9999, { kind: 'unassigned' }).state).toBe('unassigned');
    });
  });

  it('한도를 넘으면 초과로 보고 잔여가 음수가 된다', () => {
    const result = calculateLimitUsage(75, amount(50));
    expect(result.ratio).toBe(1.5);
    expect(result.remainingUsd).toBe(-25);
    expect(result.state).toBe('over');
  });

  it('사용액 0도 정상 계산한다 (경계값)', () => {
    expect(calculateLimitUsage(0, amount(50))).toEqual({
      spendUsd: 0,
      limitUsd: 50,
      ratio: 0,
      remainingUsd: 50,
      state: 'within',
    });
  });

  describe('비율을 계산할 수 없는 경우', () => {
    it('무제한은 ratio가 null이고 0이 아니다', () => {
      // 0을 돌려주면 화면에 "0%"로 찍혀 한도를 다 쓴 것과 구분되지 않는다.
      expect(calculateLimitUsage(999, UNLIMITED)).toEqual({
        spendUsd: 999,
        limitUsd: null,
        ratio: null,
        remainingUsd: null,
        state: 'unlimited',
      });
    });

    it('미배정(공백)은 unassigned로 구분한다', () => {
      const result = calculateLimitUsage(0, UNASSIGNED);
      expect(result.state).toBe('unassigned');
      expect(result.ratio).toBeNull();
      expect(result.limitUsd).toBeNull();
    });

    it('미배정과 한도 0을 구분한다 (Q-4)', () => {
      // 좌석이 없는 사람과 좌석은 있으나 한도가 0인 사람은 경고 대상이 다르다.
      expect(calculateLimitUsage(0, UNASSIGNED).state).toBe('unassigned');
      expect(calculateLimitUsage(0, ZERO).state).toBe('zeroLimit');
    });
  });

  describe('한도 0 (분모 0)', () => {
    it('사용액이 없으면 zeroLimit', () => {
      expect(calculateLimitUsage(0, ZERO)).toEqual({
        spendUsd: 0,
        limitUsd: 0,
        ratio: null,
        remainingUsd: 0,
        state: 'zeroLimit',
      });
    });

    it('사용액이 있으면 초과로 보고 ratio는 null이다 (Infinity 금지)', () => {
      // Infinity는 JSON 직렬화에서 null이 되어 "계산 불가"와 구분되지 않는다.
      const result = calculateLimitUsage(10, ZERO);
      expect(result.state).toBe('over');
      expect(result.ratio).toBeNull();
      expect(result.remainingUsd).toBe(-10);
    });

    it('amount로 들어온 0도 같게 처리한다 (방어)', () => {
      expect(calculateLimitUsage(10, amount(0)).state).toBe('over');
      expect(calculateLimitUsage(10, amount(-5)).state).toBe('over');
    });
  });

  it('사용액이 숫자가 아니면 0으로 본다', () => {
    expect(calculateLimitUsage(Number.NaN, amount(50)).spendUsd).toBe(0);
    expect(calculateLimitUsage(Number.POSITIVE_INFINITY, amount(50)).spendUsd).toBe(0);
  });
});

describe('calculateAdoptionRate', () => {
  it('좌석 대비 사용 인원 비율을 돌려준다', () => {
    expect(calculateAdoptionRate(210, 420)).toBe(0.5);
  });

  it('좌석이 0이면 null이다 (명부 좌석이 전부 비어 있던 Q-15 상황)', () => {
    // 0을 돌려주면 "아무도 안 쓴다"로 보이지만 사실은 셀 수 없는 것이다.
    expect(calculateAdoptionRate(10, 0)).toBeNull();
  });

  it('좌석이 음수면 null이다', () => {
    expect(calculateAdoptionRate(10, -5)).toBeNull();
  });

  it('좌석보다 사용자가 많으면 1을 넘는다', () => {
    expect(calculateAdoptionRate(25, 20)).toBe(1.25);
  });

  it('사용자가 0이면 0이다 (null이 아니다)', () => {
    expect(calculateAdoptionRate(0, 420)).toBe(0);
  });
});

describe('calculateShare', () => {
  it('전체 대비 비중을 돌려준다', () => {
    expect(calculateShare(25, 100)).toBe(0.25);
  });

  it('전체가 0이면 null이다 (분모 0)', () => {
    expect(calculateShare(0, 0)).toBeNull();
  });

  it('부분이 0이면 0이다', () => {
    expect(calculateShare(0, 100)).toBe(0);
  });
});

describe('comparePeriods', () => {
  it('증가를 계산한다', () => {
    expect(comparePeriods(150, 100)).toEqual({
      currentUsd: 150,
      previousUsd: 100,
      deltaUsd: 50,
      changeRatio: 0.5,
    });
  });

  it('감소를 음수로 계산한다', () => {
    const result = comparePeriods(80, 100);
    expect(result.deltaUsd).toBe(-20);
    expect(result.changeRatio).toBeCloseTo(-0.2);
  });

  it('지난 기간이 0이면 changeRatio가 null이다', () => {
    // 신규 도입을 전부 "+100%"로 찍으면 실제 급증과 섞인다.
    expect(comparePeriods(100, 0)).toEqual({
      currentUsd: 100,
      previousUsd: 0,
      deltaUsd: 100,
      changeRatio: null,
    });
  });

  it('양쪽 다 0이면 증감이 없다', () => {
    expect(comparePeriods(0, 0)).toEqual({
      currentUsd: 0,
      previousUsd: 0,
      deltaUsd: 0,
      changeRatio: null,
    });
  });

  it('이번 기간이 0이면 -100%다', () => {
    expect(comparePeriods(0, 100).changeRatio).toBe(-1);
  });

  it('숫자가 아닌 입력은 0으로 본다', () => {
    expect(comparePeriods(Number.NaN, 100).currentUsd).toBe(0);
    expect(comparePeriods(100, Number.POSITIVE_INFINITY)).toEqual({
      currentUsd: 100,
      previousUsd: 0,
      deltaUsd: 100,
      changeRatio: null,
    });
  });
});

describe('convertUsdToKrw', () => {
  it('환율을 곱한다', () => {
    expect(convertUsdToKrw(100, 1400)).toBe(140000);
  });

  it('환율이 0 이하면 null이다', () => {
    // 환율 칸에 50이 잘못 들어가 있던 사례가 있어 범위 검증은 저장소가 따로 한다.
    expect(convertUsdToKrw(100, 0)).toBeNull();
    expect(convertUsdToKrw(100, -1)).toBeNull();
  });
});

describe('toShareSlices', () => {
  const ENTRIES = [
    { label: 'Sonnet', value: 50 },
    { label: 'Opus', value: 30 },
    { label: 'Haiku', value: 15 },
    { label: 'Legacy', value: 5 },
  ];

  it('금액 내림차순으로 정렬하고 비중을 계산한다', () => {
    const slices = toShareSlices(ENTRIES);
    expect(slices.map((slice) => slice.label)).toEqual(['Sonnet', 'Opus', 'Haiku', 'Legacy']);
    expect(slices[0]?.share).toBe(0.5);
  });

  it('비중의 합이 1이다', () => {
    const total = toShareSlices(ENTRIES).reduce((sum, slice) => sum + (slice.share ?? 0), 0);
    expect(total).toBeCloseTo(1);
  });

  it('같은 label은 합산한다 (같은 모델이 제품별로 여러 행에 나뉜다)', () => {
    const slices = toShareSlices([
      { label: 'Sonnet', value: 30 },
      { label: 'Sonnet', value: 20 },
    ]);
    expect(slices).toEqual([{ label: 'Sonnet', value: 50, share: 1 }]);
  });

  it('상위 N개 외는 기타로 모으고 마지막에 둔다', () => {
    const slices = toShareSlices(ENTRIES, 3);
    expect(slices.map((slice) => slice.label)).toEqual(['Sonnet', 'Opus', OTHER_SLICE_LABEL]);
    expect(slices[2]?.value).toBe(20); // Haiku 15 + Legacy 5
  });

  it('항목 수가 한도 이하이면 기타를 만들지 않는다 (경계값)', () => {
    const slices = toShareSlices(ENTRIES, 4);
    expect(slices).toHaveLength(4);
    expect(slices.map((slice) => slice.label)).not.toContain(OTHER_SLICE_LABEL);
  });

  it('maxSlices가 0 이하이면 자르지 않는다', () => {
    expect(toShareSlices(ENTRIES, 0)).toHaveLength(4);
    expect(toShareSlices(ENTRIES, -1)).toHaveLength(4);
  });

  it('전체가 0이면 비중이 null이다', () => {
    const slices = toShareSlices([{ label: 'A', value: 0 }]);
    expect(slices[0]?.share).toBeNull();
  });

  it('빈 배열은 빈 배열을 돌려준다', () => {
    expect(toShareSlices([])).toEqual([]);
  });

  it('빈 label은 미상으로 바꾼다', () => {
    expect(toShareSlices([{ label: '', value: 10 }])[0]?.label).toBe('미상');
  });
});

describe('previousMonth', () => {
  it('같은 해 안에서는 월만 줄인다', () => {
    expect(previousMonth('2026-07')).toBe('2026-06');
  });

  it('1월이면 전해 12월이 된다 (연 경계)', () => {
    // Date를 쓰면 시간대에 따라 월이 하루씩 밀려 11월이 나오는 사고가 난다.
    expect(previousMonth('2026-01')).toBe('2025-12');
  });

  it('두 자리 月 표기를 유지한다', () => {
    expect(previousMonth('2026-11')).toBe('2026-10');
    expect(previousMonth('2026-10')).toBe('2026-09');
  });

  it('형식이 틀리면 던진다', () => {
    expect(() => previousMonth('2026-1')).toThrow('YYYY-MM');
    expect(() => previousMonth('202601')).toThrow('YYYY-MM');
    expect(() => previousMonth('')).toThrow('YYYY-MM');
  });

  it('월이 범위를 벗어나면 던진다', () => {
    expect(() => previousMonth('2026-13')).toThrow('01~12');
    expect(() => previousMonth('2026-00')).toThrow('01~12');
  });
});

describe('sameMonthLastYear', () => {
  it('연도만 1 줄인다', () => {
    expect(sameMonthLastYear('2026-07')).toBe('2025-07');
    expect(sameMonthLastYear('2026-01')).toBe('2025-01');
  });
});

describe('monthRange', () => {
  it('양끝을 포함해 오름차순으로 돌려준다', () => {
    expect(monthRange('2026-09', '2026-12')).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
  });

  it('연 경계를 넘는다', () => {
    expect(monthRange('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('같은 달이면 1개다 (경계값)', () => {
    expect(monthRange('2026-03', '2026-03')).toEqual(['2026-03']);
  });

  it('시작이 끝보다 뒤면 빈 배열이다', () => {
    expect(monthRange('2026-05', '2026-03')).toEqual([]);
  });

  it('최근 6개월을 만들 수 있다 (임직원 포털 추이)', () => {
    expect(monthRange('2026-07', '2026-12')).toHaveLength(6);
  });
});

describe('resolveCurrentMonth', () => {
  it('전월이 아니라 당월을 돌려준다', () => {
    // 기본 선택값도 목록 상한도 당월이다 (Q-99). 전에는 기본값만 전월이었는데,
    // 달의 나머지 29일 동안 **지난달이 최신인 줄 알고 보는** 사고가 났다.
    expect(resolveCurrentMonth(new Date(2026, 10, 15))).toBe('2026-11');
  });

  it('1월에도 그해 1월이다 (연 경계)', () => {
    expect(resolveCurrentMonth(new Date(2026, 0, 5))).toBe('2026-01');
  });

  it('두 자리 월 표기를 유지한다', () => {
    expect(resolveCurrentMonth(new Date(2026, 1, 1))).toBe('2026-02');
    expect(resolveCurrentMonth(new Date(2026, 9, 1))).toBe('2026-10');
  });

  it('달의 1일에도 당월이다 — 빈 화면이 되더라도 고른 달이 맞아야 한다', () => {
    // 달 초에는 집계가 적다. 그래도 전월로 밀지 않는다: 빈 화면은 월 선택으로
    // 한 번 되돌릴 수 있지만, **틀린 달을 보고 있다는 것**은 화면이 말해주지 않는다.
    expect(resolveCurrentMonth(new Date(2026, 11, 1))).toBe('2026-12');
  });
});
