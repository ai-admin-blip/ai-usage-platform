/**
 * 세션 토큰 보관소.
 *
 * **`localStorage`가 아니라 `sessionStorage`인 이유**
 * 토큰이 탭을 닫으면 사라진다. 공용 PC(회의실·공유 단말)에서 로그아웃을 잊어도
 * 브라우저를 닫으면 접근이 끊긴다. 세션 자체가 6시간짜리라 영속 저장의 이점도 작다.
 *
 * **왜 토큰을 JS에서 읽을 수 있는 곳에 두는가**
 * 원칙적으로는 httpOnly 쿠키가 낫지만, 프론트(`github.io`)와 백엔드(`script.google.com`)가
 * 교차 출처라 쿠키가 동작하지 않는다 (CLAUDE.md 2절 제약 2). 대신
 * 시트 값·사용자 입력을 `innerHTML`에 넣지 않아 XSS 경로를 차단하는 쪽으로 막는다 (5절 6항).
 */

/** 세션 토큰을 저장하는 키. */
const SESSION_TOKEN_KEY = 'ai-usage-platform.session-token';

/**
 * 저장된 세션 토큰을 읽는다.
 *
 * `try/catch`로 감싸는 이유: 사생활 보호 모드나 저장소 차단 설정에서 `sessionStorage`
 * 접근 자체가 예외를 던진다. 그 경우 "로그인 안 된 상태"로 취급해 화면이 뜨기는 해야 한다.
 * @returns 저장된 토큰. 없거나 저장소에 접근할 수 없으면 null
 */
export function readSessionToken(): string | null {
  try {
    const token = window.sessionStorage.getItem(SESSION_TOKEN_KEY);
    return token !== null && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

/**
 * 세션 토큰을 저장한다.
 * @param token 저장할 토큰
 * @returns 없음
 */
export function writeSessionToken(token: string): void {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // 저장에 실패해도 현재 탭의 메모리 상태로는 동작한다. 새로고침 시 다시 로그인하게 된다.
  }
}

/**
 * 세션 토큰을 지운다.
 * @returns 없음
 */
export function clearSessionToken(): void {
  try {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // 지울 수 없어도 서버 쪽 세션은 로그아웃 요청으로 이미 무효화된다.
  }
}
