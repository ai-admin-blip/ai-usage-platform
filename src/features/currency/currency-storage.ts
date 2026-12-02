import { CURRENCIES, type Currency } from '../../lib/format';

/** 표시 통화 선택을 저장하는 키. */
const CURRENCY_KEY = 'ai-usage-platform.currency';

/**
 * 저장된 표시 통화를 읽는다.
 *
 * 세션이 아니라 `localStorage`인 이유: 이것은 **보기 편의 설정**이지 자격증명이 아니다.
 * 탭을 닫을 때마다 달러로 돌아가면 원화로 보는 사람이 매번 다시 눌러야 한다.
 * (세션 토큰은 공용 PC 대비로 `sessionStorage`에 둔다 — 성격이 다르다.)
 *
 * `try/catch`로 감싸는 이유: 사생활 보호 모드나 저장소 차단 설정에서 접근 자체가
 * 예외를 던진다. 그 경우 기본값으로 동작해야 화면이 뜬다.
 * @returns 저장된 통화. 없거나 읽을 수 없으면 `USD`
 */
export function readCurrency(): Currency {
  try {
    const saved = window.localStorage.getItem(CURRENCY_KEY);
    // 저장된 값이 통화 목록에 없으면(옛 값·손상) 기본값으로 떨어뜨린다.
    return CURRENCIES.find((currency) => currency === saved) ?? 'USD';
  } catch {
    return 'USD';
  }
}

/**
 * 표시 통화를 저장한다.
 * @param currency 저장할 통화
 * @returns 없음
 */
export function writeCurrency(currency: Currency): void {
  try {
    window.localStorage.setItem(CURRENCY_KEY, currency);
  } catch {
    // 저장에 실패해도 현재 탭에서는 동작한다. 다음 방문에 기본값으로 돌아갈 뿐이다.
  }
}
