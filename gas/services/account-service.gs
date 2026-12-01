/**
 * ===================================================================
 * 계정 관리 서비스 (관리자 전용)
 * ===================================================================
 * D-1 확정 사항: **관리자가 초기 비밀번호를 발급하고, 임직원은 최초 로그인 시 변경을 강제**받는다.
 *
 * ⚠️ 임시 비밀번호는 **발급 응답에 단 한 번만** 실린다. 시트에도 로그에도 남기지 않는다.
 *    분실하면 재발급(`resetPassword`)만이 방법이다. 평문을 어딘가에 저장해 두면
 *    그 저장소가 곧 비밀번호 목록이 된다.
 */

/** 한 번의 일괄 생성에서 처리할 기본 인원 수. */
var ACCOUNT_PROVISION_BATCH = 100;

/** 감사 로그에 남기는 계정 관리 액션 이름. */
var ACCOUNT_ACTIONS = {
  CREATE: '계정생성',
  RESET_PASSWORD: '비밀번호초기화',
  SET_ROLE: '역할변경',
  UNLOCK: '잠금해제',
  PROVISION: '계정일괄생성',
};

/**
 * 새 계정 하나를 만든다.
 * @param {{email: *, role: *}} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 추적용 요청 ID
 * @returns {{email: string, role: string, tempPassword: string, isInMemberSheet: boolean}} 발급 결과
 * @throws {Error} `ACCOUNT_EXISTS` 또는 이메일 형식 오류
 */
function svc_createAccount(payload, session, requestId) {
  var email = lib_normalizeEmail(payload && payload.email);
  if (email === '' || email.indexOf('@') === -1) {
    throw auth_error_(AUTH_ERRORS.ACCOUNT_NOT_FOUND, '올바른 사내 이메일을 입력하세요.');
  }
  if (repo_findAccount(email) !== null) {
    throw auth_error_(AUTH_ERRORS.ACCOUNT_EXISTS, '이미 등록된 계정입니다: ' + email);
  }

  repo_assertAuditReady();

  var role = auth_normalizeRole(payload && payload.role);
  var tempPassword = auth_generateTempPassword();
  var salt = auth_generateSalt();

  repo_insertAccounts([
    {
      email: email,
      role: role,
      salt: salt,
      passwordHash: auth_encodePasswordHash(tempPassword, salt),
      mustChangePassword: true,
    },
  ]);

  repo_appendAudit(
    {
      actor: session.email,
      action: ACCOUNT_ACTIONS.CREATE,
      targetEmail: email,
      after: role,
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  // 명부에 없는 이메일도 막지는 않는다(외부 감사 계정 등). 대신 화면에서 알아볼 수 있게 알려준다.
  var members = repo_buildActiveEmployeeMap();

  return {
    email: email,
    role: role,
    tempPassword: tempPassword,
    isInMemberSheet: members[email] !== undefined,
  };
}

/**
 * 비밀번호를 임시 비밀번호로 초기화한다.
 *
 * 세대값을 올리는 이유: 초기화는 보통 "본인이 못 들어간다" 또는 "유출 의심" 상황이다.
 * 기존 세션이 살아 있으면 어느 쪽이든 목적을 달성하지 못한다.
 * @param {{email: *}} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 추적용 요청 ID
 * @returns {{email: string, tempPassword: string}} 발급 결과
 * @throws {Error} `ACCOUNT_NOT_FOUND`
 */
function svc_resetPassword(payload, session, requestId) {
  var account = svc_requireAccount_(payload && payload.email);
  repo_assertAuditReady();

  var tempPassword = auth_generateTempPassword();
  var salt = auth_generateSalt();

  var patch = {};
  patch[ACCOUNT_HEADERS.SALT] = salt;
  patch[ACCOUNT_HEADERS.HASH] = auth_encodePasswordHash(tempPassword, salt);
  patch[ACCOUNT_HEADERS.MUST_CHANGE] = true;
  patch[ACCOUNT_HEADERS.PASSWORD_CHANGED_AT] = new Date();
  patch[ACCOUNT_HEADERS.FAIL_COUNT] = 0;
  patch[ACCOUNT_HEADERS.LOCKED_UNTIL] = '';
  repo_updateAccount(account.rowNumber, patch);

  auth_bumpSessionEpoch(account.email);

  repo_appendAudit(
    {
      actor: session.email,
      action: ACCOUNT_ACTIONS.RESET_PASSWORD,
      targetEmail: account.email,
      before: '사용자지정',
      after: '임시비밀번호',
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  return { email: account.email, tempPassword: tempPassword };
}

/**
 * 계정의 역할을 바꾼다.
 *
 * 세대값을 올리는 이유: 세션에 역할이 박혀 있어서, 갱신하지 않으면 **강등된 사용자가
 * 최대 6시간 동안 관리자 권한을 유지**한다.
 * @param {{email: *, role: *}} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 추적용 요청 ID
 * @returns {{email: string, role: string, previousRole: string}} 변경 결과
 * @throws {Error} `ACCOUNT_NOT_FOUND` 또는 마지막 관리자를 강등하려는 경우
 */
function svc_setAccountRole(payload, session, requestId) {
  var account = svc_requireAccount_(payload && payload.email);
  var nextRole = auth_normalizeRole(payload && payload.role);
  var previousRole = auth_normalizeRole(account.role);

  // 마지막 관리자를 강등하면 아무도 계정 관리를 못 하게 되어 복구에 시트 직접 편집이 필요해진다.
  if (previousRole === ROLES.ADMIN && nextRole !== ROLES.ADMIN && svc_countAdmins_() <= 1) {
    throw auth_error_(
      AUTH_ERRORS.FORBIDDEN,
      '마지막 관리자 계정은 강등할 수 없습니다. 다른 관리자를 먼저 지정하세요.',
    );
  }

  repo_assertAuditReady();

  var patch = {};
  patch[ACCOUNT_HEADERS.ROLE] = nextRole;
  repo_updateAccount(account.rowNumber, patch);

  auth_bumpSessionEpoch(account.email);

  repo_appendAudit(
    {
      actor: session.email,
      action: ACCOUNT_ACTIONS.SET_ROLE,
      targetEmail: account.email,
      before: previousRole,
      after: nextRole,
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  return { email: account.email, role: nextRole, previousRole: previousRole };
}

/**
 * 로그인 실패로 잠긴 계정을 푼다.
 * @param {{email: *}} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 추적용 요청 ID
 * @returns {{email: string, unlocked: boolean}} 처리 결과
 * @throws {Error} `ACCOUNT_NOT_FOUND`
 */
function svc_unlockAccount(payload, session, requestId) {
  var account = svc_requireAccount_(payload && payload.email);
  repo_assertAuditReady();

  var patch = {};
  patch[ACCOUNT_HEADERS.FAIL_COUNT] = 0;
  patch[ACCOUNT_HEADERS.LOCKED_UNTIL] = '';
  repo_updateAccount(account.rowNumber, patch);

  repo_appendAudit(
    {
      actor: session.email,
      action: ACCOUNT_ACTIONS.UNLOCK,
      targetEmail: account.email,
      before: '실패 ' + account.failCount + '회',
      after: '잠금해제',
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  return { email: account.email, unlocked: true };
}

/**
 * 명부의 재직자 중 계정이 없는 사람에게 계정을 만든다.
 *
 * **한 번에 전원을 처리하지 않는 이유**: 계정 1건마다 PBKDF2 해시가 필요해
 * 480명이면 수 분이 걸려 6분 실행 제한에 걸릴 수 있다 (CLAUDE.md 2절 제약 5).
 * 그래서 기본 100명씩 끊어 처리하고 **남은 인원을 응답에 담아** 이어서 호출하게 한다.
 * @param {{limit: *}} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 추적용 요청 ID
 * @returns {{created: Object[], createdCount: number, remaining: number, skipped: number}} 처리 결과
 */
function svc_provisionEmployeeAccounts(payload, session, requestId) {
  repo_assertAuditReady();

  var limit = lib_parseNumber(payload && payload.limit) || ACCOUNT_PROVISION_BATCH;
  var employees = repo_listActiveEmployees();
  var existing = repo_listAccountEmails();

  var pending = employees.filter(function (employee) {
    return existing[employee.email] === undefined;
  });

  var batch = pending.slice(0, limit);
  var rows = [];
  var created = [];

  for (var i = 0; i < batch.length; i++) {
    var tempPassword = auth_generateTempPassword();
    var salt = auth_generateSalt();

    rows.push({
      email: batch[i].email,
      role: ROLES.EMPLOYEE,
      salt: salt,
      passwordHash: auth_encodePasswordHash(tempPassword, salt),
      mustChangePassword: true,
    });
    created.push({ email: batch[i].email, name: batch[i].name, tempPassword: tempPassword });
  }

  repo_insertAccounts(rows);

  repo_appendAudit(
    {
      actor: session.email,
      action: ACCOUNT_ACTIONS.PROVISION,
      after: created.length + '건 생성',
      result: AUDIT_RESULT.SUCCESS,
    },
    requestId,
  );

  return {
    created: created,
    createdCount: created.length,
    remaining: pending.length - created.length,
    skipped: employees.length - pending.length,
  };
}

/**
 * 계정 목록을 돌려준다. (관리자 설정 화면용 — 솔트·해시는 포함되지 않는다)
 * @returns {{accounts: Object[], adminCount: number}} 계정 목록
 */
function svc_listAccounts() {
  var accounts = repo_listAccountSummaries();
  var adminCount = 0;

  for (var i = 0; i < accounts.length; i++) {
    accounts[i].role = auth_normalizeRole(accounts[i].role);
    if (accounts[i].role === ROLES.ADMIN) adminCount++;
  }
  return { accounts: accounts, adminCount: adminCount };
}

/**
 * 이메일로 계정을 찾고, 없으면 오류를 던진다.
 * @param {*} email 사내 이메일
 * @returns {Object} 계정 객체
 * @throws {Error} `ACCOUNT_NOT_FOUND`
 */
function svc_requireAccount_(email) {
  var account = repo_findAccount(email);
  if (account === null) {
    throw auth_error_(
      AUTH_ERRORS.ACCOUNT_NOT_FOUND,
      '등록되지 않은 계정입니다: ' + lib_normalizeEmail(email),
    );
  }
  return account;
}

/**
 * 관리자 계정 수를 센다.
 * @returns {number} `ADMIN` 역할 계정 수
 */
function svc_countAdmins_() {
  var accounts = repo_listAccountSummaries();
  var count = 0;
  for (var i = 0; i < accounts.length; i++) {
    if (auth_normalizeRole(accounts[i].role) === ROLES.ADMIN) count++;
  }
  return count;
}

/**
 * **최초 관리자 계정을 만든다. Apps Script 편집기에서 직접 실행하는 부트스트랩 함수.**
 *
 * 웹 API로 열지 않는 이유: 관리자 계정이 하나도 없는 상태에서 호출 가능한 "관리자 생성"
 * 엔드포인트는 **누구나 관리자가 될 수 있는 구멍**이다. 시트 편집 권한이 있는 사람만
 * 실행할 수 있도록 편집기 전용으로 둔다.
 * @param {string} email 관리자로 만들 사내 이메일
 * @returns {{email: string, tempPassword: string}} 발급된 임시 비밀번호 (로그로 1회 확인)
 * @throws {Error} 이미 계정이 있는 경우
 */
function svc_bootstrapAdmin(email) {
  var normalized = lib_normalizeEmail(email);
  if (normalized === '' || normalized.indexOf('@') === -1) {
    throw new Error('사내 이메일을 인자로 넘기세요. 예: svc_bootstrapAdmin("name@thesmc.co.kr")');
  }
  if (repo_findAccount(normalized) !== null) {
    throw new Error('이미 등록된 계정입니다: ' + normalized);
  }

  var tempPassword = auth_generateTempPassword();
  var salt = auth_generateSalt();

  repo_insertAccounts([
    {
      email: normalized,
      role: ROLES.ADMIN,
      salt: salt,
      passwordHash: auth_encodePasswordHash(tempPassword, salt),
      mustChangePassword: true,
    },
  ]);

  repo_tryAppendAudit(
    {
      actor: '(부트스트랩)',
      action: ACCOUNT_ACTIONS.CREATE,
      targetEmail: normalized,
      after: ROLES.ADMIN,
      result: AUDIT_RESULT.SUCCESS,
    },
    'bootstrap',
  );

  return { email: normalized, tempPassword: tempPassword };
}
