/**
 * ===================================================================
 * 사용량 저장소 — 구독별 사용량 탭 5개
 * ===================================================================
 * 모든 사용량 탭은 A~H 동일 구조이고 **1행이 헤더**다 (`docs/04-sheet-spec.md` §4~8).
 */

/** 사용량 탭의 헤더 이름. 시트 헤더와 정확히 일치해야 한다. */
var USAGE_HEADERS = {
  MONTH: '월',
  EMAIL: 'user_email',
  PRODUCT: 'product',
  MODEL: 'model',
  REQUESTS: 'total_requests',
  PROMPT_TOKENS: 'total_prompt_tokens',
  COMPLETION_TOKENS: 'total_completion_tokens',
  SPEND_USD: 'total_net_spend_usd',
};

/** 제품 분류. 목록에 없는 값은 `기타`로 모은다. */
var KNOWN_PRODUCTS = ['Chat', 'Claude Code', 'Claude Design', 'Cowork'];

/**
 * 사용량 탭 하나를 읽어 정규화된 행 배열로 돌려준다.
 *
 * `month` 필터를 저장소 안에서 처리하는 이유: 7,000행 이상인 탭을 서비스 레이어로
 * 통째로 넘기면 메모리와 실행 시간을 모두 낭비한다 (CLAUDE.md 2절 제약 5).
 * @param {string} sheetName 사용량 탭 이름
 * @param {string} [month] `YYYY-MM`. 생략하면 전체
 * @returns {Object[]} 사용량 행 배열
 */
function repo_readUsageSheet(sheetName, month) {
  var values = io_readAll(sheetName);
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  if (index[USAGE_HEADERS.EMAIL] === undefined) {
    /*
      **지금 있는 헤더를 함께 돌려준다** (2026-12-07).
      전에는 "`user_email`을 못 찾았다"만 말해서, 사람이 시트를 열어보기 전까지
      이름이 바뀜 건지·헤더 행이 밀린 건지·탭이 통째로 바뀜 건지 알 수 없었다.
      개인 정보가 아닌 **헤더 이름**이라 로그에 남겨도 안전하다.
    */
    var found = [];
    for (var h = 0; h < values[0].length; h++) {
      var name = lib_cleanText(values[0][h]);
      if (name !== '') found.push(name);
    }
    throw new Error(
      sheetName +
        ': `user_email` 헤더를 찾을 수 없습니다. ' +
        '1행에 있는 헤더: ' +
        (found.length > 0 ? found.join(' / ') : '(비어 있음)') +
        ' — 총 ' +
        values.length +
        '행',
    );
  }

  var rows = [];
  for (var row = 1; row < values.length; row++) {
    var current = values[row];
    var rowMonth = lib_normalizeMonth(io_cell(current, index[USAGE_HEADERS.MONTH]));
    if (month && rowMonth !== month) continue;

    var email = lib_normalizeEmail(io_cell(current, index[USAGE_HEADERS.EMAIL]));
    if (email === '') continue;

    rows.push({
      month: rowMonth,
      sheetName: sheetName,
      accountEmail: email,
      product: repo_categorizeProduct_(io_cell(current, index[USAGE_HEADERS.PRODUCT])),
      model: lib_cleanText(io_cell(current, index[USAGE_HEADERS.MODEL]), '미상'),
      requests: lib_parseNumber(io_cell(current, index[USAGE_HEADERS.REQUESTS])),
      promptTokens: lib_parseNumber(io_cell(current, index[USAGE_HEADERS.PROMPT_TOKENS])),
      completionTokens: lib_parseNumber(io_cell(current, index[USAGE_HEADERS.COMPLETION_TOKENS])),
      spendUsd: lib_parseNumber(io_cell(current, index[USAGE_HEADERS.SPEND_USD])),
    });
  }
  return rows;
}

/**
 * 제품명을 알려진 분류로 정리한다.
 * @param {*} raw 원본 제품명
 * @returns {string} 알려진 제품명 또는 `기타`
 */
function repo_categorizeProduct_(raw) {
  var name = lib_cleanText(raw);
  return KNOWN_PRODUCTS.indexOf(name) > -1 ? name : '기타';
}

/**
 * 사용량 탭에 존재하는 월 목록을 돌려준다.
 * @returns {string[]} `YYYY-MM` 오름차순 배열
 */
function repo_listUsageMonths() {
  var sheets = config_listUsageSheets();
  var seen = {};

  for (var i = 0; i < sheets.length; i++) {
    var values = io_readAll(sheets[i]);
    if (values.length < 2) continue;

    var index = io_buildHeaderIndex(values[0]);
    var monthCol = index[USAGE_HEADERS.MONTH];
    if (monthCol === undefined) continue;

    for (var row = 1; row < values.length; row++) {
      var month = lib_normalizeMonth(io_cell(values[row], monthCol));
      if (month) seen[month] = true;
    }
  }

  return Object.keys(seen).sort();
}
