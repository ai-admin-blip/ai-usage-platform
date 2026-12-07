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
  Logger.log('=== Analytics API 탐침 ===');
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

  Logger.log('— 끝 —');
  Logger.log('`actor`가 이메일을 주는지, `product`에 어떤 값이 오는지가 핵심입니다.');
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
