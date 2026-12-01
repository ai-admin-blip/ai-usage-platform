/**
 * ===================================================================
 * 세션 — CacheService 기반
 * ===================================================================
 * **쿠키를 쓸 수 없는 이유**: 프론트(`github.io`)와 백엔드(`script.google.com`)가 교차 출처라
 * httpOnly 쿠키가 동작하지 않는다. 그래서 세션 토큰을 **요청 본문**에 실어 보낸다
 * (CLAUDE.md 2절 제약 2).
 *
 * **저장소를 시트가 아니라 CacheService로 고른 이유**
 * 세션 검증은 *모든* 인증 요청마다 일어난다. 시트에 두면 요청마다 `getValues()`가 붙어
 * 조회 응답이 통째로 느려진다. 캐시는 요청당 수 ms로 끝난다.
 * 대가는 **캐시가 비워지면 재로그인이 필요하다**는 것인데, 6시간 세션에서는 감수할 만하다.
 *
 * **세대값(epoch)으로 일괄 무효화하는 이유**
 * CacheService는 키를 나열할 수 없어서 "이 사용자의 세션 전부 삭제"가 불가능하다.
 * 그래서 사용자별 세대값을 따로 두고, 세션에 발급 당시의 세대값을 박아둔다.
 * 비밀번호를 바꾸면 세대값을 갱신해 **다른 기기의 세션까지 즉시 끊는다.**
 */

/** 세션 토큰 캐시 키 접두사. */
var SESSION_CACHE_PREFIX = 'sess:';

/** 사용자별 세대값 캐시 키 접두사. */
var SESSION_EPOCH_PREFIX = 'epoch:';

/**
 * 세션 수명(초).
 *
 * 21600초(6시간)는 `CacheService`가 허용하는 **최대값**이다. 더 길게 줄 수 없으므로
 * 근무일 하루를 덮는 선에서 이 값을 그대로 쓴다.
 */
var SESSION_TTL_SECONDS = 21600;

/**
 * 스크립트 캐시를 돌려준다.
 *
 * 사용자 캐시(`getUserCache`)가 아니라 스크립트 캐시인 이유: 웹앱이 "실행: 나"로 배포돼
 * 모든 호출이 소유자 계정으로 실행되므로, 사용자 캐시로는 호출자를 구분할 수 없다.
 * 대신 추측 불가능한 토큰으로 세션을 식별한다.
 * @returns {GoogleAppsScript.Cache.Cache} 스크립트 캐시
 */
function auth_cache_() {
  return CacheService.getScriptCache();
}

/**
 * 사용자의 현재 세대값을 읽는다.
 * @param {string} email 정규화된 사내 이메일
 * @returns {string|null} 세대값. 기록이 없으면 null
 */
function auth_readSessionEpoch_(email) {
  return auth_cache_().get(SESSION_EPOCH_PREFIX + email);
}

/**
 * 사용자의 세대값을 갱신해 **기존 세션을 전부 무효화**한다.
 *
 * 세대값의 TTL을 세션 TTL과 같게 두는 이유:
 * 세대값이 세션보다 먼저 사라지면, 무효화했던 옛 세션이 "세대 기록 없음"으로 판정돼
 * 다시 통과해버린다. 같은 TTL이면 세대값은 **항상 그 시점 이전에 발급된 모든 세션보다
 * 오래 남으므로** 그런 구멍이 생기지 않는다.
 * @param {string} email 정규화된 사내 이메일
 * @returns {string} 새 세대값
 */
function auth_bumpSessionEpoch(email) {
  var epoch = auth_randomHex_(16);
  auth_cache_().put(SESSION_EPOCH_PREFIX + email, epoch, SESSION_TTL_SECONDS);
  return epoch;
}

/**
 * 로그인에 성공한 계정으로 세션을 만든다.
 * @param {{email: string, role: string, mustChangePassword: boolean}} account 계정
 * @returns {{token: string, expiresInSeconds: number}} 발급된 토큰
 */
function auth_createSession(account) {
  var email = lib_normalizeEmail(account.email);
  var epoch = auth_readSessionEpoch_(email);
  if (epoch === null) epoch = auth_bumpSessionEpoch(email);

  // 32바이트(256비트) 난수. 추측으로 맞힐 수 없는 길이여야 한다.
  var token = auth_randomHex_(64);

  var payload = {
    email: email,
    role: account.role,
    mustChangePassword: !!account.mustChangePassword,
    epoch: epoch,
    issuedAt: new Date().getTime(),
  };

  auth_cache_().put(SESSION_CACHE_PREFIX + token, JSON.stringify(payload), SESSION_TTL_SECONDS);
  return { token: token, expiresInSeconds: SESSION_TTL_SECONDS };
}

/**
 * 토큰으로 세션을 조회한다.
 *
 * `employeeId`를 이메일과 같은 값으로 두는 이유: 명부·사용량 탭의 사용자 식별자가
 * 모두 **사내 이메일**이라 별도 ID가 존재하지 않는다 (`docs/04-sheet-spec.md`).
 * @param {*} token 세션 토큰
 * @returns {{email: string, employeeId: string, role: string, mustChangePassword: boolean, issuedAt: number}|null} 세션 또는 null
 */
function auth_readSession(token) {
  if (!token) return null;

  var raw = auth_cache_().get(SESSION_CACHE_PREFIX + String(token));
  if (raw === null) return null;

  var payload;
  try {
    payload = JSON.parse(raw);
  } catch (error) {
    return null;
  }
  if (!payload || !payload.email) return null;

  // 비밀번호 변경 등으로 세대값이 올라갔으면 이 토큰은 더 이상 유효하지 않다.
  var currentEpoch = auth_readSessionEpoch_(payload.email);
  if (currentEpoch !== null && currentEpoch !== payload.epoch) return null;

  return {
    email: payload.email,
    employeeId: payload.email,
    role: payload.role,
    mustChangePassword: !!payload.mustChangePassword,
    issuedAt: payload.issuedAt,
  };
}

/**
 * 세션 하나를 즉시 무효화한다. (로그아웃)
 * @param {*} token 세션 토큰
 * @returns {void}
 */
function auth_destroySession(token) {
  if (!token) return;
  auth_cache_().remove(SESSION_CACHE_PREFIX + String(token));
}
