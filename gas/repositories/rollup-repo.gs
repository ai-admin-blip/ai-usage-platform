/**
 * ===================================================================
 * 사전 집계 저장소 — `_집계_월별` · `_집계_개인월별`
 * ===================================================================
 * 조회는 **이 탭들만 읽는다.** 사용량 원본(7,000행 이상)을 요청마다 훑으면 6분 실행
 * 제한에 걸린다 (CLAUDE.md 2절 제약 5).
 *
 * 서비스 레이어가 탭 이름과 열 위치를 알지 못하도록 접근을 여기로 모은다 (3절).
 * 처음에는 `services/query-service.gs`에 있었는데, 그건 레이어 위반이었다.
 */

/** `_집계_월별` 탭의 열 순서 (헤더 이름으로 조회하되 기본값으로 쓴다). */
var ROLLUP_MONTHLY_HEADERS = {
  MONTH: '월',
  SUBSCRIPTION_KEY: '구독키',
  COMPANY: '소속법인',
  DIVISION: '본부',
  DEPARTMENT: '부서',
  PRODUCT: '제품',
  MODEL: '모델',
  REQUESTS: '요청수',
  PROMPT_TOKENS: '입력토큰',
  COMPLETION_TOKENS: '출력토큰',
  SPEND_USD: '사용액_USD',
  ACTIVE_USERS: '활성사용자수',
};

/** `_집계_개인월별` 탭의 헤더 이름. */
var ROLLUP_PERSON_HEADERS = {
  MONTH: '월',
  SUBSCRIPTION_KEY: '구독키',
  EMAIL: '사내이메일',
  NAME: '성명',
  COMPANY: '소속법인',
  DIVISION: '본부',
  DEPARTMENT: '부서',
  SPEND_USD: '사용액_USD',
  LIMIT_USD: '한도_USD',
  REQUESTS: '요청수',
  POSITION: '직급',
  PRODUCT_CHAT: '제품_Chat_USD',
  PRODUCT_CODE: '제품_ClaudeCode_USD',
  PRODUCT_DESIGN: '제품_ClaudeDesign_USD',
  PRODUCT_COWORK: '제품_Cowork_USD',
  PRODUCT_OTHER: '제품_기타_USD',
  REQUESTS_CHAT: '요청_Chat',
  REQUESTS_CODE: '요청_ClaudeCode',
  REQUESTS_DESIGN: '요청_ClaudeDesign',
  REQUESTS_COWORK: '요청_Cowork',
  REQUESTS_OTHER: '요청_기타',
};

/**
 * `_집계_월별`을 읽어 조건에 맞는 행만 돌려준다.
 * @param {{month?: string, subscriptionKey?: string, division?: string}} filter 조회 조건
 * @returns {Object[]} 집계 행 배열
 */
function repo_readMonthlyRollup(filter) {
  var values = io_readAll(SHEET_NAMES.ROLLUP_MONTHLY);
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  var conditions = filter || {};
  var rows = [];

  for (var i = 1; i < values.length; i++) {
    var current = values[i];
    // `lib_normalizeMonth`는 해석 실패 시 **null**을 돌려준다(TS `normalizeMonth`와 같은 계약).
    // 비교를 ''로 통일하려고 여기서 접는다. null을 그대로 두면 `=== ''` 비교가 전부 빗나간다.
    var month = lib_normalizeMonth(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.MONTH])) || '';
    if (month === '') continue;
    if (conditions.month && month !== conditions.month) continue;

    var subscriptionKey = lib_cleanText(
      io_cell(current, index[ROLLUP_MONTHLY_HEADERS.SUBSCRIPTION_KEY]),
    );
    if (conditions.subscriptionKey && subscriptionKey !== conditions.subscriptionKey) continue;
    if (conditions.groupKeys && conditions.groupKeys.indexOf(subscriptionKey) === -1) continue;

    var division = lib_cleanText(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.DIVISION]));
    if (conditions.division && division !== conditions.division) continue;

    rows.push({
      month: month,
      subscriptionKey: subscriptionKey,
      company: lib_cleanText(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.COMPANY])),
      division: division,
      department: lib_cleanText(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.DEPARTMENT])),
      product: lib_cleanText(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.PRODUCT])),
      model: lib_cleanText(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.MODEL])),
      requests: lib_parseNumber(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.REQUESTS])),
      promptTokens: lib_parseNumber(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.PROMPT_TOKENS])),
      completionTokens: lib_parseNumber(
        io_cell(current, index[ROLLUP_MONTHLY_HEADERS.COMPLETION_TOKENS]),
      ),
      spendUsd: lib_parseNumber(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.SPEND_USD])),
      activeUsers: lib_parseNumber(io_cell(current, index[ROLLUP_MONTHLY_HEADERS.ACTIVE_USERS])),
    });
  }
  return rows;
}

/**
 * `_집계_개인월별`을 읽는다.
 * @param {{month?: string, email?: string, division?: string}} filter 조회 조건
 * @returns {Object[]} 개인 집계 행 배열
 */
function repo_readPersonRollup(filter) {
  var conditions = filter || {};

  /*
    **개인 집계는 언제나 한 달치만 쓴다** — 호출처가 전부 월을 건다(`usageSummary`,
    `drilldown`의 당월·전월, `myUsage`). 그래서 탭을 통째로 가져오지 않고 그 달의
    행만 읽는다 (`io_readMonthBlock`). 달마다 500행 가까이 쌓이는 탭이라 이 차이가
    **시간이 갈수록 커진다.**

    `_집계_월별`에는 같은 것을 하지 않는다: `spendTrend`가 **월 없이 전체**를 읽으므로
    (12개월 추이), 한 화면 안에서 월 블록과 전체를 **둘 다** 읽게 돼 오히려 느려진다.
  */
  var values = io_readMonthBlock(
    SHEET_NAMES.ROLLUP_PERSON,
    ROLLUP_PERSON_HEADERS.MONTH,
    conditions.month,
  );
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  var rows = [];

  for (var i = 1; i < values.length; i++) {
    var current = values[i];
    var month = lib_normalizeMonth(io_cell(current, index[ROLLUP_PERSON_HEADERS.MONTH])) || '';
    if (month === '') continue;
    if (conditions.month && month !== conditions.month) continue;

    var email = lib_normalizeEmail(io_cell(current, index[ROLLUP_PERSON_HEADERS.EMAIL]));
    if (conditions.email && email !== conditions.email) continue;

    var personSubscriptionKey = lib_cleanText(
      io_cell(current, index[ROLLUP_PERSON_HEADERS.SUBSCRIPTION_KEY]),
    );
    if (conditions.groupKeys && conditions.groupKeys.indexOf(personSubscriptionKey) === -1) {
      continue;
    }

    var division = lib_cleanText(io_cell(current, index[ROLLUP_PERSON_HEADERS.DIVISION]));
    if (conditions.division && division !== conditions.division) continue;

    var limitCell = io_cell(current, index[ROLLUP_PERSON_HEADERS.LIMIT_USD]);

    rows.push({
      month: month,
      subscriptionKey: personSubscriptionKey,
      email: email,
      name: lib_cleanText(io_cell(current, index[ROLLUP_PERSON_HEADERS.NAME])),
      position: lib_cleanText(io_cell(current, index[ROLLUP_PERSON_HEADERS.POSITION]), '-'),
      company: lib_cleanText(io_cell(current, index[ROLLUP_PERSON_HEADERS.COMPANY])),
      division: division,
      department: lib_cleanText(io_cell(current, index[ROLLUP_PERSON_HEADERS.DEPARTMENT])),
      spendUsd: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.SPEND_USD])),
      // 빈 칸은 "한도 없음"이 아니라 **한도를 알 수 없음**이다. 0으로 바꾸면 전원 초과가 된다.
      /*
        빈 칸은 "한도 없음"이 아니라 **한도를 알 수 없음**이다. 0으로 바꾸면 전원 초과가 된다.
        `무제한`도 숫자가 아니라 `null`이지만 **뜻이 다르다** — `isUnlimited`로 갈라
        화면이 `미상`과 `무제한`을 다르게 보여줄 수 있게 한다 (Q-4).
        그냥 `lib_parseNumber`로 읽으면 `무제한`이 **0**이 돼 "한 푸어도 못 쓴다"로 변한다.
      */
      limitUsd:
        lib_cleanText(limitCell) === '' || lib_isUnlimitedLimit(limitCell)
          ? null
          : lib_parseNumber(limitCell),
      isUnlimited: lib_isUnlimitedLimit(limitCell),
      requests: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS])),
      products: {
        Chat: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.PRODUCT_CHAT])),
        ClaudeCode: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.PRODUCT_CODE])),
        ClaudeDesign: lib_parseNumber(
          io_cell(current, index[ROLLUP_PERSON_HEADERS.PRODUCT_DESIGN]),
        ),
        Cowork: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.PRODUCT_COWORK])),
        Other: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.PRODUCT_OTHER])),
      },
      /*
        제품별 요청수. 선결제 구독은 제품별 금액이 전부 0이라 (Q-20)
        금액으로는 비중을 만들 수 없다. 화면은 금액이 전부 0일 때 이 값으로
        비중을 재다 (Q-22가 차트에 쓴 규칙과 같다).
      */
      productRequests: {
        Chat: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS_CHAT])),
        ClaudeCode: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS_CODE])),
        ClaudeDesign: lib_parseNumber(
          io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS_DESIGN]),
        ),
        Cowork: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS_COWORK])),
        Other: lib_parseNumber(io_cell(current, index[ROLLUP_PERSON_HEADERS.REQUESTS_OTHER])),
      },
    });
  }
  return rows;
}

/**
 * 사전 집계 탭에 들어 있는 월 목록을 돌려준다.
 *
 * 왜 필요한가: 두 집계 탭의 월이 **서로 어긋날 수 있다.** 헤더를 바꾸면 그 탭만 본문을
 * 비우기 때문에, 한쪽은 7~12월인데 다른 쪽은 11월만 남는 일이 실제로 생겼다.
 * 그 어긋남을 발견하려면 탭별 월 목록을 각각 셀 수 있어야 한다.
 * @param {string} sheetName 집계 탭 이름
 * @returns {string[]} `YYYY-MM` 오름차순 배열
 */
function repo_listRollupMonths(sheetName) {
  var values;
  try {
    values = io_readAll(sheetName);
  } catch (error) {
    return [];
  }
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  var monthCol = index['월'];
  if (monthCol === undefined) return [];

  var seen = {};
  for (var row = 1; row < values.length; row++) {
    var month = lib_normalizeMonth(io_cell(values[row], monthCol));
    if (month) seen[month] = true;
  }
  return Object.keys(seen).sort();
}

/**
 * 집계 탭의 **숫자 열 서식을 숫자로 고정**한다.
 *
 * 왜 필요한가 (2026-12-04 사고): `_집계_개인월별`의 `요청수` 열에 날짜 서식이 걸려 있어
 * 요청수 1781이 `1904. 11. 14`로 저장됐다. `getValues()`가 `Date`를 돌려주고 숫자 파싱이
 * 0이 되면서, "요청수 0이면 비활성"(Q-31) 판정에 걸려 **활성 사용자가 0명**으로 찍혔다.
 *
 * 읽는 쪽도 `lib_parseNumber`가 `Date`를 되돌리지만, 그건 **이미 망가진 데이터의 구제**다.
 * 쓸 때 서식을 고정해 애초에 생기지 않게 한다.
 *
 * 열 이름으로 찾는 이유: 위치를 박아두면 열이 하나 끼어드는 순간 엉뚱한 열에 서식이 간다.
 * @param {string} sheetName 집계 탭 이름
 * @param {string[]} numericHeaders 숫자로 고정할 열 이름
 * @returns {number} 서식을 고친 열 수
 */
function repo_forceNumericFormat(sheetName, numericHeaders) {
  var sheet = ss_getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  if (lastRow < 1) return 0;

  var index = io_buildHeaderIndex(sheet.getRange(1, 1, 1, lastCol).getValues()[0]);
  var fixed = 0;

  for (var i = 0; i < numericHeaders.length; i++) {
    var col = index[numericHeaders[i]];
    if (col === undefined) continue;
    // 헤더를 뺀 본문 전체. 행이 없어도 서식은 걸어 둬야 다음에 쓸 때 날짜로 안 바뀐다.
    var rows = Math.max(lastRow - 1, 1);
    sheet.getRange(2, col + 1, rows, 1).setNumberFormat('0.######');
    io_forgetCache();
    fixed++;
  }

  return fixed;
}

/** `_집계_월별`에서 숫자여야 하는 열. */
var ROLLUP_MONTHLY_NUMERIC = [
  ROLLUP_MONTHLY_HEADERS.REQUESTS,
  ROLLUP_MONTHLY_HEADERS.PROMPT_TOKENS,
  ROLLUP_MONTHLY_HEADERS.COMPLETION_TOKENS,
  ROLLUP_MONTHLY_HEADERS.SPEND_USD,
  ROLLUP_MONTHLY_HEADERS.ACTIVE_USERS,
];

/** `_집계_개인월별`에서 숫자여야 하는 열. */
var ROLLUP_PERSON_NUMERIC = [
  ROLLUP_PERSON_HEADERS.SPEND_USD,
  ROLLUP_PERSON_HEADERS.LIMIT_USD,
  ROLLUP_PERSON_HEADERS.REQUESTS,
  ROLLUP_PERSON_HEADERS.PRODUCT_CHAT,
  ROLLUP_PERSON_HEADERS.PRODUCT_CODE,
  ROLLUP_PERSON_HEADERS.PRODUCT_DESIGN,
  ROLLUP_PERSON_HEADERS.PRODUCT_COWORK,
  ROLLUP_PERSON_HEADERS.PRODUCT_OTHER,
];
