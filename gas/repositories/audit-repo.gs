/**
 * ===================================================================
 * 감사 로그 저장소 — `_감사로그`
 * ===================================================================
 * 기존 GAS에는 감사 기록이 없어서 **누가 언제 무엇을 지웠는지 확인할 방법이 없었다.**
 * 이 프로젝트는 로그인·권한·한도 변경을 전부 여기에 남긴다 (CLAUDE.md 5절 4항).
 *
 * ⚠️ **기록해서는 안 되는 값**: 비밀번호(평문·해시 모두), 솔트, 세션 토큰, API 키.
 *    `before`/`after`에는 "바뀐 사실"만 적는다. 예) `변경전: 임시비번`, `변경후: 사용자지정`
 */

/** `_감사로그` 탭의 헤더 이름. */
var AUDIT_HEADERS = {
  AT: '발생시각',
  REQUEST_ID: '요청ID',
  ACTOR: '행위자',
  ACTION: '액션',
  SUBSCRIPTION_KEY: '구독키',
  TARGET_EMAIL: '대상이메일',
  BEFORE: '변경전',
  AFTER: '변경후',
  RESULT: '결과',
  ERROR_MESSAGE: '오류메시지',
};

/** 감사 로그의 결과 구분. */
var AUDIT_RESULT = { SUCCESS: '성공', FAILURE: '실패' };

/**
 * 감사 로그 한 줄을 추가한다.
 *
 * 헤더 색인으로 열을 찾는 이유: 열 순서가 바뀌어도 값이 엉뚱한 칸에 들어가지 않게 하기 위함이다.
 * 감사 로그가 틀리면 사고 조사 자체가 불가능해진다.
 * @param {{actor: string, action: string, result: string, subscriptionKey?: string, targetEmail?: string, before?: string, after?: string, errorMessage?: string}} entry 기록 내용
 * @param {string} requestId 추적용 요청 ID
 * @returns {void}
 * @throws {Error} 탭이 없거나 헤더를 찾지 못한 경우
 */
function repo_appendAudit(entry, requestId) {
  var sheet = ss_getSheet(SHEET_NAMES.AUDIT_LOG);
  if (sheet.getLastRow() === 0) {
    throw new Error(
      SHEET_NAMES.AUDIT_LOG + ' 탭에 헤더가 없습니다. `setupAutoSheets`를 먼저 실행하세요.',
    );
  }

  var width = Math.max(sheet.getLastColumn(), 1);
  var index = io_buildHeaderIndex(sheet.getRange(1, 1, 1, width).getValues()[0]);

  var row = [];
  for (var c = 0; c < width; c++) row.push('');

  repo_setIfPresent_(row, index, AUDIT_HEADERS.AT, new Date());
  repo_setIfPresent_(row, index, AUDIT_HEADERS.REQUEST_ID, requestId || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.ACTOR, entry.actor || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.ACTION, entry.action || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.SUBSCRIPTION_KEY, entry.subscriptionKey || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.TARGET_EMAIL, entry.targetEmail || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.BEFORE, entry.before || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.AFTER, entry.after || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.RESULT, entry.result || '');
  repo_setIfPresent_(row, index, AUDIT_HEADERS.ERROR_MESSAGE, entry.errorMessage || '');

  sheet.getRange(sheet.getLastRow() + 1, 1, 1, width).setValues([row]);
  io_forgetCache();
}

/**
 * 감사 로그 **여러 줄을 한 번에** 추가한다.
 *
 * `repo_appendAudit`를 반복 호출하지 않는 이유: 한 건마다 시트를 읽고 쓰므로 수백 건이면
 * 호출 횟수만으로 6분 제한에 닿는다 (CLAUDE.md 2절 제약 6). 한도 동기화는 첫 실행에
 * 300건 넘게 기록한다.
 *
 * 헤더 색인을 **한 번만** 만들어 모든 행에 쓴다. 열 순서가 바뀌어도 값이 엉뚱한 칸에
 * 들어가지 않는다.
 * @param {Object[]} entries `repo_appendAudit`와 같은 모양의 기록 배열
 * @param {string} requestId 추적용 요청 ID
 * @returns {number} 기록한 줄 수
 * @throws {Error} 탭이 없거나 헤더를 찾지 못한 경우
 */
function repo_appendAuditBatch(entries, requestId) {
  if (entries.length === 0) return 0;

  var sheet = ss_getSheet(SHEET_NAMES.AUDIT_LOG);
  if (sheet.getLastRow() === 0) {
    throw new Error(
      SHEET_NAMES.AUDIT_LOG + ' 탭에 헤더가 없습니다. `setupAutoSheets`를 먼저 실행하세요.',
    );
  }

  var width = Math.max(sheet.getLastColumn(), 1);
  var index = io_buildHeaderIndex(sheet.getRange(1, 1, 1, width).getValues()[0]);
  var now = new Date();

  var rows = [];
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var row = [];
    for (var c = 0; c < width; c++) row.push('');

    repo_setIfPresent_(row, index, AUDIT_HEADERS.AT, now);
    repo_setIfPresent_(row, index, AUDIT_HEADERS.REQUEST_ID, requestId || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.ACTOR, entry.actor || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.ACTION, entry.action || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.SUBSCRIPTION_KEY, entry.subscriptionKey || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.TARGET_EMAIL, entry.targetEmail || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.BEFORE, entry.before || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.AFTER, entry.after || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.RESULT, entry.result || '');
    repo_setIfPresent_(row, index, AUDIT_HEADERS.ERROR_MESSAGE, entry.errorMessage || '');
    rows.push(row);
  }

  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
  io_forgetCache();
  return rows.length;
}

/**
 * 감사 로그를 **쓸 수 있는 상태인지 미리** 확인한다.
 *
 * 왜 "미리"인가: 상태를 먼저 바꾼 뒤 기록에 실패하면 기록 없는 변경이 남는다.
 * 되돌릴 수 없는 액션(권한 변경·비밀번호 초기화)은 **변경 전에** 이걸 호출해
 * 기록이 불가능하면 아예 시작하지 않는다 (CLAUDE.md 5절 4항).
 * @returns {void}
 * @throws {Error} 탭이 없거나 헤더가 비어 있는 경우
 */
function repo_assertAuditReady() {
  var sheet = ss_getSheet(SHEET_NAMES.AUDIT_LOG);
  if (sheet.getLastRow() === 0) {
    throw new Error(
      SHEET_NAMES.AUDIT_LOG +
        ' 탭에 헤더가 없어 감사 로그를 남길 수 없습니다. `setupAutoSheets`를 먼저 실행하세요.',
    );
  }
}

/**
 * 감사 로그 기록을 시도하되, 실패해도 **호출자의 동작을 막지 않는다.**
 *
 * 로그인에 이것을 쓰는 이유: 감사 탭이 잠시 잠겨 있다는 이유로 전사 로그인이 막히면
 * 피해가 더 크다. 반대로 **파괴적 액션(권한 해제·한도 감액)에는 쓰면 안 된다.**
 * 그쪽은 기록이 남지 않으면 실행 자체를 중단해야 한다 (CLAUDE.md 5절 4항).
 * @param {Object} entry 기록 내용
 * @param {string} requestId 추적용 요청 ID
 * @returns {boolean} 기록에 성공하면 true
 */
function repo_tryAppendAudit(entry, requestId) {
  try {
    repo_appendAudit(entry, requestId);
    return true;
  } catch (error) {
    Logger.log('[' + requestId + '] 감사 로그 기록 실패: ' + (error && error.message));
    return false;
  }
}

/**
 * 최근 감사 로그를 새것부터 돌려준다. (진단·감사 화면용)
 * @param {number} limit 가져올 최대 건수
 * @returns {Object[]} `{at, requestId, actor, action, subscriptionKey, targetEmail, before, after, result, errorMessage}` 배열
 * @throws {Error} 탭이 없는 경우
 */
function repo_readRecentAudit(limit) {
  var values = io_readAll(SHEET_NAMES.AUDIT_LOG);
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  var max = limit > 0 ? limit : 50;
  var entries = [];

  for (var row = values.length - 1; row >= 1 && entries.length < max; row--) {
    var current = values[row];
    if (lib_cleanText(io_cell(current, index[AUDIT_HEADERS.ACTION])) === '') continue;

    entries.push({
      at: repo_parseTimestamp_(io_cell(current, index[AUDIT_HEADERS.AT])),
      requestId: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.REQUEST_ID])),
      actor: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.ACTOR])),
      action: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.ACTION])),
      // 쓰기는 하면서 읽지 않고 있었다. 라이선스·한도 작업이 구독별로 쌓이므로
      // 화면이 구독으로 걸러 보려면 필요하다.
      subscriptionKey: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.SUBSCRIPTION_KEY])),
      targetEmail: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.TARGET_EMAIL])),
      before: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.BEFORE])),
      after: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.AFTER])),
      result: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.RESULT])),
      errorMessage: lib_cleanText(io_cell(current, index[AUDIT_HEADERS.ERROR_MESSAGE])),
    });
  }
  return entries;
}
