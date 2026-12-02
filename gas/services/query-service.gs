/**
 * ===================================================================
 * 조회 서비스 — 대시보드가 읽는 유일한 경로
 * ===================================================================
 * **사용량 탭을 직접 읽지 않는다.** 7,000행 이상을 요청마다 훑으면 6분 제한에 걸린다.
 * `_집계_월별`·`_집계_개인월별`만 읽는다 (CLAUDE.md 2절 제약 5).
 *
 * 비율 계산은 `src/lib/usage-metrics.ts`가 기준이며, 여기서는 **합계와 분모를 함께 돌려주고**
 * 비율 계산을 프론트에 맡긴다. 양쪽에서 비율을 따로 구하면 반올림이 어긋난다.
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
};

/**
 * `_집계_월별`을 읽어 조건에 맞는 행만 돌려준다.
 * @param {{month?: string, subscriptionKey?: string, division?: string}} filter 조회 조건
 * @returns {Object[]} 집계 행 배열
 */
function svc_readMonthlyRollup(filter) {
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
 * 주어진 축으로 사용액을 합산한다.
 * @param {Object[]} rows 집계 행
 * @param {string} field 그룹 축 필드명 (`division`·`model`·`product`·`subscriptionKey` 등)
 * @returns {Object[]} `{label, spendUsd, requests}` 배열 (금액 내림차순)
 */
function svc_groupSpend_(rows, field) {
  var buckets = {};
  for (var i = 0; i < rows.length; i++) {
    var label = rows[i][field] === '' ? '미상' : rows[i][field];
    if (!buckets[label]) buckets[label] = { label: label, spendUsd: 0, requests: 0 };
    buckets[label].spendUsd += rows[i].spendUsd;
    buckets[label].requests += rows[i].requests;
  }

  return Object.keys(buckets)
    .map(function (key) {
      return buckets[key];
    })
    .sort(function (a, b) {
      return b.spendUsd - a.spendUsd;
    });
}

/**
 * 대시보드 상단 요약을 돌려준다.
 *
 * 전월 금액을 함께 담는 이유: 증감률은 `comparePeriods`가 계산하는데, 전월이 0이면
 * `null`(신규)이어야 한다. 프론트가 그 판정을 하려면 **전월 금액 자체**가 필요하다.
 * @param {{month: string}} payload 조회 조건
 * @returns {Object} KPI 요약
 */
function svc_getUsageSummary(payload) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var filter = svc_buildGroupFilter_(groupKey);

  var rows = svc_readMonthlyRollup(svc_withMonth_(filter, month));
  var previous = svc_previousMonth_(month);
  var previousRows = svc_readMonthlyRollup(svc_withMonth_(filter, previous));

  var apiConfig = repo_readApiConfig();
  var totals = svc_sumRows_(rows);

  // 활성 사용자는 행마다 집계돼 있어 단순 합산하면 중복된다. 개인 집계 탭에서 센다.
  var people = svc_readPersonRollup(svc_withMonth_(filter, month));
  var activeEmails = {};
  for (var p = 0; p < people.length; p++) activeEmails[people[p].email] = true;

  var seatTotal = 0;
  var subscriptions = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    // 탭이 선택돼 있으면 그 그룹의 구독만 좌석·한도에 반영한다.
    // 전체 좌석을 그대로 두면 탭마다 분모가 같아져 **도입률이 전부 틀린다.**
    if (groupKey !== '' && SUBSCRIPTIONS[i].groupKey !== groupKey) continue;

    var seats = repo_getSubscriptionSeatTotal(SUBSCRIPTIONS[i].key, apiConfig);
    if (seats !== null) seatTotal += seats;
    subscriptions.push({
      key: SUBSCRIPTIONS[i].key,
      groupKey: SUBSCRIPTIONS[i].groupKey,
      label: SUBSCRIPTIONS[i].label,
      provider: SUBSCRIPTIONS[i].provider,
      company: SUBSCRIPTIONS[i].company,
      seatTotal: seats,
      limitUsd: repo_getSubscriptionLimitUsd(SUBSCRIPTIONS[i].key, apiConfig),
    });
  }

  return {
    month: month,
    previousMonth: previous,
    groupKey: groupKey,
    // 탭 막대를 서버 레지스트리로 그린다. 프론트에 5개를 박아두면 구독이 늘 때 갈린다.
    groups: config_listGroups(),
    spendUsd: totals.spendUsd,
    previousSpendUsd: svc_sumRows_(previousRows).spendUsd,
    requests: totals.requests,
    activeUserCount: svc_countKeys_(activeEmails),
    seatTotal: seatTotal,
    overLimitCount: svc_countOverLimit_(people),
    exchangeRateKrwPerUsd: repo_getExchangeRate(apiConfig),
    subscriptions: subscriptions,
    // Q-9: 실청구는 표시 전용이며 위 계산 어디에도 쓰이지 않는다.
    billing: repo_summarizeBilling(month),
  };
}

/**
 * 그룹 키를 조회 필터로 바꾼다.
 * @param {string} groupKey 그룹 키. 빈 문자열이면 전체
 * @returns {Object} 조회 필터
 */
function svc_buildGroupFilter_(groupKey) {
  if (!groupKey) return {};
  return { groupKeys: config_keysForGroup(groupKey) };
}

/**
 * 필터에 월을 얹은 **새 객체**를 돌려준다. 원본을 고치지 않아 재사용이 안전하다.
 * @param {Object} filter 기존 필터
 * @param {string} month `YYYY-MM`
 * @returns {Object} 월이 더해진 필터
 */
function svc_withMonth_(filter, month) {
  var merged = { month: month };
  if (filter.groupKeys) merged.groupKeys = filter.groupKeys;
  if (filter.division) merged.division = filter.division;
  return merged;
}

/**
 * 축 하나로 묶은 집계 응답을 만든다. 본부·모델·제품·구독이 모두 같은 처리를 한다.
 * @param {{month: string, groupKey?: string}} payload 조회 조건
 * @param {string} field 그룹 축 필드명
 * @returns {{month: string, groupKey: string, rows: Object[]}} 축별 집계
 * @throws {Error} 월 형식이 올바르지 않은 경우
 */
function svc_groupedResponse_(payload, field) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  // 월이 비면 필터가 걸리지 않아 **전체 기간이 합산**된다. 조용한 오답이라 막는다.
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var rows = svc_readMonthlyRollup(svc_withMonth_(svc_buildGroupFilter_(groupKey), month));

  return { month: month, groupKey: groupKey, rows: svc_groupSpend_(rows, field) };
}

/**
 * 행들의 금액·요청수를 합산한다.
 * @param {Object[]} rows 집계 행
 * @returns {{spendUsd: number, requests: number}} 합계
 */
function svc_sumRows_(rows) {
  var spendUsd = 0;
  var requests = 0;
  for (var i = 0; i < rows.length; i++) {
    spendUsd += rows[i].spendUsd;
    requests += rows[i].requests;
  }
  return { spendUsd: spendUsd, requests: requests };
}

/**
 * 직전 달을 돌려준다.
 *
 * ⚠️ `src/lib/usage-metrics.ts`의 `previousMonth()`와 같은 규칙이다.
 * `Date`를 쓰지 않는 이유도 같다 — 시간대 때문에 1월에서 11월이 나올 수 있다.
 * @param {string} month `YYYY-MM`
 * @returns {string} 직전 달 `YYYY-MM`
 */
function svc_previousMonth_(month) {
  var year = parseInt(month.substring(0, 4), 10);
  var monthNumber = parseInt(month.substring(5, 7), 10);
  if (!(year > 0) || !(monthNumber >= 1 && monthNumber <= 12)) return '';

  if (monthNumber === 1) return year - 1 + '-12';
  return year + '-' + lib_pad2(monthNumber - 1);
}

/**
 * 한도를 초과한 인원 수를 센다.
 * @param {Object[]} people 개인 집계 행
 * @returns {number} 초과 인원
 */
function svc_countOverLimit_(people) {
  var count = 0;
  for (var i = 0; i < people.length; i++) {
    var limitUsd = people[i].limitUsd;
    if (limitUsd === null) continue; // 무제한·미배정·등급 미상은 초과 판정 대상이 아니다
    if (limitUsd === 0 ? people[i].spendUsd > 0 : people[i].spendUsd > limitUsd) count++;
  }
  return count;
}

/**
 * `_집계_개인월별`을 읽는다.
 * @param {{month?: string, email?: string, division?: string}} filter 조회 조건
 * @returns {Object[]} 개인 집계 행 배열
 */
function svc_readPersonRollup(filter) {
  var values = io_readAll(SHEET_NAMES.ROLLUP_PERSON);
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  var conditions = filter || {};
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
      limitUsd: lib_cleanText(limitCell) === '' ? null : lib_parseNumber(limitCell),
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
    });
  }
  return rows;
}

/**
 * 본부별 사용액을 돌려준다. (가로 바 차트)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 본부별 집계
 */
function svc_getSpendByDivision(payload) {
  return svc_groupedResponse_(payload, 'division');
}

/**
 * 구독별 사용액을 돌려준다. (구독 현황 미터)
 *
 * `label`에 구독키가 들어간다. 등급을 가리지 못한 사용량은 **그룹 키**(`claude-team` 등)로
 * 담기므로, 화면은 레지스트리에서 찾지 못한 키를 "등급 미상"으로 따로 보여줘야 한다.
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 구독별 집계
 */
function svc_getSpendBySubscription(payload) {
  var result = svc_groupedResponse_(payload, 'subscriptionKey');

  // 레지스트리에 없는 키(= 등급을 가리지 못한 그룹 키)에 읽을 수 있는 이름을 붙인다.
  // `claude-team` 같은 원문이 화면에 그대로 뜨면 총무팀이 무엇인지 알 수 없다.
  for (var i = 0; i < result.rows.length; i++) {
    if (config_findSubscription(result.rows[i].label) === null) {
      result.rows[i].groupLabel = config_groupLabel(result.rows[i].label) + ' (등급 미상)';
    }
  }
  return result;
}

/**
 * 모델별 사용액을 돌려준다. (비중 차트)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 모델별 집계
 */
function svc_getSpendByModel(payload) {
  return svc_groupedResponse_(payload, 'model');
}

/**
 * 제품별 사용액을 돌려준다. (Chat / Claude Code / Cowork 등)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 제품별 집계
 */
function svc_getSpendByProduct(payload) {
  return svc_groupedResponse_(payload, 'product');
}

/**
 * 월별 추이를 돌려준다. (라인 차트)
 *
 * 데이터가 없는 달도 0으로 채워 돌려주는 이유: 건너뛰면 가로축 간격이 불규칙해져
 * 추세가 실제보다 완만해 보인다 (`monthRange`와 같은 취지).
 * @param {{months?: number}} payload 조회할 개월 수 (기본 6)
 * @returns {{rows: Object[]}} 월별 합계
 */
function svc_getSpendTrend(payload) {
  var all = svc_readMonthlyRollup({});
  var monthly = {};
  for (var i = 0; i < all.length; i++) {
    if (!monthly[all[i].month])
      monthly[all[i].month] = { month: all[i].month, spendUsd: 0, requests: 0 };
    monthly[all[i].month].spendUsd += all[i].spendUsd;
    monthly[all[i].month].requests += all[i].requests;
  }

  var months = Object.keys(monthly).sort();
  var limit = (payload && lib_parseNumber(payload.months)) || 6;
  var sliced = months.slice(Math.max(0, months.length - limit));

  return {
    rows: sliced.map(function (month) {
      return monthly[month];
    }),
  };
}

/**
 * 본부 → 부서 → 개인 드릴다운 표를 돌려준다.
 * @param {{month: string, division?: string}} payload 조회 조건
 * @returns {{month: string, division: string, people: Object[]}} 드릴다운 결과
 */
function svc_getDrilldown(payload) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var filter = svc_buildGroupFilter_(groupKey);

  var division = lib_cleanText(payload && payload.division);
  var current = svc_withMonth_(filter, month);
  if (division !== '') current.division = division;

  var people = svc_readPersonRollup(current).sort(function (a, b) {
    return b.spendUsd - a.spendUsd;
  });

  // 전월 금액을 사람·구독 단위로 함께 돌려주는 이유: 증감률은 전월이 0이면 `null`(신규)이어야
  // 하는데, 프론트가 그 판정을 하려면 **전월 금액 자체**가 필요하다. 화면에서 다시 조회하면
  // 같은 탭을 두 번 읽게 된다.
  var previousMonth = svc_previousMonth_(month);
  var previousRows = svc_readPersonRollup(svc_withMonth_(filter, previousMonth));
  var previousSpend = {};
  for (var i = 0; i < previousRows.length; i++) {
    var key = previousRows[i].subscriptionKey + ROLLUP_KEY_SEPARATOR + previousRows[i].email;
    previousSpend[key] = (previousSpend[key] || 0) + previousRows[i].spendUsd;
  }

  for (var p = 0; p < people.length; p++) {
    var personKey = people[p].subscriptionKey + ROLLUP_KEY_SEPARATOR + people[p].email;
    people[p].previousSpendUsd = previousSpend[personKey] || 0;
  }

  return {
    month: month,
    previousMonth: previousMonth,
    groupKey: groupKey,
    division: division,
    groups: config_listGroups(),
    people: people,
  };
}

/**
 * 본인 사용량만 돌려준다. (임직원 포털)
 *
 * 대상 이메일을 세션에서 강제하는 이유: 요청이 보낸 식별자를 믿으면 타인 데이터가 나간다.
 * 관리자만 다른 사람을 지정할 수 있다 (`auth_resolveTargetEmail`).
 *
 * ⚠️ 실청구 금액은 담지 않는다. 관리자 전용이다 (Q-9).
 * @param {{month: string, email?: string}} payload 조회 조건
 * @param {Object} session 현재 세션
 * @returns {Object} 본인 사용량
 */
function svc_getMyUsage(payload, session) {
  var email = auth_resolveTargetEmail(session, payload && payload.email);
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var rows = svc_readPersonRollup({ month: month, email: email });
  var spendUsd = 0;
  for (var i = 0; i < rows.length; i++) spendUsd += rows[i].spendUsd;

  return { month: month, email: email, spendUsd: spendUsd, subscriptions: rows };
}
