/**
 * ===================================================================
 * 인증 서비스 — 로그인 / 로그아웃 / 비밀번호 변경
 * ===================================================================
 * 기존 GAS에는 인증 자체가 없어서 URL을 아는 누구나 조직 데이터를 볼 수 있었다.
 * 여기가 그 입구를 막는 유일한 지점이다.
 *
 * 설계 원칙
 *   - 실패 사유를 **구분해서 알려주지 않는다.** "없는 계정"과 "틀린 비밀번호"를 구분해 주면
 *     어떤 이메일이 등록돼 있는지 알아낼 수 있다(사용자 열거).
 *   - 로그인 성공·실패 **모두** 감사 로그에 남긴다 (로드맵 스텝 4 DoD).
 */

/** 연속 실패 허용 횟수. 초과하면 잠근다. */
var LOGIN_MAX_ATTEMPTS = 5;

/** 잠금 지속 시간(분). */
var LOGIN_LOCKOUT_MINUTES = 15;

/**
 * 계정이 없을 때 시간을 맞추기 위해 쓰는 더미 솔트.
 *
 * 비밀이 아니다. 존재하지 않는 계정에서도 해시 계산 시간을 **똑같이 소모**해,
 * 응답 시간 차이로 등록 여부를 알아내지 못하게 하는 용도다.
 */
var AUTH_DUMMY_SALT = 'ZHVtbXlzYWx0Zm9ydGltaW5n';

/** 감사 로그에 남기는 인증 액션 이름. */
var AUTH_ACTIONS = {
  LOGIN: '로그인',
  LOGOUT: '로그아웃',
  PASSWORD_CHANGE: '비밀번호변경',
};

/**
 * 스크립트 락을 잡고 함수를 실행한다.
 *
 * 왜 필요한가: 같은 계정으로 동시에 로그인에 실패하면 두 실행이 같은 실패 횟수를 읽고
 * 같은 값을 써서 **한 번의 실패가 사라진다.** 잠금 정책이 뚫리는 경로라 읽기-수정-쓰기를 직렬화한다.
 * 해시 계산은 락 밖에서 끝내므로 전사 로그인이 줄 서지 않는다.
 * @param {Function} action 락 안에서 실행할 함수
 * @returns {*} `action`의 반환값
 */
function auth_withLock_(action) {
  var lock = LockService.getScriptLock();
  var acquired = false;
  try {
    acquired = lock.tryLock(10000);
    return action();
  } finally {
    if (acquired) lock.releaseLock();
  }
}

/**
 * 계정이 잠겨 있으면 남은 시간과 함께 오류를 던진다.
 * @param {Object} account 계정
 * @returns {void}
 * @throws {Error} 잠금 중이면 `ACCOUNT_LOCKED`
 */
function auth_assertNotLocked_(account) {
  if (account.lockedUntil === null) return;

  var remainingMs = account.lockedUntil.getTime() - new Date().getTime();
  if (remainingMs <= 0) return;

  var minutes = Math.ceil(remainingMs / 60000);
  throw auth_error_(
    AUTH_ERRORS.ACCOUNT_LOCKED,
    '로그인 시도 횟수를 초과했습니다. ' + minutes + '분 후 다시 시도하세요.',
  );
}

/**
 * 로그인 실패를 기록하고, 한도를 넘으면 계정을 잠근다.
 * @param {Object} account 계정
 * @param {string} requestId 추적용 요청 ID
 * @returns {void}
 */
function auth_recordFailure_(account, requestId) {
  auth_withLock_(function () {
    var fresh = repo_findAccount(account.email);
    if (fresh === null) return;

    var failCount = fresh.failCount + 1;
    var patch = {};
    patch[ACCOUNT_HEADERS.FAIL_COUNT] = failCount;

    if (failCount >= LOGIN_MAX_ATTEMPTS) {
      patch[ACCOUNT_HEADERS.LOCKED_UNTIL] = new Date(
        new Date().getTime() + LOGIN_LOCKOUT_MINUTES * 60000,
      );
    }
    repo_updateAccount(fresh.rowNumber, patch);
  });

  repo_tryAppendAudit(
    {
      actor: account.email,
      action: AUTH_ACTIONS.LOGIN,
      targetEmail: account.email,
      result: AUDIT_RESULT.FAILURE,
      errorMessage: '비밀번호 불일치',
    },
    requestId,
  );
}

/**
 * 로그인한다.
 * @param {{email: *, password: *}} payload 요청 본문
 * @param {string} requestId 추적용 요청 ID
 * @returns {{token: string, expiresInSeconds: number, user: Object}} 세션 토큰과 사용자 정보
 * @throws {Error} `INVALID_CREDENTIALS` / `ACCOUNT_LOCKED`
 */
function svc_login(payload, requestId) {
  var email = lib_normalizeEmail(payload && payload.email);
  var password = String((payload && payload.password) || '');

  // 빈 입력은 어떤 계정과도 일치할 수 없으므로 시트를 읽지도, 해시를 계산하지도 않고 거부한다.
  // 타이밍을 맞출 필요가 없는 이유: 빈 비밀번호로는 애초에 로그인이 불가능하므로
  // 응답이 빨라도 **계정 존재 여부에 대한 정보가 새지 않는다.**
  if (email === '' || password === '') {
    repo_tryAppendAudit(
      {
        actor: email || '(미입력)',
        action: AUTH_ACTIONS.LOGIN,
        targetEmail: email,
        result: AUDIT_RESULT.FAILURE,
        errorMessage: '이메일 또는 비밀번호 미입력',
      },
      requestId,
    );
    throw auth_error_(AUTH_ERRORS.INVALID_CREDENTIALS, '이메일 또는 비밀번호가 올바르지 않습니다.');
  }

  var account = repo_findAccount(email);

  if (account === null || account.passwordHash === '') {
    // 존재하지 않는 계정에서도 같은 시간을 소모한다(사용자 열거 방지).
    auth_deriveKey(password, AUTH_DUMMY_SALT, PASSWORD_ITERATIONS);
    repo_tryAppendAudit(
      {
        actor: email || '(미입력)',
        action: AUTH_ACTIONS.LOGIN,
        targetEmail: email,
        result: AUDIT_RESULT.FAILURE,
        errorMessage: account === null ? '등록되지 않은 계정' : '비밀번호 미설정',
      },
      requestId,
    );
    throw auth_error_(AUTH_ERRORS.INVALID_CREDENTIALS, '이메일 또는 비밀번호가 올바르지 않습니다.');
  }

  auth_assertNotLocked_(account);

  if (!auth_verifyPassword(password, account.salt, account.passwordHash)) {
    auth_recordFailure_(account, requestId);
    throw auth_error_(AUTH_ERRORS.INVALID_CREDENTIALS, '이메일 또는 비밀번호가 올바르지 않습니다.');
  }

  var patch = {};
  patch[ACCOUNT_HEADERS.FAIL_COUNT] = 0;
  patch[ACCOUNT_HEADERS.LOCKED_UNTIL] = '';
  patch[ACCOUNT_HEADERS.LAST_LOGIN_AT] = new Date();

  // 반복 횟수를 올린 뒤 처음 로그인한 계정은 이때 재해시한다.
  // 평문을 알 수 있는 시점이 로그인 순간뿐이라, 여기서 하지 않으면 영영 옛 파라미터로 남는다.
  if (auth_needsRehash(account.passwordHash)) {
    var newSalt = auth_generateSalt();
    patch[ACCOUNT_HEADERS.SALT] = newSalt;
    patch[ACCOUNT_HEADERS.HASH] = auth_encodePasswordHash(password, newSalt);
  }

  repo_updateAccount(account.rowNumber, patch);

  var role = auth_normalizeRole(account.role);
  var session = auth_createSession({
    email: account.email,
    role: role,
    mustChangePassword: account.mustChangePassword,
  });

  repo_tryAppendAudit(
    {
      actor: account.email,
      action: AUTH_ACTIONS.LOGIN,
      targetEmail: account.email,
      result: AUDIT_RESULT.SUCCESS,
      after: role,
    },
    requestId,
  );

  return {
    token: session.token,
    expiresInSeconds: session.expiresInSeconds,
    user: {
      email: account.email,
      role: role,
      mustChangePassword: account.mustChangePassword,
    },
  };
}

/**
 * 로그아웃한다. 토큰은 즉시 무효가 된다.
 * @param {Object} session 현재 세션
 * @param {string} token 무효화할 세션 토큰
 * @param {string} requestId 추적용 요청 ID
 * @returns {{loggedOut: boolean}} 처리 결과
 */
function svc_logout(session, token, requestId) {
  auth_destroySession(token);

  repo_tryAppendAudit(
    {
      actor: session.email,
      action: AUTH_ACTIONS.LOGOUT,
      targetEmail: session.email,
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );
  return { loggedOut: true };
}

/**
 * 비밀번호를 변경한다. 최초 로그인 시 강제 변경 플로우도 이 함수를 쓴다 (D-1).
 *
 * 변경 후 **세대값을 올려 다른 기기의 세션을 전부 끊고**, 지금 쓰는 기기에는 새 토큰을 내준다.
 * 비밀번호를 바꾼 이유가 유출 의심인 경우, 옛 세션이 6시간 더 살아 있으면 변경이 무의미하다.
 * @param {Object} session 현재 세션
 * @param {{currentPassword: *, newPassword: *}} payload 요청 본문
 * @param {string} requestId 추적용 요청 ID
 * @returns {{token: string, expiresInSeconds: number, user: Object}} 새 세션 토큰
 * @throws {Error} `INVALID_CREDENTIALS` / `PASSWORD_POLICY` / `ACCOUNT_NOT_FOUND`
 */
function svc_changePassword(session, payload, requestId) {
  var account = repo_findAccount(session.email);
  if (account === null) {
    throw auth_error_(AUTH_ERRORS.ACCOUNT_NOT_FOUND, '계정을 찾을 수 없습니다.');
  }

  var currentPassword = String((payload && payload.currentPassword) || '');
  var newPassword = String((payload && payload.newPassword) || '');

  if (!auth_verifyPassword(currentPassword, account.salt, account.passwordHash)) {
    repo_tryAppendAudit(
      {
        actor: session.email,
        action: AUTH_ACTIONS.PASSWORD_CHANGE,
        targetEmail: session.email,
        result: AUDIT_RESULT.FAILURE,
        errorMessage: '현재 비밀번호 불일치',
      },
      requestId,
    );
    throw auth_error_(AUTH_ERRORS.INVALID_CREDENTIALS, '현재 비밀번호가 올바르지 않습니다.');
  }

  var policy = auth_checkPasswordPolicy(newPassword);
  if (!policy.ok) {
    throw auth_error_(AUTH_ERRORS.PASSWORD_POLICY, policy.message);
  }
  if (newPassword === currentPassword) {
    throw auth_error_(AUTH_ERRORS.PASSWORD_POLICY, '이전과 다른 비밀번호를 사용하세요.');
  }

  var salt = auth_generateSalt();
  var patch = {};
  patch[ACCOUNT_HEADERS.SALT] = salt;
  patch[ACCOUNT_HEADERS.HASH] = auth_encodePasswordHash(newPassword, salt);
  patch[ACCOUNT_HEADERS.MUST_CHANGE] = false;
  patch[ACCOUNT_HEADERS.PASSWORD_CHANGED_AT] = new Date();
  patch[ACCOUNT_HEADERS.FAIL_COUNT] = 0;
  patch[ACCOUNT_HEADERS.LOCKED_UNTIL] = '';
  repo_updateAccount(account.rowNumber, patch);

  // 세대값을 올리면 기존 토큰이 전부 무효가 되므로, 새 토큰은 그 다음에 발급해야 한다.
  auth_bumpSessionEpoch(account.email);

  var role = auth_normalizeRole(account.role);
  var fresh = auth_createSession({ email: account.email, role: role, mustChangePassword: false });

  repo_tryAppendAudit(
    {
      actor: session.email,
      action: AUTH_ACTIONS.PASSWORD_CHANGE,
      targetEmail: session.email,
      // ⚠️ 비밀번호·해시·솔트는 절대 남기지 않는다. "상태가 바뀐 사실"만 적는다.
      before: account.mustChangePassword ? '임시비밀번호' : '사용자지정',
      after: '사용자지정',
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  return {
    token: fresh.token,
    expiresInSeconds: fresh.expiresInSeconds,
    user: { email: account.email, role: role, mustChangePassword: false },
  };
}

/**
 * 현재 로그인한 사용자 정보를 돌려준다. (새로고침 시 세션 복원용)
 * @param {Object} session 현재 세션
 * @returns {{user: {email: string, role: string, mustChangePassword: boolean}}} 사용자 정보
 */
function svc_me(session) {
  return {
    user: {
      email: session.email,
      role: auth_normalizeRole(session.role),
      mustChangePassword: !!session.mustChangePassword,
    },
  };
}
