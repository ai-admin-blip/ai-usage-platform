/**
 * ===================================================================
 * Analytics API 탐침 — 수집기를 짜기 **전에** 돌린다
 * ===================================================================
 *
 * 왜 탐침부터인가 (CLAUDE.md §7): 문서는 `group_by`에 `actor`가 있다고만 말하고,
 * **그게 이메일을 주는지 `user_id`만 주는지는 말하지 않는다.** 명부와 맞추려면 이메일이
 * 필요한데, ID만 온다면 멤버 목록으로 한 번 더 뒤집어야 한다 — 수집기의 구조가 달라진다.
 *
 * 그리고 **Claude Team에도 되는지**를 문서가 말하지 않는다. 레거시 usage API는
 * "Console organizations only"이고 Claude Code 분석은 "구독 사용량 미포함"을 명시한다.
 * 세 구독을 모두 두드려 보면 그 답이 한 번에 나온다.
 *
 * 이 함수는 **아무것도 바꾸지 않는다.**
 */

/**
 * Analytics API가 무엇을 돌려주는지 찍는다. **편집기에서 직접 부른다.**
 *
 * 조회 범위를 짧게 잡는 이유: 모양만 보면 되고, 한 요청 31일 제한이 있어 길게 잡을수록
 * 느리고 실패 원인이 섞인다.
 * @param {string} [month] `YYYY-MM`. 생략하면 직전 달
 * @returns {void}
 */
function debug_verifyAnalyticsApi(month) {
  var target = lib_normalizeMonth(month) || svc_previousMonth_(lib_normalizeMonth(new Date()));
  // 버전을 먼저 찍는다. GAS는 **붙여넣기 ≠ 배포**라, 이 줄이 없으면
  // "새 번들이 안 붙은 것"과 "드롭다운이 옛 함수를 잡은 것"이 **같은 로그**로 보인다.
  Logger.log('=== Analytics API 탐침 (v' + APP_VERSION + ') ===');
  Logger.log('대상 월: ' + target + ' · 아무것도 바꾸지 않습니다.');
  Logger.log('');

  var range = debug_monthRangeIso_(target);
  var groups = Object.keys(ANTHROPIC_ADMIN_KEY_PROPERTIES);
  var properties = PropertiesService.getScriptProperties();

  for (var g = 0; g < groups.length; g++) {
    var groupKey = groups[g];
    Logger.log('■ ' + groupKey);

    if (!properties.getProperty(ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey])) {
      Logger.log('  ⬜ 스크립트 속성이 없습니다 — 건너뜁니다.');
      Logger.log('     (`' + ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey] + '`)');
      Logger.log('');
      continue;
    }

    debug_probeAnalytics_(groupKey, range);
    Logger.log('');
  }

  // 금액까지 **이어서** 돌린다. 둘을 나눠 두면 편집기 드롭다운에서
  // 한쪽만 골라 돌리게 되고, 그러면 두 로그가 거의 같아 무엇을 돌렸는지 헷갈린다.
  // 둘 다 읽기 전용이라 한 번에 도는 데 위험이 없다.
  Logger.log('');
  // 사용량 조회가 방금 여러 페이지를 끌어왔다. 바로 금액을 부르면
  // **우리가 우리 한도를 때린다** — 직전 실행에서 429가 난 자리다.
  Utilities.sleep(3000);
  debug_verifyAnalyticsCost(target);
}

/**
 * 한 구독에 대해 Analytics를 조회하고 모양을 찍는다.
 * @param {string} groupKey 구독 그룹 키
 * @param {{startIso: string, endIso: string}} range 조회 범위
 * @returns {void}
 */
function debug_probeAnalytics_(groupKey, range) {
  var result = provider_fetchAnthropicAnalytics(groupKey, {
    startIso: range.startIso,
    endIso: range.endIso,
    groupBy: ['actor', 'model', 'product'],
    bucket: '1d',
  });

  if (!result.ok) {
    Logger.log('  ❌ 실패 — ' + result.reason);
    if (result.status === 403) {
      Logger.log('     → 이 구독에서는 Analytics가 허용되지 않았을 수 있습니다.');
    }
    if (result.status === 404) {
      Logger.log('     → 엔드포인트가 없습니다. 이 조직 유형에서는 못 쓰는 것입니다.');
    }
    return;
  }

  Logger.log(
    '  ✅ ' +
      result.rows.length +
      '행 · 배열 표기 `group_by' +
      (result.usedBracket ? '[]' : '') +
      '`',
  );
  if (result.refreshedAt !== '') Logger.log('     갱신 시각: ' + result.refreshedAt);

  if (result.rows.length === 0) {
    Logger.log('     (그 달 데이터가 없습니다 — 다른 달로 다시 보세요)');
    return;
  }

  debug_describeAnalyticsRows_(result.rows);
}

/**
 * 응답 행에서 **수집기가 알아야 할 것**만 추려 찍는다.
 *
 * 전체 JSON을 찍지 않는 이유: 수백 행이고 **개인 이메일이 그대로 로그에 남는다** (§5.7).
 * 필요한 것은 ① `actor`가 이메일을 주는가 ② `product`에 어떤 값이 오는가 ③ 토큰 필드
 * 이름이 무엇인가, 셋뿐이다.
 * @param {Object[]} rows 응답 행
 * @returns {void}
 */
function debug_describeAnalyticsRows_(rows) {
  var first = rows[0];

  // ① group 안에 무엇이 들어 있는지. 키 이름만 보면 구조를 알 수 있다.
  var groupKeys = first.group ? Object.keys(first.group) : [];
  Logger.log('     group 키: ' + (groupKeys.join(' / ') || '(없음)'));

  var actor = first.group && first.group.actor;
  if (actor && typeof actor === 'object') {
    var actorKeys = Object.keys(actor);
    Logger.log('     actor 키: ' + actorKeys.join(' / '));
    // 이메일이 오는지가 명부 매칭의 갈림길이다.
    // 값 자체는 찍지 않고 **도메인만** 찍는다 (§5.7).
    // `@`가 없는 값일 때 `indexOf`가 -1을 돌려 **전체가 노출된다** — 먼저 막는다.
    var email = lib_normalizeEmail(actor.email_address || actor.email);
    var at = email.indexOf('@');
    var shape =
      email === ''
        ? '❌ 없음 — 멤버 목록으로 user_id를 뒤집어야 합니다'
        : at >= 0
          ? '✅ 있음 (' + email.substring(at) + ')'
          : '⚠ 값은 있지만 이메일 형식이 아닙니다';
    Logger.log('     actor 이메일: ' + shape);
  } else if (actor) {
    Logger.log('     actor: ' + String(actor).substring(0, 40) + ' (객체가 아님)');
  }

  // ② `product` 값 분포 — 이것이 산출물 축의 대용이다 (V-6).
  var products = {};
  var models = {};
  for (var i = 0; i < rows.length; i++) {
    var group = rows[i].group || {};
    products[lib_cleanText(group.product, '(없음)')] = true;
    models[lib_cleanText(group.model, '(없음)')] = true;
  }
  Logger.log('     product 값: ' + Object.keys(products).join(' / '));
  Logger.log('     model 값: ' + Object.keys(models).slice(0, 8).join(' / '));

  // ③ 토큰·요청수 필드 이름. 사용량 탭에 옮겨 적으려면 이름이 맞아야 한다.
  var usageKeys = first.usage ? Object.keys(first.usage) : [];
  Logger.log('     usage 키: ' + usageKeys.join(' / '));
  Logger.log(
    '     첫 행 기간: ' + lib_cleanText(first.starting_at) + ' ~ ' + lib_cleanText(first.ending_at),
  );
}

/**
 * `YYYY-MM`을 그 달의 RFC3339 시작·끝으로 바꾼다.
 *
 * 끝을 **다음 달 1일**로 두는 이유: 말일의 마지막 하루가 빠지지 않게 한다.
 * API가 `ending_at`을 배타적으로 보든 포괄적으로 보든 그 달은 전부 들어온다.
 * @param {string} month `YYYY-MM`
 * @returns {{startIso: string, endIso: string}} RFC3339 범위
 */
function debug_monthRangeIso_(month) {
  var year = Number(month.substring(0, 4));
  var monthNumber = Number(month.substring(5, 7));
  var nextYear = monthNumber === 12 ? year + 1 : year;
  var nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;

  return {
    startIso: month + '-01T00:00:00Z',
    endIso: String(nextYear) + '-' + lib_pad2(nextMonth) + '-01T00:00:00Z',
  };
}

/**
 * 금액(cost) 엔드포인트가 **얼마나 잘게 쪼개지는지** 찍는다. **읽기 전용.**
 *
 * 이 탐침이 따로 있는 이유: `usage` 응답에는 **금액이 없다** (2026-12-07 실측 —
 * `uncached_input_tokens`·`requests` 등 토큰과 건수뿐). Claude Enterprise는 후결제라
 * **금액이 곧 비용**이므로 (Q-20), 금액 없이 사용량 탭을 채우면 그 구독의 비용이
 * 통째로 $0이 된다.
 *
 * 그리고 쪼개지는 정도가 수집기의 구조를 정한다. 사용량 탭의 한 행은
 * `이메일 × product × model`인데, 금액이 **사람 단위까지만** 나온다면 그 행에
 * 금액을 채울 방법이 없다 — 배분하면 **청구서에 없는 숫자**를 만들게 된다 (Q-22).
 * 그래서 조합을 **넓은 것부터 좁은 것까지** 두드려 어디까지 되는지 본다.
 * @param {string} [month] `YYYY-MM`. 생략하면 직전 달
 * @returns {void}
 */
function debug_verifyAnalyticsCost(month) {
  var target = lib_normalizeMonth(month) || svc_previousMonth_(lib_normalizeMonth(new Date()));
  Logger.log('=== Analytics 금액(cost) 탐침 ===');
  Logger.log('대상 월: ' + target + ' · 아무것도 바꾸지 않습니다.');
  Logger.log('');

  var range = debug_monthRangeIso_(target);
  var groups = Object.keys(ANTHROPIC_ADMIN_KEY_PROPERTIES);
  var properties = PropertiesService.getScriptProperties();

  for (var g = 0; g < groups.length; g++) {
    var groupKey = groups[g];
    Logger.log('■ ' + groupKey);

    if (!properties.getProperty(ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey])) {
      Logger.log('  ⬜ 스크립트 속성이 없습니다 — 건너뜁니다.');
      Logger.log('');
      continue;
    }

    /*
      **가장 잘게 쪼개는 조합부터** 두드리고, 되면 거기서 멈춘다.
      사용량 탭의 한 행이 `이메일 × product × model`이라 그게 되면
      더 볼 것이 없다. 네 개를 항상 다 부르면 **한도를 스스로 때린다** —
      직전 실행에서 429가 난 자리다.
    */
    var combos = [['actor', 'product', 'model'], ['actor', 'product'], ['actor'], []];
    for (var c = 0; c < combos.length; c++) {
      if (debug_probeCostCombo_(groupKey, range, combos[c])) break;
    }
    Logger.log('');
  }

  debug_probeKstBoundary_(target);

  Logger.log('— 끝 —');
}

/**
 * 금액을 한 조합으로 조회하고 결과 한 줄을 찍는다.
 * @param {string} groupKey 구독 그룹 키
 * @param {{startIso: string, endIso: string}} range 조회 범위
 * @param {string[]} groupBy 묶음 축
 * @returns {boolean} 더 이상 시도할 필요가 없으면 true
 */
function debug_probeCostCombo_(groupKey, range, groupBy) {
  var label = groupBy.length === 0 ? '(묶음 없음)' : groupBy.join(' + ');
  var result = provider_fetchAnthropicAnalytics(groupKey, {
    endpoint: 'cost',
    startIso: range.startIso,
    endIso: range.endIso,
    groupBy: groupBy,
    bucket: '1d',
  });

  if (!result.ok) {
    Logger.log('  ❌ ' + label + ' — ' + result.reason);
    // 400만 "이 축은 안 된다"는 뜻이다. 429·403은 축과 무관하므로
    // 더 좁은 조합으로 내려가는 것이 의미가 없다 — 거기서 멈춘다.
    return result.status !== 400;
  }

  Logger.log('  ✅ ' + label + ' — ' + result.rows.length + '행');
  if (result.rows.length === 0) return true;

  // 금액 칸의 **이름과 단위**가 핵심이다. 센트인지 달러인지 틀리면 100배 어긋난다
  // (한도 API가 최소 단위 문자열을 쓴다 — Q-33).
  var first = result.rows[0];
  var valueKeys = [];
  var names = Object.keys(first);
  for (var i = 0; i < names.length; i++) {
    if (names[i] !== 'group' && names[i] !== 'starting_at' && names[i] !== 'ending_at') {
      valueKeys.push(names[i] + '=' + debug_shortValue_(first[names[i]]));
    }
  }
  Logger.log('     값 칸: ' + valueKeys.join(' · '));

  debug_describeCostUnit_(result.rows);
  return true;
}

/**
 * 금액의 **단위**를 판정해 찍는다. 추가 호출 없이 받아둔 행만 쓴다.
 *
 * 단위를 모르고 수집기를 짜면 **100배 틀린 금액**이 사용량 탭에 들어가고,
 * Claude Enterprise는 후결제라 그게 그대로 비용이 된다 (Q-20).
 * 한도 API가 `"50000"`으로 $500을 뜻하는 전례가 있어 (Q-33) 이름만으로는
 * 알 수 없다.
 *
 * **합계로 판정하는 이유**: 시트에 적힌 2026-11 실사용액은 약 $18,298이다
 * (§9.5 — ChatGPT 포함이라 Claude는 그보다 작다). 합계가 만 단위면 달러,
 * 백만 단위면 센트다 — 두 자릿수가 섮일 일이 없어 판정이 붙는다.
 * @param {Object[]} rows 금액 응답 행
 * @returns {void}
 */
function debug_describeCostUnit_(rows) {
  var currencies = {};
  var sumAmount = 0;
  var sumList = 0;
  var sumRequests = 0;
  var nonNumeric = 0;

  for (var i = 0; i < rows.length; i++) {
    var cost = rows[i].cost;
    if (!cost) continue;

    currencies[lib_cleanText(cost.currency, '(없음)')] = true;
    var amount = Number(cost.amount);
    if (isNaN(amount)) nonNumeric++;
    else sumAmount += amount;
    sumList += Number(cost.list_amount) || 0;
    sumRequests += Number(cost.requests) || 0;
  }

  Logger.log('     통화: ' + Object.keys(currencies).join(' / '));
  Logger.log(
    '     합계 amount=' +
      sumAmount.toFixed(2) +
      ' · list_amount=' +
      sumList.toFixed(2) +
      ' · requests=' +
      sumRequests,
  );
  if (nonNumeric > 0) Logger.log('     ⚠ 숫자가 아닌 amount ' + nonNumeric + '건');

  // 샘플은 숫자뿐이라 로그에 남겨도 안전하다 (§5.7 — 개인 정보 아님).
  Logger.log('     샘플: ' + JSON.stringify(rows[0].cost));

  // **판정을 코드가 말한다.** 사람이 자릿수를 세게 하면 세다 틀린다.
  var verdict =
    sumAmount >= 1000 && sumAmount <= 100000
      ? '달러(만 단위) — 그대로 쓴다'
      : sumAmount > 100000
        ? '센트로 보인다 — 100으로 나눠야 한다'
        : '판정 불가 — 합계가 너무 작다. 다른 달로 다시 본다';
  Logger.log('     → 단위 판정: ' + verdict + ' (시트 11월 실사용액 약 $18,298 기준)');
}

/**
 * 값을 짧게 줄여 찍는다. 객체면 키만 보여준다.
 *
 * 전체를 찍지 않는 이유: 금액 객체 안에 조직·사용자 식별자가 섞여 있을 수 있다 (§5.7).
 * @param {*} value 원본 값
 * @returns {string} 요약 문자열
 */
function debug_shortValue_(value) {
  if (value === null || value === undefined) return '(없음)';
  if (typeof value === 'object') {
    return '{' + Object.keys(value).join(',') + '}';
  }
  return String(value).substring(0, 24);
}

/**
 * 조회 범위를 **KST 월 경계**로 줘도 받는지 확인한다.
 *
 * 왜 보는가: 우리 월은 KST인데 `starting_at`은 UTC다. `2026-11-01T00:00:00Z`는
 * KST로 11월 1일 **오전 9시**라, 그대로 쓰면 **11월 1일 새벽 9시간이 빠지고 12월 1일
 * 9시간이 들어온다.** 하루 단위 버킷이 UTC 자정에만 맞춰진다면 이 보정을 못 하므로,
 * 그때는 "UTC 기준으로 모았다"를 집계가 밝혀야 한다 — 조용히 어긋나게 두지 않는다.
 * @param {string} month `YYYY-MM`
 * @returns {void}
 */
function debug_probeKstBoundary_(month) {
  Logger.log('■ KST 경계 수용 여부');

  var groupKey = 'claude-ent';
  if (
    !PropertiesService.getScriptProperties().getProperty(ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey])
  ) {
    Logger.log('  ⬜ 건너뜁니다 (속성 없음)');
    return;
  }

  // KST 11-01 00:00 = UTC 10-31 15:00. 자정이 아닌 시각을 받아주는지가 전부다.
  var utc = debug_monthRangeIso_(month);
  var kstStart = new Date(Date.parse(utc.startIso) - 9 * 3600000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  var kstEnd = new Date(Date.parse(utc.endIso) - 9 * 3600000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');

  var result = provider_fetchAnthropicAnalytics(groupKey, {
    startIso: kstStart,
    endIso: kstEnd,
    groupBy: ['actor'],
    bucket: '1d',
  });

  Logger.log('  범위: ' + kstStart + ' ~ ' + kstEnd);
  if (result.ok) {
    Logger.log('  ✅ 받습니다 — ' + result.rows.length + '행. KST 월 경계로 모을 수 있습니다.');
  } else if (result.status === 400) {
    Logger.log('  ❌ 거부 — ' + result.reason);
    Logger.log('     → 버킷이 UTC 자정에만 맞습니다. 집계가 "UTC 기준"임을 밝혀야 합니다.');
  } else {
    // **429·403으로는 결론을 내지 않는다.** 직전 실행에서 429를 받고도
    // "UTC 자정에만 맞는다"고 단정해 **거짓 실패 신호**를 만들었다 (§9.8).
    // 모르는 것을 모른다고 말해야 다시 돌려보게 된다.
    Logger.log('  ⚠ 판정 불가 — ' + result.reason);
    Logger.log('     → 축의 문제가 아니라 호출 자체가 막혔습니다. 다시 돌려야 알 수 있습니다.');
  }
}
