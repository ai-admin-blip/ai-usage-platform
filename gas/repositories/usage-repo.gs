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

/**
 * 제공사가 쓰는 다른 헤더 이름 (2026-12-07 실측, Q-49).
 *
 * OpenAI 콘솔에서 받은 내보내기를 **그대로** 붙여 넣으면 헤더가 우리 이름과 다르다:
 * `월 / Email / Credits / Estimated costs / Tokens / Lines of code`.
 * 그래서 `user_email`을 못 찾아 그 탭이 통째로 빠졌다.
 *
 * 시트를 고치라고 하지 않고 **코드가 받아들이는** 이유: 매달 받는 내보내기를 사람이
 * 매번 손으로 고쳐야 하고, 한 번만 빠뜨려도 그 달 ChatGPT가 통째로 사라진다.
 * 제공사가 주는 그대로 두는 편이 스텝 5(자동 수집)에도 맞는다.
 *
 * ⚠️ `Estimated costs`는 **청구액이 아니라 크레딧 소진 추정치**다 (Q-24).
 * 여기서는 "금액 칸"으로만 잇고, 그 금액을 비용으로 쓸지는 `billingMode`가 정한다 —
 * ChatGPT 2종은 선결제라 이 값이 0으로 접히고 좌석 요금이 비용이 된다.
 *
 * `Credits`·`Lines of code`는 잇지 않는다. 대응하는 우리 칸이 없고, 억지로 이으면
 * 단위가 다른 숫자가 금액·토큰 칸에 들어간다.
 * `Tokens`도 잇지 않는다 — `ChatGPT_비즈니스`에는 같은 이름이 **두 번** 나와
 * 어느 쪽인지 알 수 없다 (`io_buildHeaderIndex`는 먼저 나온 쪽을 쓴다).
 */
var USAGE_HEADER_ALIASES = {
  user_email: ['Email'],
  total_net_spend_usd: ['Estimated costs'],
  /*
    ChatGPT는 토큰을 **합계 한 칸**으로 준다. 입력/출력을 나누지 않는다.
    입력 칸에 넣고 출력은 0으로 두는 이유: **합계는 맞고**, 지금 어느 화면도
    입력/출력을 나눔서 보여주지 않는다. 나중에 그 차트를 만든다면 ChatGPT가
    100% 입력으로 보일 테니, 그때는 나누지 않는다는 것을 화면이 밝혀야 한다.
  */
  total_prompt_tokens: ['Tokens'],
};

/**
 * 헤더 색인에서 열 번호를 찾는다. 정식 이름이 없으면 **별칭도 본다.**
 * @param {Object} index `io_buildHeaderIndex()` 결과
 * @param {string} header 정식 헤더 이름
 * @returns {number|undefined} 열 인덱스. 못 찾으면 undefined
 */
function repo_usageColumn_(index, header) {
  if (index[header] !== undefined) return index[header];

  var aliases = USAGE_HEADER_ALIASES[header];
  if (!aliases) return undefined;

  for (var i = 0; i < aliases.length; i++) {
    if (index[aliases[i]] !== undefined) return index[aliases[i]];
  }
  return undefined;
}

/** 제품 분류. 목록에 없는 값은 `기타`로 모은다. */
var KNOWN_PRODUCTS = [
  'Chat',
  'Claude Code',
  'Claude Design',
  'Cowork',
  // 아래 4개는 2026-12-07 Analytics API 탐침에서 **실제로 돌아온** 값이다.
  // 사전에 없으면 전부 `기타`로 접히는데, `product`는 지금
  // **산출물 축의 대용**이라 (V-6) 접는 순간 쓰려던 구분이 사라진다.
  'Office Agent',
  'Claude in Chrome',
  'Voice Mode',
  'Research',
];

/**
 * 제공사가 쓰는 제품 표기 → 우리 표기 (2026-12-07 실측).
 *
 * 콘솔 내보내기는 `Claude Code`처럼 사람이 읽는 표기를 주고,
 * Analytics API는 `claude_code`처럼 **snake_case**를 준다. 둘은 같은 것인데
 * 그대로 두면 한쪽이 통째로 `기타`로 묶인다 — 수기 행과 수집 행이
 * **같은 탭 안에서 서로 다른 제품으로 읽힌다.**
 *
 * 여기서 추측하지 않는다: 왼쪽 값은 전부 탐침이 실제로 받은 것이고,
 * 오른쪽은 그 대문자 표기일 뿐이다.
 */
var PRODUCT_ALIASES = {
  claude_code: 'Claude Code',
  claude_design: 'Claude Design',
  cowork: 'Cowork',
  chat: 'Chat',
  office_agent: 'Office Agent',
  claude_in_chrome: 'Claude in Chrome',
  voice_mode: 'Voice Mode',
  research: 'Research',
};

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
  if (repo_usageColumn_(index, USAGE_HEADERS.EMAIL) === undefined) {
    /*
      **지금 있는 헤더를 함께 돌려준다** (2026-12-07).
      전에는 "`user_email`을 못 찾았다"만 말해서, 사람이 시트를 열어보기 전까지
      이름이 바뀐 건지·헤더 행이 밀린 건지·탭이 통째로 바뀐 건지 알 수 없었다.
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
    var rowMonth = lib_normalizeMonth(
      io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.MONTH)),
    );
    if (month && rowMonth !== month) continue;

    var email = lib_normalizeEmail(io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.EMAIL)));
    if (email === '') continue;

    rows.push({
      month: rowMonth,
      sheetName: sheetName,
      accountEmail: email,
      product: repo_categorizeProduct_(
        io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.PRODUCT)),
      ),
      model: lib_cleanText(io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.MODEL)), '미상'),
      requests: lib_parseNumber(io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.REQUESTS))),
      promptTokens: lib_parseNumber(
        io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.PROMPT_TOKENS)),
      ),
      completionTokens: lib_parseNumber(
        io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.COMPLETION_TOKENS)),
      ),
      spendUsd: lib_parseNumber(
        io_cell(current, repo_usageColumn_(index, USAGE_HEADERS.SPEND_USD)),
      ),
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
  if (KNOWN_PRODUCTS.indexOf(name) > -1) return name;

  // 제공사 표기(snake_case)를 받아든다. 대소문자를 내리는 이유는
  // 내보내기마다 `Claude_Code`처럼 섞여 올 수 있기 때문이다.
  var alias = PRODUCT_ALIASES[name.toLowerCase().replace(/[\s-]+/g, '_')];
  return alias || '기타';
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
    var monthCol = repo_usageColumn_(index, USAGE_HEADERS.MONTH);
    if (monthCol === undefined) continue;

    for (var row = 1; row < values.length; row++) {
      var month = lib_normalizeMonth(io_cell(values[row], monthCol));
      if (month) seen[month] = true;
    }
  }

  return Object.keys(seen).sort();
}
