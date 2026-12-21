/**
 * 「아이디 저장」에 쓰는 사내 이메일 보관소.
 *
 * **세션 토큰과 달리 `localStorage`인 이유**
 * 탭을 닫으면 사라지는 `sessionStorage`에 두면 「저장」이라는 말이 무의미하다.
 * 세션 토큰을 `sessionStorage`에 두는 판단(`session-storage.ts`)은 그대로다 —
 * 둘은 성격이 다르다. 여기 담기는 것은 **자격증명이 아니라 사내 이메일**이고,
 * 그 값만으로는 아무것도 할 수 없다. 로그인에는 비밀번호가 여전히 필요하다.
 *
 * ⚠️ **비밀번호는 여기에도 어디에도 담지 않는다** (CLAUDE.md §5.5).
 * `localStorage`는 같은 기기를 쓰는 누구나 개발자도구로 그대로 읽을 수 있다.
 * 비밀번호 저장은 **브라우저의 비밀번호 관리자**가 할 일이고, 로그인 폼은
 * 이미 그쪽이 알아보는 모양을 갖추고 있다(`autocomplete="current-password"`).
 *
 * ⚠️ 공용 PC에서는 **마지막 사람의 이메일이 다음 사람에게 보인다.** 그래서
 * 기본값이 꺼짐이고, 체크를 풀면 그 자리에서 지운다.
 */

/** 저장할 이메일의 키. */
const REMEMBERED_EMAIL_KEY = 'ai-usage-platform.remembered-email';

/**
 * 저장해 둔 사내 이메일을 읽는다.
 *
 * `try/catch`로 감싸는 이유: 사생활 보호 모드나 저장소 차단 설정에서 접근 자체가
 * 예외를 던진다. 그 경우 "저장된 것이 없음"으로 보고 빈 칸에서 시작해야 한다 —
 * 여기서 예외가 올라가면 **로그인 화면 자체가 뜨지 않는다.**
 * @returns 저장된 이메일. 없거나 읽을 수 없으면 null
 */
export function readRememberedEmail(): string | null {
  try {
    const saved = window.localStorage.getItem(REMEMBERED_EMAIL_KEY);
    return saved !== null && saved.length > 0 ? saved : null;
  } catch {
    return null;
  }
}

/**
 * 사내 이메일을 저장한다.
 *
 * 빈 값이면 저장하지 않고 **지운다.** 빈 문자열을 남겨 두면 다음 방문에
 * 「저장된 것이 있다」로 읽혀 체크박스가 켜진 채 칸은 비어 있는 상태가 된다.
 * @param email 저장할 사내 이메일
 * @returns 없음
 */
export function writeRememberedEmail(email: string): void {
  const trimmed = email.trim();
  if (trimmed.length === 0) {
    clearRememberedEmail();
    return;
  }
  try {
    window.localStorage.setItem(REMEMBERED_EMAIL_KEY, trimmed);
  } catch {
    // 저장에 실패해도 이번 로그인은 된다. 다음 방문에 빈 칸으로 시작할 뿐이다.
  }
}

/**
 * 저장해 둔 사내 이메일을 지운다.
 * @returns 없음
 */
export function clearRememberedEmail(): void {
  try {
    window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  } catch {
    // 지우지 못해도 화면은 동작해야 한다.
  }
}
