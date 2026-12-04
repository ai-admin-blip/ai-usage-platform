/**
 * ===================================================================
 * Admin API 연결 확인 — 쓰기 코드를 짜기 **전에** 돌린다
 * ===================================================================
 *
 * 왜 진단부터인가 (CLAUDE.md §7 — 추측 구현 금지):
 * Spend Limits 문서에 `spend_limits_admin_api_writes_not_enabled`(403) 오류가 있다 —
 * *"cannot retrieve, set or delete spend limits with an Admin API credential"*.
 * **Admin 키로 한도 읽기·쓰기가 막혀 있을 수 있다.** 되는지 모르는 채 동기화 코드를 짜면
 * 기존 GAS의 OpenAI 연동처럼 동작하지 않는 코드가 남는다.
 *
 * 이 함수는 **아무것도 바꾸지 않는다.** 읽기만 하고 응답을 그대로 보여준다.
 */

/**
 * 구독별로 Admin API가 **실제로 무엇을 돌려주는지** 찍는다. **편집기에서 직접 부른다.**
 *
 * 개인 이메일을 로그에 쏟지 않는 이유: 감사 로그·실행 로그에 명부가 그대로 남는다
 * (CLAUDE.md §5.7). 건수와 **명부와의 매칭 결과**만 세고, 예시는 도메인만 보여준다.
 * @returns {void}
 */
function debug_verifyAdminApi() {
  Logger.log('=== Anthropic Admin API 연결 확인 ===');
  Logger.log('아무것도 바꾸지 않습니다. 읽기만 합니다.');
  Logger.log('');

  var groups = Object.keys(ANTHROPIC_ADMIN_KEY_PROPERTIES);
  var properties = PropertiesService.getScriptProperties();

  for (var g = 0; g < groups.length; g++) {
    var groupKey = groups[g];
    var property = ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey];
    Logger.log('■ ' + groupKey + '  (스크립트 속성 `' + property + '`)');

    var key = properties.getProperty(property);
    if (!key) {
      Logger.log('  ⬜ 속성이 없습니다 — 건너뜁니다.');
      Logger.log('     설정: 프로젝트 설정 → 스크립트 속성 → ' + property);
      Logger.log('');
      continue;
    }
    // 키 자체는 절대 찍지 않는다. 형식만 확인한다 (Q-7: `sk-ant-admin01-…` 여부).
    Logger.log('  · 키 등록됨 — 길이 ' + key.length + ', 접두 `' + key.substring(0, 14) + '…`');

    debug_probeMembers_(groupKey);
    debug_probeSpendLimits_(groupKey);
    Logger.log('');
  }

  Logger.log('— 끝 —');
  Logger.log('한도 조회가 403이면 Admin 키로는 막혀 있는 것입니다. 그 결과를 공유해주세요.');
}

/**
 * 멤버 목록을 읽고 **명부와 얼마나 맞는지** 센다.
 * @param {string} groupKey 구독 그룹 키
 * @returns {void}
 */
function debug_probeMembers_(groupKey) {
  var result = provider_listAnthropicUsers(groupKey, 3);
  if (!result.ok) {
    Logger.log('  ❌ 멤버 조회 실패 — ' + result.reason);
    return;
  }

  Logger.log('  ✅ 멤버 ' + result.users.length + '명 (' + result.pages + '페이지)');

  // 명부와 대조한다. 이 숫자가 맞아야 한도를 이메일로 되돌릴 수 있다.
  var employees = repo_buildActiveEmployeeMap();
  var matched = 0;
  var domains = {};
  for (var i = 0; i < result.users.length; i++) {
    if (employees[result.users[i].email]) matched++;
    var at = result.users[i].email.indexOf('@');
    if (at > -1) {
      var domain = result.users[i].email.substring(at);
      domains[domain] = (domains[domain] || 0) + 1;
    }
  }
  Logger.log(
    '     명부 매칭 ' + matched + '명 / 명부 밖 ' + (result.users.length - matched) + '명',
  );

  var domainKeys = Object.keys(domains);
  var parts = [];
  for (var d = 0; d < domainKeys.length; d++) {
    parts.push(domainKeys[d] + ' ' + domains[domainKeys[d]] + '명');
  }
  Logger.log('     도메인별: ' + parts.join(' / '));
}

/**
 * 한도 조회가 **되는지** 확인한다. 403이면 Admin 키로 막혀 있다는 뜻이다.
 * @param {string} groupKey 구독 그룹 키
 * @returns {void}
 */
function debug_probeSpendLimits_(groupKey) {
  var result = provider_listAnthropicSpendLimits(groupKey, 2);
  if (!result.ok) {
    Logger.log('  ❌ 한도 조회 실패 — ' + result.reason);
    // 이 코드가 뜨면 키 문제가 아니라 **권한 설계** 문제다. 사람이 콘솔에서 풀어야 한다.
    if (result.status === 403) {
      Logger.log('     → Admin 키로 한도 접근이 막혀 있습니다. 콘솔에서 허용이 필요합니다.');
    }
    if (result.status === 400) {
      Logger.log('     → Enterprise 조직이 아닐 수 있습니다 (한도 API는 Enterprise 전용).');
    }
    return;
  }

  Logger.log('  ✅ 한도 조회 ' + result.rows.length + '건 (' + result.pages + '페이지)');

  // 개인 지정 / 상속을 나눠 센다. `user`가 아니면 좌석등급·그룹·조직 기본값이다.
  var bySource = {};
  var unlimited = 0;
  var amounts = {};
  for (var i = 0; i < result.rows.length; i++) {
    var row = result.rows[i];
    bySource[row.source || '(없음)'] = (bySource[row.source || '(없음)'] || 0) + 1;
    if (row.limitUsd === null) unlimited++;
    else amounts['$' + row.limitUsd] = (amounts['$' + row.limitUsd] || 0) + 1;
  }

  var sources = Object.keys(bySource);
  for (var s = 0; s < sources.length; s++) {
    Logger.log('     출처 `' + sources[s] + '`: ' + bySource[sources[s]] + '건');
  }
  Logger.log('     한도 없음(null): ' + unlimited + '건');

  var amountKeys = Object.keys(amounts);
  var amountParts = [];
  for (var a = 0; a < amountKeys.length; a++) {
    amountParts.push(amountKeys[a] + ' × ' + amounts[amountKeys[a]]);
  }
  Logger.log('     한도 분포: ' + (amountParts.length > 0 ? amountParts.join(' / ') : '(없음)'));

  // 명부 한도와 다른 사람 수. 동기화가 실제로 몇 칸을 고칠지 미리 보여준다.
  debug_compareLimitsWithRoster_(result.rows);
}

/**
 * API 한도와 **명부에 적힌 한도**를 대조한다. 동기화가 고칠 칸 수를 미리 보여준다.
 * @param {Object[]} rows `provider_listAnthropicSpendLimits()` 결과 행
 * @returns {void}
 */
function debug_compareLimitsWithRoster_(rows) {
  var employees = repo_buildActiveEmployeeMap();
  var same = 0;
  var different = 0;
  var notInRoster = 0;
  var rosterBlank = 0;

  for (var i = 0; i < rows.length; i++) {
    var employee = employees[rows[i].email];
    if (!employee) {
      notInRoster++;
      continue;
    }

    var rosterLimit = null;
    for (var s = 0; s < employee.seats.length; s++) {
      if (employee.seats[s].subscriptionKey !== 'claude-ent') continue;
      if (employee.seats[s].limit.kind === 'amount') rosterLimit = employee.seats[s].limit.limitUsd;
    }

    if (rosterLimit === null) rosterBlank++;
    else if (rosterLimit === rows[i].limitUsd) same++;
    else different++;
  }

  Logger.log(
    '     명부 대조 — 일치 ' +
      same +
      ' / 다름 ' +
      different +
      ' / 명부 공백 ' +
      rosterBlank +
      ' / 명부 밖 ' +
      notInRoster,
  );
}
