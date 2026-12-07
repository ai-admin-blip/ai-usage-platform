/**
 * ===================================================================
 * 사용량 수집 — Analytics API → 사용량 탭
 * ===================================================================
 * 설계 근거는 전부 **2026-12-07 실측**이다 (`debug_verifyAnalyticsApi`).
 * 추측으로 만든 부분이 없다 (CLAUDE.md §7).
 */

/**
 * 금액은 **센트**다 (2026-12-07 실측).
 *
 * 판정 근거: 2026-11 합계가 `1,835,187.72`로 왔는데 시트의 그 달 실사용액은 약
 * $18,298이다 — 정확히 100배다. 한 행의 샘플도 같은 말을 한다:
 * 296요청에 `11837.654750`이면 달러일 때 요청당 $40, 센트일 때 $0.40이다.
 * 한도 API가 `"50000"`으로 $500을 뜻하는 것과 같은 규약이다 (Q-33).
 */
var ANALYTICS_AMOUNT_DIVISOR = 100;

/** 조회할 묶음 축. 사용량 탭의 한 행이 `이메일 × product × model`이라 그대로 맞춘다. */
var ANALYTICS_GROUP_BY = ['actor', 'product', 'model'];

/** 토큰 합계가 `total_tokens`와 이 비율 넘게 벌어지면 진단에 적는다. */
var TOKEN_MISMATCH_TOLERANCE = 0.01;

/**
 * 한 구독의 한 달치 사용량을 Analytics API에서 가져와 **탭에 반영한다.**
 *
 * `confirm` 없이 부르면 **아무것도 쓰지 않고** 무엇을 쓸지만 돌려준다 (§5.4).
 * 그 달의 기존 행을 지우고 다시 쓰는 작업이라 되돌릴 수 없다.
 * @param {string} groupKey 구독 그룹 키 (`claude-ent` 등)
 * @param {string} month `YYYY-MM`
 * @param {{confirm?: boolean, actor?: string}} [options] 실행 옵션
 * @returns {Object} 수집 보고서
 */
function svc_collectClaudeUsage(groupKey, month, options) {
  var settings = options || {};
  var report = svc_emptyCollectReport_(groupKey, month);

  var sheetName = config_usageSheetForGroup(groupKey);
  if (sheetName === '') {
    report.reason = '`' + groupKey + '`에 연결된 사용량 탭이 없습니다.';
    return report;
  }
  report.sheetName = sheetName;

  var propertyName = ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey];
  if (!propertyName || !PropertiesService.getScriptProperties().getProperty(propertyName)) {
    report.reason = '스크립트 속성 `' + propertyName + '`이 없습니다.';
    return report;
  }

  var ranges = svc_kstMonthRanges_(month);
  var usage = svc_fetchAnalyticsRanges_(groupKey, ranges, 'usage');
  if (!usage.ok) {
    report.reason = '사용량 조회 실패 — ' + usage.reason;
    return report;
  }
  report.refreshedAt = usage.refreshedAt;

  var cost = svc_fetchAnalyticsRanges_(groupKey, ranges, 'cost');
  if (!cost.ok) {
    /*
      금액만 실패했을 때 **토큰만 쓰지 않는다.** Claude Enterprise는 후결제라
      금액이 곧 비용이고 (Q-20), 금액 없이 덮어쓰면 그 달 비용이 통째로 $0이 된다.
      기존 행을 지우는 작업이라 "일부만 성공"이 가장 나쁜 결과다.
    */
    report.reason = '금액 조회 실패 — ' + cost.reason + ' (토큰만 쓰지 않고 멈춥니다)';
    return report;
  }

  var merged = svc_mergeAnalyticsRows_(usage.rows, cost.rows, report);
  report.rows = merged.length;
  report.existingRows = repo_countUsageMonth(sheetName, month);

  if (!settings.confirm) {
    report.reason = '미리보기입니다. `confirm: true`로 불러야 실제로 씁니다.';
    return report;
  }

  /*
    감사 로그를 **먼저** 남긴다. 기존 행을 지우는 작업이라, 지우는 데 성공하고
    기록에 실패하면 **무엇을 지웠는지 아무 데도 남지 않는다** (Q-35와 같은 이유).
  */
  repo_appendAudit(
    {
      actor: settings.actor || 'trigger',
      action: 'collectUsage',
      subscriptionKey: groupKey,
      before: sheetName + ' ' + month + ' ' + report.existingRows + '행',
      after: merged.length + '행 · $' + report.spendUsd.toFixed(2),
      result: AUDIT_RESULT.SUCCESS,
    },
    'collect-usage',
  );

  var result = repo_replaceUsageMonth(sheetName, month, merged);
  report.deleted = result.deleted;
  report.written = result.written;
  report.applied = true;
  report.reason = '';
  return report;
}

/**
 * 빈 보고서를 만든다.
 * @param {string} groupKey 구독 그룹 키
 * @param {string} month `YYYY-MM`
 * @returns {Object} 초기 보고서
 */
function svc_emptyCollectReport_(groupKey, month) {
  return {
    groupKey: groupKey,
    month: month,
    applied: false,
    sheetName: '',
    rows: 0,
    existingRows: 0,
    deleted: 0,
    written: 0,
    spendUsd: 0,
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    skippedNoEmail: 0,
    products: [],
    warnings: [],
    refreshedAt: '',
    bucketDays: 0,
    firstBucket: '',
    lastBucket: '',
    reason: '',
  };
}

/**
 * 사용량 행과 금액 행을 **같은 키로 묶는다.**
 *
 * 둘을 합치는 이유: 토큰은 `usage`에만, 금액은 `cost`에만 있다. 같은 묶음 축으로
 * 불렀으므로 키가 1:1로 맞는다 (2026-11 실측 — 양쪽 다 5,218행).
 *
 * 하루 단위 버킷을 월 단위로 **더해 올린다.** 탭의 한 행이 한 달이기 때문이다.
 * @param {Object[]} usageRows 사용량 응답 행
 * @param {Object[]} costRows 금액 응답 행
 * @param {Object} report 진단을 담을 보고서 (수정된다)
 * @returns {Object[]} 탭에 쓸 행 배열
 */
function svc_mergeAnalyticsRows_(usageRows, costRows, report) {
  var buckets = {};
  var products = {};
  var tokenSum = 0;
  var totalTokenField = 0;

  var days = {};

  for (var u = 0; u < usageRows.length; u++) {
    var row = usageRows[u];
    // 어느 날짜가 실제로 들어왔는지 센다. KST 범위를 넣었는데 하루 버킷이
    // UTC 자정에 스냅되면 **마지막 날이 통째로 잘릴 수 있다.**
    // 금액이 왼 적은지를 추측하지 않고 일자로 확인한다.
    days[lib_cleanText(row.starting_at, '').substring(0, 10)] = true;

    var key = svc_analyticsKey_(row.group, report);
    if (key === '') continue;

    var bucket = svc_ensureBucket_(buckets, key, row.group);
    products[bucket.product] = true;

    var usage = row.usage || {};
    var prompt =
      svc_sumTokenValue_(usage.uncached_input_tokens) +
      svc_sumTokenValue_(usage.cache_read_input_tokens) +
      svc_sumTokenValue_(usage.cache_creation);
    var completion = svc_sumTokenValue_(usage.output_tokens);

    bucket.promptTokens += prompt;
    bucket.completionTokens += completion;
    bucket.requests += svc_sumTokenValue_(usage.requests);

    tokenSum += prompt + completion;
    totalTokenField += svc_sumTokenValue_(usage.total_tokens);
  }

  for (var c = 0; c < costRows.length; c++) {
    var costRow = costRows[c];
    var costKey = svc_analyticsKey_(costRow.group, report);
    if (costKey === '') continue;

    var costBucket = svc_ensureBucket_(buckets, costKey, costRow.group);
    var cost = costRow.cost || {};
    costBucket.spendUsd += (Number(cost.amount) || 0) / ANALYTICS_AMOUNT_DIVISOR;
    /*
      요청수는 **양쪽에 다 있다.** 사용량 쪽이 비어 있을 때만 금액 쪽을 쓴다 —
      그냥 더하면 두 배가 되고, 활성 사용자·도입률이 전부 부풀려진다.
    */
    if (costBucket.requests === 0) costBucket.requests += svc_sumTokenValue_(cost.requests);
  }

  svc_checkTokenSum_(tokenSum, totalTokenField, report);

  var rows = [];
  var keys = Object.keys(buckets);
  for (var k = 0; k < keys.length; k++) {
    var item = buckets[keys[k]];
    rows.push(item);
    report.spendUsd += item.spendUsd;
    report.requests += item.requests;
    report.promptTokens += item.promptTokens;
    report.completionTokens += item.completionTokens;
  }
  report.products = Object.keys(products).sort();

  var dayList = Object.keys(days).sort();
  report.bucketDays = dayList.length;
  report.firstBucket = dayList.length > 0 ? dayList[0] : '';
  report.lastBucket = dayList.length > 0 ? dayList[dayList.length - 1] : '';

  return rows;
}

/**
 * 입력+출력 합이 `total_tokens`와 맞는지 보고 **어긋나면 진단에 적는다.**
 *
 * 확인하는 이유: `cache_creation`이 숫자인지 객체인지 문서가 말해주지 않는다.
 * 합산 방식이 틀렸는데 조용히 쓰면 토큰이 적게·많게 들어가고,
 * 나중에 그 차이를 되짚을 단서가 아무 데도 없다.
 * @param {number} tokenSum 입력+출력 합
 * @param {number} totalTokenField `total_tokens` 합
 * @param {Object} report 보고서 (수정된다)
 * @returns {void}
 */
function svc_checkTokenSum_(tokenSum, totalTokenField, report) {
  if (!(totalTokenField > 0)) return;

  var gap = Math.abs(tokenSum - totalTokenField) / totalTokenField;
  if (gap <= TOKEN_MISMATCH_TOLERANCE) return;

  report.warnings.push(
    '토큰 합이 `total_tokens`와 ' +
      (gap * 100).toFixed(1) +
      '% 어긋납니다 (입출력 합 ' +
      tokenSum +
      ' vs ' +
      totalTokenField +
      '). `cache_creation` 합산 방식을 다시 봐야 합니다.',
  );
}

/**
 * 응답의 묶음 정보에서 키를 만든다. 이메일이 없으면 빈 문자열을 돌려준다.
 *
 * 이메일 없는 행을 **버리고 세는** 이유: 사용량 탭은 사람 단위로 모이고 명부와
 * 이메일로 맞춘다. 사람 아닌 사용량(API 키 등)에 가짜 이메일을 붙이면
 * **없는 사람이 명부 밖 인원으로 생긴다.** 몇 건인지는 보고서에 남긴다.
 * @param {Object} group 응답의 `group`
 * @param {Object} report 보고서 (수정된다)
 * @returns {string} 묶음 키. 이메일이 없으면 `''`
 */
function svc_analyticsKey_(group, report) {
  var actor = (group && group.actor) || null;
  var email = lib_normalizeEmail(actor && (actor.email_address || actor.email));
  if (email === '') {
    report.skippedNoEmail++;
    return '';
  }
  return email + '|' + lib_cleanText(group.product, '') + '|' + lib_cleanText(group.model, '미상');
}

/**
 * 키에 해당하는 누적 칸을 꺼낸다. 없으면 만든다.
 * @param {Object} buckets 누적 맵
 * @param {string} key 묶음 키
 * @param {Object} group 응답의 `group`
 * @returns {Object} 누적 칸
 */
function svc_ensureBucket_(buckets, key, group) {
  if (!buckets[key]) {
    var actor = group.actor || {};
    buckets[key] = {
      accountEmail: lib_normalizeEmail(actor.email_address || actor.email),
      /*
        제공사 표기(`claude_code`)를 우리 표기(`Claude Code`)로 바꿔 적는다.
        그대로 쓰면 같은 탭 안에서 수기 행과 수집 행이 **서로 다른 제품**으로 읽힌다.
      */
      product: repo_categorizeProduct_(group.product),
      model: lib_cleanText(group.model, '미상'),
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      spendUsd: 0,
    };
  }
  return buckets[key];
}

/**
 * 토큰 칸을 숫자로 만든다. **객체로 와도 받는다.**
 *
 * `cache_creation`이 숫자인지 `{ephemeral_5m_input_tokens, …}` 같은 객체인지
 * 문서가 말해주지 않는다. 한쪽만 가정하면 다른 쪽에서 조용히 0이 되고,
 * 그러면 토큰이 적게 잡히는데 아무도 모른다.
 * @param {*} value 토큰 값
 * @returns {number} 숫자 합계
 */
function svc_sumTokenValue_(value) {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') {
    var total = 0;
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) total += svc_sumTokenValue_(value[keys[i]]);
    return total;
  }
  return Number(value) || 0;
}

/**
 * `YYYY-MM`을 **KST 월 경계**의 RFC3339 범위로 바꾼다.
 *
 * UTC 자정을 그대로 쓰지 않는 이유: `2026-11-01T00:00:00Z`는 KST로 11월 1일
 * **오전 9시**다. 그대로 모으면 11월 1일 새벽 9시간이 빠지고 12월 1일 9시간이
 * 들어와, 우리 월(KST)과 어긋난 금액이 탭에 들어간다.
 * API가 자정이 아닌 시각을 받는 것은 2026-12-07에 확인했다.
 * @param {string} month `YYYY-MM`
 * @returns {Object[]} `{startIso, endIso}` 배열 (1개 또는 2개)
 */
function svc_kstMonthRanges_(month) {
  var year = Number(month.substring(0, 4));
  var monthNumber = Number(month.substring(5, 7));
  var start = Date.UTC(year, monthNumber - 1, 1) - 9 * 3600000;
  var end = Date.UTC(year, monthNumber, 1) - 9 * 3600000;

  /*
    한 요청은 **31일까지**다. 31일인 달은 정확히 31일이라 경계에 걸린다 —
    상한이 미만이면 **그 달이 통째로 안 들어온다.** 문서가 포함인지 미만인지
    말해주지 않아 확인할 방법이 실행뿐인데, 그때는 12월이 이미 비어 있다.
    두 토막으로 나누면 그 질문 자체가 없어진다. 행은 어차피 키로 묶어
    더해 올리므로 나눠 받아도 결과가 같다.
  */
  var days = Math.round((end - start) / 86400000);
  if (days <= 30) {
    return [{ startIso: svc_toRfc3339_(start), endIso: svc_toRfc3339_(end) }];
  }

  var middle = start + Math.floor(days / 2) * 86400000;
  return [
    { startIso: svc_toRfc3339_(start), endIso: svc_toRfc3339_(middle) },
    { startIso: svc_toRfc3339_(middle), endIso: svc_toRfc3339_(end) },
  ];
}

/**
 * 여러 토막을 연속해서 조회하고 행을 이어 붙인다.
 *
 * 한 토막이라도 실패하면 **전체를 실패로 돌린다.** 절반만 받아 쓰면
 * 그 달 금액이 절반으로 줄어든 쵄 탭에 들어가고, 기존 행은 이미 지워진 뒤다.
 * @param {string} groupKey 구독 그룹 키
 * @param {Object[]} ranges 조회 범위 배열
 * @param {string} endpoint `usage` 또는 `cost`
 * @returns {{ok: boolean, rows: Object[], reason: string, refreshedAt: string}} 조회 결과
 */
function svc_fetchAnalyticsRanges_(groupKey, ranges, endpoint) {
  var rows = [];
  var refreshedAt = '';

  for (var i = 0; i < ranges.length; i++) {
    var result = provider_fetchAnthropicAnalytics(groupKey, {
      endpoint: endpoint,
      startIso: ranges[i].startIso,
      endIso: ranges[i].endIso,
      groupBy: ANALYTICS_GROUP_BY,
      bucket: '1d',
    });
    if (!result.ok) {
      return { ok: false, rows: [], reason: result.reason, refreshedAt: '' };
    }
    for (var r = 0; r < result.rows.length; r++) rows.push(result.rows[r]);
    if (result.refreshedAt !== '') refreshedAt = result.refreshedAt;
  }

  return { ok: true, rows: rows, reason: '', refreshedAt: refreshedAt };
}

/**
 * 밀리초를 밀리초 자리 없는 RFC3339로 만든다.
 * @param {number} ms UTC 밀리초
 * @returns {string} `YYYY-MM-DDTHH:mm:ssZ`
 */
function svc_toRfc3339_(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
