/**
 * ===================================================================
 * 권한 검사 (RBAC)
 * ===================================================================
 * 모든 응답은 **서버에서** 권한 범위로 걸러야 한다. 프론트에서 메뉴를 숨기는 것은
 * 권한 통제가 아니다 (CLAUDE.md 5절 3항).
 */

/**
 * 역할 정의.
 *
 * `MANAGER`(본부장)는 D-3으로 **보류**된 상태다. 지금 넣지 않되,
 * 등급 비교를 `ROLE_RANK` 숫자로 해두면 나중에 중간 등급을 **기존 코드 수정 없이** 끼워 넣을 수 있다.
 */
var ROLES = {
  ADMIN: 'ADMIN',
  EMPLOYEE: 'EMPLOYEE',
};

/**
 * 역할의 권한 등급. 큰 값이 상위 역할이다.
 *
 * 숫자로 둔 이유: `role === 'ADMIN'` 비교가 코드 곳곳에 흩어지면 역할을 추가할 때
 * 전부 찾아 고쳐야 한다. 등급 비교면 추가 역할에 숫자만 부여하면 된다.
 */
var ROLE_RANK = {
  ADMIN: 100,
  EMPLOYEE: 10,
};

/** 인증·권한 오류 코드. 프론트가 화면 전환(로그인·잠금·비번변경)에 쓰는 값이다. */
var AUTH_ERRORS = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  PASSWORD_POLICY: 'PASSWORD_POLICY',
  ACCOUNT_EXISTS: 'ACCOUNT_EXISTS',
  ACCOUNT_NOT_FOUND: 'ACCOUNT_NOT_FOUND',
};

/**
 * 코드를 가진 오류를 만든다.
 *
 * `doPost`가 `error.code`를 보고 그대로 응답 코드로 내보낸다. 코드 없는 오류는
 * `INTERNAL_ERROR`로 뭉뚱그려지므로, **사용자에게 보여줄 오류에는 반드시 코드를 붙인다.**
 * @param {string} code `AUTH_ERRORS`의 값
 * @param {string} message 사용자에게 보여줄 메시지
 * @returns {Error} 코드가 붙은 오류 객체
 */
function auth_error_(code, message) {
  var error = new Error(message);
  error.code = code;
  return error;
}

/**
 * 역할 문자열을 정규화한다. 알 수 없는 값은 최소 권한으로 떨어뜨린다.
 *
 * 기본값을 `EMPLOYEE`로 두는 이유: 시트의 `역할` 칸이 비어 있거나 오타일 때
 * 관리자 권한이 부여되면 안 된다. **모르면 좁게**가 기본이다.
 * @param {*} value 시트에 적힌 역할 값
 * @returns {string} `ROLES`의 값
 */
function auth_normalizeRole(value) {
  var text = lib_cleanText(value).toUpperCase();
  return ROLE_RANK[text] === undefined ? ROLES.EMPLOYEE : text;
}

/**
 * 세션의 역할이 요구 등급 이상인지 확인한다.
 * @param {Object|null} session 세션
 * @param {string} required 요구 역할 (`ROLES`의 값)
 * @returns {boolean} 충족하면 true
 */
function auth_hasRole(session, required) {
  if (!session) return false;
  var actual = ROLE_RANK[auth_normalizeRole(session.role)];
  var needed = ROLE_RANK[required];
  if (actual === undefined || needed === undefined) return false;
  return actual >= needed;
}

/**
 * 요구 역할을 충족하지 못하면 오류를 던진다.
 * @param {Object|null} session 세션
 * @param {string} required 요구 역할
 * @returns {void}
 * @throws {Error} 세션이 없으면 `UNAUTHORIZED`, 등급이 모자라면 `FORBIDDEN`
 */
function auth_requireRole(session, required) {
  if (!session) {
    throw auth_error_(AUTH_ERRORS.UNAUTHORIZED, '로그인이 필요합니다.');
  }
  if (!auth_hasRole(session, required)) {
    throw auth_error_(AUTH_ERRORS.FORBIDDEN, '이 작업을 수행할 권한이 없습니다.');
  }
}

/**
 * 조회 대상 이메일을 **권한 범위 안으로 강제**한다.
 *
 * 임직원이 타인의 `employeeId`를 넣어 보내도 본인 데이터만 받도록, 요청 값을 믿지 않고
 * 세션의 이메일로 덮어쓴다. 관리자는 지정한 대상을 그대로 쓴다.
 * (로드맵 스텝 4 DoD: "타인 employeeId를 넣어도 본인 데이터만 반환")
 * @param {Object} session 세션
 * @param {*} requestedEmail 요청이 지정한 대상 이메일
 * @returns {string} 실제로 조회해야 할 이메일
 * @throws {Error} 세션이 없으면 `UNAUTHORIZED`
 */
function auth_resolveTargetEmail(session, requestedEmail) {
  if (!session) {
    throw auth_error_(AUTH_ERRORS.UNAUTHORIZED, '로그인이 필요합니다.');
  }
  if (!auth_hasRole(session, ROLES.ADMIN)) return session.email;

  var requested = lib_normalizeEmail(requestedEmail);
  return requested === '' ? session.email : requested;
}
