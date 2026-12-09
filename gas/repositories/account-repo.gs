/**
 * ===================================================================
 * 계정 저장소 — `_계정`
 * ===================================================================
 * 로그인 자격증명이 들어 있는 **유일한** 탭이다. 서비스 레이어가 열 위치를 알지 못하도록
 * 접근을 전부 이 파일로 모은다 (CLAUDE.md 3절).
 *
 * ⚠️ 이 탭은 비밀번호 해시와 솔트를 담는다.
 *    - 화면·로그·내보내기로 나가는 어떤 응답에도 `salt`/`passwordHash`를 넣지 않는다.
 *      관리자 화면용 목록은 `repo_listAccountSummaries()`를 쓴다(두 필드가 아예 없다).
 *    - 시트 공유 범위를 넓히면 그 자체가 자격증명 유출이다 (`docs/01-architecture.md` §6).
 */

/** `_계정` 탭의 헤더 이름. 시트의 실제 표기와 1:1로 맞춘다. */
var ACCOUNT_HEADERS = {
  EMAIL: '사내이메일',
  ROLE: '역할',
  SALT: '솔트',
  HASH: '비밀번호해시',
  MUST_CHANGE: '강제변경',
  PASSWORD_CHANGED_AT: '비밀번호변경시각',
  FAIL_COUNT: '로그인실패횟수',
  LOCKED_UNTIL: '잠금해제시각',
  LAST_LOGIN_AT: '최근로그인시각',
};

/**
 * `_계정` 탭을 통째로 읽고 헤더 색인을 함께 돌려준다.
 *
 * 매 요청 전체를 읽어도 되는 이유: 계정 수가 임직원 수(약 480)라 한 번의
 * `getValues()`로 끝난다. 사용량 탭(7,000행 이상)과 달리 사전 집계가 필요 없다.
 * @returns {{values: Array<Array<*>>, index: Object<string, number>}} 값과 헤더 색인
 * @throws {Error} 탭이 없거나 필수 헤더가 빠진 경우
 */
function repo_readAccountSheet_() {
  var values = io_readAll(SHEET_NAMES.ACCOUNTS);
  if (values.length === 0) {
    throw new Error(
      SHEET_NAMES.ACCOUNTS + ' 탭이 비어 있습니다. `setupAutoSheets`로 헤더를 먼저 기록하세요.',
    );
  }

  var index = io_buildHeaderIndex(values[0]);
  var required = [ACCOUNT_HEADERS.EMAIL, ACCOUNT_HEADERS.SALT, ACCOUNT_HEADERS.HASH];
  for (var i = 0; i < required.length; i++) {
    if (index[required[i]] === undefined) {
      throw new Error(SHEET_NAMES.ACCOUNTS + ': `' + required[i] + '` 헤더를 찾지 못했습니다.');
    }
  }
  return { values: values, index: index };
}

/**
 * 셀 값을 `Date`로 바꾼다.
 *
 * 세 가지 형태를 모두 받는 이유: 코드는 `Date`로 쓰지만, 사람이 손으로 고친 셀은
 * 문자열이나 숫자(시트 일련값)로 들어올 수 있다. 잠금 해제 시각을 잘못 읽으면
 * 계정이 영영 잠기거나 잠금이 즉시 풀린다.
 * @param {*} value 셀 값
 * @returns {Date|null} 해석된 시각. 비었거나 해석 불가면 null
 */
function repo_parseTimestamp_(value) {
  if (value === '' || value === null || value === undefined) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;

  if (typeof value === 'number') {
    // 시트 일련값(1899-12-30 기준 일수)을 밀리초로 환산한다.
    var ms = (value - 25569) * 86400000;
    var fromSerial = new Date(ms);
    return isNaN(fromSerial.getTime()) ? null : fromSerial;
  }

  var parsed = new Date(String(value).replace(' ', 'T'));
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 셀 값을 불리언으로 해석한다. (`강제변경` 열)
 * @param {*} value 셀 값
 * @returns {boolean} 참으로 해석되면 true
 */
function repo_parseBoolean_(value) {
  if (value === true) return true;
  var text = lib_cleanText(value).toUpperCase();
  return text === 'TRUE' || text === 'Y' || text === '1' || text === 'O';
}

/**
 * 한 행을 계정 객체로 바꾼다.
 * @param {Array<*>} row 행 값 배열
 * @param {Object<string, number>} index 헤더 색인
 * @param {number} rowNumber 시트 행 번호(1-based)
 * @returns {{rowNumber: number, email: string, role: string, salt: string, passwordHash: string, mustChangePassword: boolean, passwordChangedAt: Date|null, failCount: number, lockedUntil: Date|null, lastLoginAt: Date|null}} 계정
 */
function repo_toAccount_(row, index, rowNumber) {
  return {
    rowNumber: rowNumber,
    email: lib_normalizeEmail(io_cell(row, index[ACCOUNT_HEADERS.EMAIL])),
    role: lib_cleanText(io_cell(row, index[ACCOUNT_HEADERS.ROLE])).toUpperCase(),
    salt: lib_cleanText(io_cell(row, index[ACCOUNT_HEADERS.SALT])),
    passwordHash: lib_cleanText(io_cell(row, index[ACCOUNT_HEADERS.HASH])),
    mustChangePassword: repo_parseBoolean_(io_cell(row, index[ACCOUNT_HEADERS.MUST_CHANGE])),
    passwordChangedAt: repo_parseTimestamp_(
      io_cell(row, index[ACCOUNT_HEADERS.PASSWORD_CHANGED_AT]),
    ),
    failCount: lib_parseNumber(io_cell(row, index[ACCOUNT_HEADERS.FAIL_COUNT])) || 0,
    lockedUntil: repo_parseTimestamp_(io_cell(row, index[ACCOUNT_HEADERS.LOCKED_UNTIL])),
    lastLoginAt: repo_parseTimestamp_(io_cell(row, index[ACCOUNT_HEADERS.LAST_LOGIN_AT])),
  };
}

/**
 * 이메일로 계정 한 건을 찾는다.
 * @param {string} email 사내 이메일
 * @returns {Object|null} 계정 객체(해시·솔트 포함) 또는 null
 * @throws {Error} 탭이 없거나 필수 헤더가 빠진 경우
 */
function repo_findAccount(email) {
  var target = lib_normalizeEmail(email);
  if (target === '') return null;

  var sheet = repo_readAccountSheet_();
  for (var row = 1; row < sheet.values.length; row++) {
    var current = lib_normalizeEmail(
      io_cell(sheet.values[row], sheet.index[ACCOUNT_HEADERS.EMAIL]),
    );
    if (current === target) {
      return repo_toAccount_(sheet.values[row], sheet.index, row + 1);
    }
  }
  return null;
}

/**
 * 등록된 모든 계정의 이메일을 돌려준다. (일괄 생성 시 중복 방지용)
 * @returns {Object<string, boolean>} 정규화된 이메일 → true
 */
function repo_listAccountEmails() {
  var sheet = repo_readAccountSheet_();
  var emails = {};
  for (var row = 1; row < sheet.values.length; row++) {
    var email = lib_normalizeEmail(io_cell(sheet.values[row], sheet.index[ACCOUNT_HEADERS.EMAIL]));
    if (email !== '') emails[email] = true;
  }
  return emails;
}

/**
 * 관리자 화면에 보여줄 계정 목록을 돌려준다.
 *
 * ⚠️ **솔트·해시를 의도적으로 제외한다.** 응답 객체에 담지 않으면 실수로 흘러나갈 수 없다
 * (프론트에서 가리는 방식 금지 — CLAUDE.md 5절 3항).
 * @returns {Object[]} `{email, role, mustChangePassword, failCount, lockedUntil, lastLoginAt, passwordChangedAt}` 배열
 */
function repo_listAccountSummaries() {
  var sheet = repo_readAccountSheet_();
  var summaries = [];

  for (var row = 1; row < sheet.values.length; row++) {
    var account = repo_toAccount_(sheet.values[row], sheet.index, row + 1);
    if (account.email === '') continue;

    summaries.push({
      email: account.email,
      role: account.role,
      mustChangePassword: account.mustChangePassword,
      failCount: account.failCount,
      lockedUntil: account.lockedUntil,
      lastLoginAt: account.lastLoginAt,
      passwordChangedAt: account.passwordChangedAt,
      hasPassword: account.passwordHash !== '',
      // 해시 자체는 절대 내보내지 않고, **어떤 세대의 알고리즘으로 저장됐는지만** 알려준다.
      // 배포본 코드와 저장된 해시의 세대가 어긋나면 "비밀번호 불일치"로만 보여
      // 원인을 찾기 어렵다. 그 진단을 가능하게 하려는 최소한의 정보다.
      hashAlgorithm: String(account.passwordHash).split('$')[0] || '',
    });
  }
  return summaries;
}

/**
 * 계정 여러 건을 한 번에 추가한다.
 *
 * 행 단위 `appendRow()`를 쓰지 않는 이유: 480명 일괄 생성 시 호출이 480회가 되어
 * 6분 제한에 가까워진다. 범위 단위로 한 번에 쓴다 (CLAUDE.md 2절 제약 6).
 * @param {Object[]} accounts `{email, role, salt, passwordHash, mustChangePassword}` 배열
 * @returns {number} 추가한 행 수
 * @throws {Error} 탭이 없거나 필수 헤더가 빠진 경우
 */
function repo_insertAccounts(accounts) {
  if (accounts.length === 0) return 0;

  var sheet = repo_readAccountSheet_();
  var headerRow = sheet.values[0];
  var width = headerRow.length;
  var now = new Date();

  var rows = accounts.map(function (account) {
    var row = [];
    for (var c = 0; c < width; c++) row.push('');

    row[sheet.index[ACCOUNT_HEADERS.EMAIL]] = lib_normalizeEmail(account.email);
    row[sheet.index[ACCOUNT_HEADERS.SALT]] = account.salt;
    row[sheet.index[ACCOUNT_HEADERS.HASH]] = account.passwordHash;
    repo_setIfPresent_(row, sheet.index, ACCOUNT_HEADERS.ROLE, account.role);
    repo_setIfPresent_(row, sheet.index, ACCOUNT_HEADERS.MUST_CHANGE, !!account.mustChangePassword);
    repo_setIfPresent_(row, sheet.index, ACCOUNT_HEADERS.PASSWORD_CHANGED_AT, now);
    repo_setIfPresent_(row, sheet.index, ACCOUNT_HEADERS.FAIL_COUNT, 0);
    return row;
  });

  var target = ss_getSheet(SHEET_NAMES.ACCOUNTS);
  target.getRange(target.getLastRow() + 1, 1, rows.length, width).setValues(rows);
  io_forgetCache();
  return rows.length;
}

/**
 * 헤더가 존재할 때만 값을 채운다.
 *
 * 선택 열(`역할`·`최근로그인시각` 등)이 빠진 시트에서도 **쓰기가 조용히 엉뚱한 열로
 * 가지 않게** 하기 위함이다. 색인이 없으면 그냥 건너뛴다.
 * @param {Array<*>} row 기록할 행 배열
 * @param {Object<string, number>} index 헤더 색인
 * @param {string} header 헤더 이름
 * @param {*} value 넣을 값
 * @returns {void}
 */
function repo_setIfPresent_(row, index, header, value) {
  if (index[header] !== undefined) row[index[header]] = value;
}

/**
 * 계정 한 건의 일부 열을 갱신한다.
 *
 * 행 하나를 읽어 수정한 뒤 **한 번에 되쓴다.** 루프 안에서 `setValue()`를 반복 호출하지
 * 않기 위함이다 (CLAUDE.md 2절 제약 6).
 * @param {number} rowNumber 시트 행 번호(1-based)
 * @param {Object<string, *>} patch 헤더 이름 → 새 값
 * @returns {void}
 * @throws {Error} 탭이 없거나 필수 헤더가 빠진 경우
 */
function repo_updateAccount(rowNumber, patch) {
  var sheet = repo_readAccountSheet_();
  var width = sheet.values[0].length;
  var target = ss_getSheet(SHEET_NAMES.ACCOUNTS);
  var range = target.getRange(rowNumber, 1, 1, width);
  var row = range.getValues()[0];

  Object.keys(patch).forEach(function (header) {
    repo_setIfPresent_(row, sheet.index, header, patch[header]);
  });

  range.setValues([row]);
  io_forgetCache();
}
