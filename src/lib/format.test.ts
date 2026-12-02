import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatChange,
  formatCount,
  formatKrwCompact,
  formatMonthLabel,
  formatMonthTick,
  formatPercent,
  formatUsd,
  NOT_AVAILABLE,
} from './format';

describe('formatUsd', () => {
  it('천 단위 구분과 소수 두 자리를 쓴다', () => {
    expect(formatUsd(18297.71)).toBe('$18,297.71');
  });

  it('작은 금액도 0으로 뭉개지 않는다', () => {
    // 개인 사용액은 $0.37처럼 작은 경우가 많다. 반올림하면 "쓰지 않은 것"으로 보인다.
    expect(formatUsd(0.37)).toBe('$0.37');
  });

  it('compact는 소수점을 버린다 (KPI 카드용)', () => {
    expect(formatUsd(18297.71, { compact: true })).toBe('$18,298');
  });

  it('0은 0으로 표시한다 (계산 불가가 아니다)', () => {
    expect(formatUsd(0)).toBe('$0.00');
  });

  it('null·undefined·NaN은 계산 불가로 표시한다', () => {
    expect(formatUsd(null)).toBe(NOT_AVAILABLE);
    expect(formatUsd(undefined)).toBe(NOT_AVAILABLE);
    expect(formatUsd(Number.NaN)).toBe(NOT_AVAILABLE);
    expect(formatUsd(Number.POSITIVE_INFINITY)).toBe(NOT_AVAILABLE);
  });

  it('음수도 표시한다 (잔여 한도가 음수일 수 있다)', () => {
    expect(formatUsd(-25)).toBe('$-25.00');
  });
});

describe('formatKrwCompact', () => {
  it('만 단위로 줄인다', () => {
    expect(formatKrwCompact(24235133)).toBe('₩2,424만');
  });

  it('억 단위로 줄인다', () => {
    expect(formatKrwCompact(250000000)).toBe('₩2.5억');
  });

  it('만 미만은 그대로 표시한다 (경계값)', () => {
    expect(formatKrwCompact(9999)).toBe('₩9,999');
    expect(formatKrwCompact(10000)).toBe('₩1만');
  });

  it('억 경계', () => {
    expect(formatKrwCompact(99999999)).toBe('₩10,000만');
    expect(formatKrwCompact(100000000)).toBe('₩1억');
  });

  it('null은 계산 불가로 표시한다', () => {
    expect(formatKrwCompact(null)).toBe(NOT_AVAILABLE);
  });
});

describe('formatPercent', () => {
  it('비율을 백분율로 바꾼다', () => {
    expect(formatPercent(0.59)).toBe('59.0%');
    expect(formatPercent(0.345)).toBe('34.5%');
  });

  it('100%를 넘을 수 있다 (한도 초과)', () => {
    expect(formatPercent(1.5)).toBe('150.0%');
  });

  it('0%는 0%로 표시한다', () => {
    expect(formatPercent(0)).toBe('0.0%');
  });

  it('null은 0%가 아니라 계산 불가로 표시한다', () => {
    // 여기가 핵심이다. 0%로 바꾸면 "한도를 다 쓴 사람"과 "무제한인 사람"이
    // 화면에서 똑같이 보인다.
    expect(formatPercent(null)).toBe(NOT_AVAILABLE);
    expect(formatPercent(undefined)).toBe(NOT_AVAILABLE);
  });

  it('자릿수를 조절할 수 있다', () => {
    expect(formatPercent(0.59, 0)).toBe('59%');
  });
});

describe('formatCount', () => {
  it('단위를 붙인다', () => {
    expect(formatCount(333, '명')).toBe('333명');
    expect(formatCount(564, '석')).toBe('564석');
  });

  it('천 단위를 구분한다', () => {
    expect(formatCount(179441)).toBe('179,441');
  });

  it('0명은 0명으로 표시한다', () => {
    expect(formatCount(0, '명')).toBe('0명');
  });

  it('null은 계산 불가로 표시한다', () => {
    expect(formatCount(null, '명')).toBe(NOT_AVAILABLE);
  });
});

describe('formatChange', () => {
  it('증가는 + 기호와 up 방향', () => {
    expect(formatChange(0.12)).toEqual({ text: '+12.0%', direction: 'up' });
  });

  it('감소는 - 기호와 down 방향', () => {
    expect(formatChange(-0.05)).toEqual({ text: '-5.0%', direction: 'down' });
  });

  it('비교 불가는 +100%가 아니라 `신규`다', () => {
    // 처음 도입한 구독을 전부 +100%로 찍으면 실제 급증과 섞인다.
    expect(formatChange(null)).toEqual({ text: '신규', direction: 'none' });
    expect(formatChange(undefined)).toEqual({ text: '신규', direction: 'none' });
  });

  it('변화가 없으면 방향도 없다', () => {
    expect(formatChange(0)).toEqual({ text: '변화 없음', direction: 'none' });
  });
});

describe('formatMonthLabel', () => {
  it('한국어 표기로 바꾼다', () => {
    expect(formatMonthLabel('2026-11')).toBe('2026년 11월');
    expect(formatMonthLabel('2026-01')).toBe('2026년 1월');
  });

  it('형식이 다르면 입력을 그대로 돌려준다', () => {
    expect(formatMonthLabel('')).toBe('');
    expect(formatMonthLabel('2026')).toBe('2026');
  });
});

describe('formatMonthTick', () => {
  it('월만 표시한다', () => {
    expect(formatMonthTick('2026-11')).toBe('11월');
  });

  it('1월에는 연도를 함께 표시한다 (연 경계가 보이도록)', () => {
    // 가로축이 해를 넘어갈 때 표시가 없으면 12개월 추이가 한 해처럼 읽힌다.
    expect(formatMonthTick('2026-01')).toBe('2026년 1월');
  });

  it('형식이 다르면 입력을 그대로 돌려준다', () => {
    expect(formatMonthTick('bad')).toBe('bad');
  });
});

describe('formatAmount', () => {
  it('USD면 달러로 표시한다', () => {
    expect(formatAmount(18297.71, 'USD', 1324.49)).toBe('$18,297.71');
  });

  it('KRW면 환율을 곱해 원화로 표시한다', () => {
    expect(formatAmount(100, 'KRW', 1324.49)).toBe('₩132,449');
  });

  it('원화는 소수점을 쓰지 않는다', () => {
    // 1원 미만은 회계상 의미가 없다.
    expect(formatAmount(0.37, 'KRW', 1324.49)).toBe('₩490');
  });

  it('compact면 만 단위로 줄인다', () => {
    expect(formatAmount(18297.71, 'KRW', 1324.49, { compact: true })).toBe('₩2,424만');
    expect(formatAmount(18297.71, 'USD', 1324.49, { compact: true })).toBe('$18,298');
  });

  describe('환율을 모를 때', () => {
    it('원화 표시는 달러로 되돌리지 않고 계산 불가로 둔다', () => {
      // 달러 숫자를 그대로 보여주면 사용자가 그것을 원화로 읽는다. 1,300배 틀린 값을
      // 믿게 만드는 것보다 "모른다"가 낫다.
      expect(formatAmount(100, 'KRW', null)).toBe(NOT_AVAILABLE);
      expect(formatAmount(100, 'KRW', 0)).toBe(NOT_AVAILABLE);
      expect(formatAmount(100, 'KRW', -1)).toBe(NOT_AVAILABLE);
    });

    it('USD 표시는 환율과 무관하게 동작한다', () => {
      expect(formatAmount(100, 'USD', null)).toBe('$100.00');
    });
  });

  it('금액이 null이면 통화와 무관하게 계산 불가다', () => {
    expect(formatAmount(null, 'USD', 1324.49)).toBe(NOT_AVAILABLE);
    expect(formatAmount(null, 'KRW', 1324.49)).toBe(NOT_AVAILABLE);
  });

  it('0은 0으로 표시한다', () => {
    expect(formatAmount(0, 'KRW', 1324.49)).toBe('₩0');
  });
});
