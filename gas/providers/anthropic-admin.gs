/**
 * ===================================================================
 * Anthropic Admin API 어댑터 — 멤버·1인 한도
 * ===================================================================
 *
 * 2026-12-04 공식 문서로 확인한 것만 구현한다 (CLAUDE.md §7 — 추측 구현 금지).
 *  - 멤버: https://platform.claude.com/docs/en/manage-claude/user-management
 *  - 한도: https://platform.claude.com/docs/en/manage-claude/spend-limits-api
 *
 * **키는 스크립트 속성에서만 읽는다** (CLAUDE.md §5.1). `API연동` 탭의 `API키` 칸은
 * 코드가 읽지 않는다 — 시트는 총무팀이 돌려 보고, 공유 설정이 한 번만 잘못 바뀌어도
 * Admin 키로 전사 구독을 조작할 수 있다. 셀을 지워도 시트 **버전 기록에 남는다.**
 *
 * ⚠️ 문서에 `spend_limits_admin_api_writes_not_enabled`(403) 오류가 있다 —
 * *"cannot retrieve, set or delete spend limits with an Admin API credential"*.
 * **Admin 키로 한도 읽기·쓰기가 막혀 있을 수 있다.** 그래서 쓰기 경로를 미리 짜지 않고
 * `debug_verifyAdminApi()`로 **실제 응답을 찍어 확인한 뒤** 다음 단계로 간다.
 */

/** 스크립트 속성 이름. 구독 레지스트리 키를 그대로 쓴다. */
var ANTHROPIC_ADMIN_KEY_PROPERTIES = {
  'claude-ent': 'CLAUDE_ENT_ADMIN_KEY',
  'claude-team': 'CLAUDE_TEAM_ADMIN_KEY',
  'claude-team-teammint': 'CLAUDE_TEAM_TEAMMINT_ADMIN_KEY',
};

/** API 기준 호스트. */
var ANTHROPIC_API_BASE = 'https://api.anthropic.com';

/**
 * `anthropic-version` 헤더 값.
 *
 * 버전을 고정하는 이유: 생략하면 제공사가 기본값을 고르고, 그 기본값이 바뀌는 날
 * 응답 구조가 조용히 달라진다. 문서 예시가 쓰는 값으로 박아둔다.
 */
var ANTHROPIC_VERSION = '2026-10-21';

/**
 * 구독의 Admin 키를 읽는다. 없으면 **호출하지 않고 멈춘다.**
 *
 * 키 없이 호출하면 401이 오는데, 그게 "키가 없다"인지 "키가 틀렸다"인지 구분되지 않는다.
 * @param {string} groupKey 구독 그룹 키 (`claude-ent` 등)
 * @returns {string} Admin API 키
 * @throws {Error} 속성이 없거나 비어 있는 경우
 */
function provider_requireAnthropicKey_(groupKey) {
  var property = ANTHROPIC_ADMIN_KEY_PROPERTIES[groupKey];
  if (!property) {
    throw new Error('Anthropic Admin 키를 쓰지 않는 구독입니다: ' + groupKey);
  }

  var key = PropertiesService.getScriptProperties().getProperty(property);
  if (!key) {
    throw new Error(
      '스크립트 속성 `' +
        property +
        '`가 없습니다. Admin API 키를 **속성에** 등록하세요 ' +
        '(시트 셀이 아닙니다 — CLAUDE.md §5.1).',
    );
  }
  return key;
}

/**
 * Admin API를 한 번 호출한다. **던지지 않고 결과를 담아 돌려준다.**
 *
 * 예외 대신 결과 객체를 쓰는 이유: 이 API는 "권한이 없어 막힘"(403)과 "그런 건 없음"(404),
 * "키가 틀림"(401)을 구분해야 하는데, 예외로 던지면 호출부가 전부 같은 실패로 받는다.
 * 진단이 **상태 코드와 본문 일부를 그대로** 보여줄 수 있어야 사람이 원인을 안다.
 * @param {string} groupKey 구독 그룹 키
 * @param {string} method HTTP 메서드
 * @param {string} path `/v1/...`로 시작하는 경로 (쿼리 포함)
 * @param {Object} [body] 요청 본문. 있으면 JSON으로 보낸다
 * @param {Object} [extraHeaders] 엔드포인트별 추가 헤더 (예: `anthropic-beta`)
 * @returns {{ok: boolean, status: number, json: (Object|null), rawSample: string, reason: string}} 호출 결과
 * @throws {Error} 스크립트 속성에 키가 없는 경우
 */
function provider_callAnthropicAdmin_(groupKey, method, path, body, extraHeaders) {
  var options = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      // 문서의 멤버 가이드는 `x-api-key`를, 한도 레퍼런스는 `Authorization: Bearer`를 쓴다.
      // 둘 다 보내면 어느 쪽을 받는 엔드포인트든 통과한다 — 한쪽만 보내고 401이 나면
      // "키가 틀렸나"와 "헤더가 틀렸나"를 구분하느라 한 바퀴 돌게 된다.
      'x-api-key': provider_requireAnthropicKey_(groupKey),
      'anthropic-version': ANTHROPIC_VERSION,
    },
  };

  // 베타 헤더처럼 **엔드포인트마다 다른** 헤더를 받는다.
  // 기본 헤더에 섞어 박아두면 필요 없는 호출에도 베타가 걸려 응답 모양이 바뀔 수 있다.
  if (extraHeaders) {
    var names = Object.keys(extraHeaders);
    for (var h = 0; h < names.length; h++) options.headers[names[h]] = extraHeaders[names[h]];
  }
  if (body !== undefined && body !== null) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
  }

  var response;
  try {
    response = UrlFetchApp.fetch(ANTHROPIC_API_BASE + path, options);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      json: null,
      rawSample: '',
      reason: '네트워크 오류: ' + error.message,
    };
  }

  var status = response.getResponseCode();
  var text = response.getContentText();
  // 본문을 잘라 남기는 이유: 전체를 로그에 찍으면 멤버 목록에 **개인 이메일이 쏟아진다**
  // (CLAUDE.md §5.7). 구조를 확인할 만큼만 남긴다.
  var sample = text.length > 400 ? text.substring(0, 400) + '…' : text;

  var json = null;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      status: status,
      json: null,
      rawSample: sample,
      reason: 'JSON이 아닌 응답 (' + status + ')',
    };
  }

  if (status < 200 || status >= 300) {
    var code = json && json.error && json.error.type ? json.error.type : '(코드 없음)';
    return {
      ok: false,
      status: status,
      json: json,
      rawSample: sample,
      reason: 'HTTP ' + status + ' · ' + code,
    };
  }

  return { ok: true, status: status, json: json, rawSample: sample, reason: '' };
}

/**
 * 조직 멤버를 전부 읽는다. **이메일 → `user_id` 역색인을 만드는 유일한 통로다.**
 *
 * 한도 API가 사람을 `user_id`로만 가리키기 때문에(이메일을 받지 않는다), 명부의 사내이메일과
 * 맞추려면 이 목록이 먼저 있어야 한다.
 *
 * 페이지네이션이 **ID 기준**(`after_id`)인 점에 주의한다 — 한도 API는 커서(`page`)를 쓴다.
 * 두 API의 방식이 달라 같은 코드로 묶을 수 없다.
 * @param {string} groupKey 구독 그룹 키
 * @param {number} [maxPages] 최대 페이지 수 (기본 20 — 1,000명씩이라 2만 명까지)
 * @returns {{ok: boolean, users: Object[], pages: number, reason: string, status: number}} 멤버 목록
 */
function provider_listAnthropicUsers(groupKey, maxPages) {
  var pageLimit = maxPages === undefined ? 20 : maxPages;
  var users = [];
  var afterId = '';
  var pages = 0;

  while (pages < pageLimit) {
    var path = '/v1/organizations/users?limit=1000';
    if (afterId !== '') path += '&after_id=' + encodeURIComponent(afterId);

    var result = provider_callAnthropicAdmin_(groupKey, 'get', path);
    pages++;
    if (!result.ok) {
      return {
        ok: false,
        users: users,
        pages: pages,
        reason: result.reason,
        status: result.status,
      };
    }

    var data = result.json && result.json.data;
    if (!(data instanceof Array)) {
      return {
        ok: false,
        users: users,
        pages: pages,
        reason: '`data` 배열이 없습니다. 응답 구조가 바뀌었을 수 있습니다.',
        status: result.status,
      };
    }

    for (var i = 0; i < data.length; i++) {
      users.push({
        userId: lib_cleanText(data[i].id),
        email: lib_normalizeEmail(data[i].email),
        name: lib_cleanText(data[i].name, ''),
        role: lib_cleanText(data[i].role, ''),
      });
    }

    if (!result.json.has_more) break;
    afterId = lib_cleanText(result.json.last_id);
    // `has_more`가 true인데 커서가 비면 같은 페이지를 무한히 다시 읽는다. 6분 제한에 걸린다.
    if (afterId === '') break;
  }

  return { ok: true, users: users, pages: pages, reason: '', status: 200 };
}

/**
 * 멤버별 **적용 한도와 기간 내 사용액**을 읽는다.
 *
 * 금액이 **문자열이고 단위가 최소 단위(USD는 센트)**다 — 문서: *"non-negative integer
 * decimal string in the minor unit"*. `"50000"`이 $500.00이다. 숫자로 바로 쓰면
 * **100배 틀린다.** `amount`가 `null`이면 "한도 없음"이고 0이 아니다.
 * @param {string} groupKey 구독 그룹 키
 * @param {number} [maxPages] 최대 페이지 수
 * @returns {{ok: boolean, rows: Object[], pages: number, reason: string, status: number}} 한도 목록
 */
function provider_listAnthropicSpendLimits(groupKey, maxPages) {
  var pageLimit = maxPages === undefined ? 20 : maxPages;
  var rows = [];
  var page = '';
  var pages = 0;

  while (pages < pageLimit) {
    var path = '/v1/organizations/spend_limits/effective?limit=1000';
    if (page !== '') path += '&page=' + encodeURIComponent(page);

    var result = provider_callAnthropicAdmin_(groupKey, 'get', path);
    pages++;
    if (!result.ok) {
      return { ok: false, rows: rows, pages: pages, reason: result.reason, status: result.status };
    }

    var data = result.json && result.json.data;
    if (!(data instanceof Array)) {
      return {
        ok: false,
        rows: rows,
        pages: pages,
        reason: '`data` 배열이 없습니다. 응답 구조가 바뀌었을 수 있습니다.',
        status: result.status,
      };
    }

    for (var i = 0; i < data.length; i++) {
      var row = data[i];
      var actor = row.actor || {};
      rows.push({
        userId: lib_cleanText(row.scope && row.scope.user_id),
        email: lib_normalizeEmail(actor.email_address),
        isDeleted: actor.deleted === true,
        // 센트 → 달러. `null`은 "한도 없음"이라 0으로 접지 않는다.
        limitUsd: provider_minorUnitToUsd_(row.amount),
        spendUsd: provider_minorUnitToUsd_(row.period_to_date_spend),
        currency: lib_cleanText(row.currency, ''),
        period: lib_cleanText(row.period, ''),
        // 어디서 상속된 한도인지 (`user`면 개인 지정, 아니면 좌석등급·그룹·조직 기본값)
        source: lib_cleanText(row.source && row.source.type, ''),
        spendLimitId: lib_cleanText(row.spend_limit_id, ''),
      });
    }

    page = lib_cleanText(result.json.next_page);
    if (page === '') break;
  }

  return { ok: true, rows: rows, pages: pages, reason: '', status: 200 };
}

/**
 * 최소 단위(센트) 금액 문자열을 달러로 바꾼다.
 *
 * `null`을 0으로 접지 않는 이유: 한도에서 `null`은 **무제한**이고 0은 **한 푼도 못 씀**이다.
 * 섞으면 화면에서 두 사람이 똑같이 보인다 (CLAUDE.md §9.8).
 * @param {*} raw 최소 단위 금액 문자열
 * @returns {number|null} USD 금액. 값이 없으면 null
 * @example
 * provider_minorUnitToUsd_('50000'); // 500
 */
function provider_minorUnitToUsd_(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  var parsed = Number(raw);
  if (isNaN(parsed)) return null;
  return parsed / 100;
}

/**
 * 대기 중인 초대를 전부 읽는다.
 *
 * 좌석 계산에 필요한 이유: 문서에 *"a pending invite consumes a seat"*라고 돼 있다.
 * **수락 전에도 좌석을 먹으므로** 멤버 수만 세면 실제 할당 좌석보다 적게 나온다.
 * @param {string} groupKey 구독 그룹 키
 * @param {number} [maxPages] 최대 페이지 수
 * @returns {{ok: boolean, invites: Object[], reason: string, status: number}} 초대 목록
 */
function provider_listAnthropicInvites(groupKey, maxPages) {
  var pageLimit = maxPages === undefined ? 10 : maxPages;
  var invites = [];
  var afterId = '';
  var pages = 0;

  while (pages < pageLimit) {
    // `statuses`를 걸지 않고 전부 받아 코드에서 거른다 — 배열 쿼리의 인코딩 방식이
    // 문서에 명시돼 있지 않아 추측하지 않는다 (CLAUDE.md §7).
    var path = '/v1/organizations/invites?limit=1000';
    if (afterId !== '') path += '&after_id=' + encodeURIComponent(afterId);

    var result = provider_callAnthropicAdmin_(groupKey, 'get', path);
    pages++;
    if (!result.ok) {
      return { ok: false, invites: invites, reason: result.reason, status: result.status };
    }

    var data = result.json && result.json.data;
    if (!(data instanceof Array)) {
      return {
        ok: false,
        invites: invites,
        reason: '`data` 배열이 없습니다.',
        status: result.status,
      };
    }

    for (var i = 0; i < data.length; i++) {
      invites.push({
        inviteId: lib_cleanText(data[i].id),
        email: lib_normalizeEmail(data[i].email),
        role: lib_cleanText(data[i].role, ''),
        status: lib_cleanText(data[i].status, ''),
        invitedAt: lib_cleanText(data[i].invited_at, ''),
      });
    }

    if (!result.json.has_more) break;
    afterId = lib_cleanText(result.json.last_id);
    if (afterId === '') break;
  }

  return { ok: true, invites: invites, reason: '', status: 200 };
}

/**
 * 멤버를 조직에서 제거한다. **좌석이 풀로 돌아간다.**
 *
 * 되돌릴 수 없다 — 다시 넣으려면 초대를 새로 보내야 한다. 호출 전에 감사 로그를 남긴다
 * (CLAUDE.md §5.4).
 *
 * 관리자 역할(`owner`·`primary_owner`·`membership_admin`)은 이 경로로 제거할 수 없고,
 * SCIM이 멤버를 관리하는 조직도 400을 돌려준다. 그 경우 사람이 콘솔에서 처리해야 하므로
 * **오류를 삼키지 않고 그대로 돌려준다.**
 * @param {string} groupKey 구독 그룹 키
 * @param {string} userId `user_...` 형식의 멤버 ID
 * @returns {{ok: boolean, status: number, reason: string}} 처리 결과
 */
function provider_removeAnthropicUser(groupKey, userId) {
  var result = provider_callAnthropicAdmin_(
    groupKey,
    'delete',
    '/v1/organizations/users/' + encodeURIComponent(userId),
  );
  return { ok: result.ok, status: result.status, reason: result.reason };
}

/**
 * 조직에 초대를 보낸다. **대기 상태에서도 좌석을 먹는다.**
 *
 * ⚠️ 좌석 등급을 고를 수 없다. 문서: *"the invite automatically consumes a seat from the
 * lowest tier with availability; there is no seat-tier parameter."* 프리미엄 좌석을
 * 지정해 주고 싶어도 API로는 안 되고, 빈 좌석이 없으면 **좌석을 사지 않고 400**이 난다.
 *
 * 역할을 `user`로 고정한 이유: Claude Enterprise가 받는 값은 `user`와 `managed` 둘뿐이고,
 * `managed`는 `write:rbac_groups` 권한과 그룹 지정이 함께 필요하다. 그룹 배정은 사람이
 * 콘솔에서 정하는 편이 안전하다.
 * @param {string} groupKey 구독 그룹 키
 * @param {string} email 초대할 이메일
 * @returns {{ok: boolean, status: number, reason: string, inviteId: string}} 처리 결과
 */
function provider_inviteAnthropicUser(groupKey, email) {
  var result = provider_callAnthropicAdmin_(groupKey, 'post', '/v1/organizations/invites', {
    email: email,
    role: 'user',
  });
  return {
    ok: result.ok,
    status: result.status,
    reason: result.reason,
    inviteId: result.ok && result.json ? lib_cleanText(result.json.id) : '',
  };
}

/**
 * ===================================================================
 * Analytics API — 사용량 로우데이터 (2026-12-07 확인, V-6 조사 중 발견)
 * ===================================================================
 *
 * `GET /v1/organizations/analytics/usage`
 * `group_by=[actor, model, product]` + `1d` 버킷이면 사용량 탭을 그대로 만들 수 있다.
 *
 * ⚠️ 제약 (문서 기준):
 *  - 베타 헤더가 **필수**다 (`anthropic-beta`)
 *  - 한 요청 **최대 31일**, `starting_at`은 2026-01-01 이후이고 최근 365일 이내
 *  - 약 4시간마다 갱신되고 **월말 후 7일간 수치가 바뀐다** → 수집은 그 달을 덮어써야 한다
 *  - `group_by`는 최대 5개
 */

/** Analytics API 베타 헤더 값. 빠뜨리면 400이 난다. */
var ANTHROPIC_ANALYTICS_BETA = 'analytics-usage-cost-2026-08-24';

/**
 * 사용량 분석을 조회한다. **던지지 않고 결과를 담아 돌려준다.**
 *
 * 배열 파라미터 표기를 **두 가지로 시도**하는 이유: 같은 계열 API가 `user_ids[]=` 꼴을
 * 쓴다고 문서에 적혀 있지만 이 엔드포인트는 명시가 없다. 한 번에 단정하면 400을 받고
 * "권한 문제인가 표기 문제인가"로 헤매게 된다 — 코드가 둘 다 해 보고 **무엇이 통했는지
 * 알려준다.**
 * @param {string} groupKey 구독 그룹 키
 * @param {{startIso: string, endIso: string, groupBy: string[], bucket: string, endpoint?: string}} query 조회 조건 (`endpoint`는 `usage`·`cost`, 기본 `usage`)
 * @returns {{ok: boolean, rows: Object[], reason: string, status: number, usedBracket: boolean, refreshedAt: string}} 조회 결과
 */
function provider_fetchAnthropicAnalytics(groupKey, query) {
  var attempts = [true, false];
  var last = null;

  for (var a = 0; a < attempts.length; a++) {
    var result = provider_callAnalyticsOnce_(groupKey, query, attempts[a]);
    if (result.ok) {
      result.usedBracket = attempts[a];
      return result;
    }
    last = result;
    // 400이 아니면 표기 문제가 아니다 (401·403은 다시 시도해도 같다).
    if (result.status !== 400) break;
  }

  last.usedBracket = false;
  return last;
}

/**
 * Analytics API를 한 번 호출한다. 페이지를 끝까지 따라간다.
 * @param {string} groupKey 구독 그룹 키
 * @param {Object} query 조회 조건
 * @param {boolean} useBracket 배열 파라미터에 `[]`를 붙일지
 * @returns {{ok: boolean, rows: Object[], reason: string, status: number, refreshedAt: string}} 조회 결과
 */
function provider_callAnalyticsOnce_(groupKey, query, useBracket) {
  var suffix = useBracket ? '[]' : '';
  // `usage`와 `cost`는 **같은 베타**라 페이지네이션 모양이 같을 것으로 보고
  // 한 함수로 묶었다. 다르면 탐침이 `data` 배열이 없다고 바로 알려준다 —
  // 미리 둘로 나누면 한쪽만 고치고 다른 쪽을 빼먹는다.
  var endpoint = query.endpoint === 'cost' ? 'cost' : 'usage';
  var base =
    '/v1/organizations/analytics/' +
    endpoint +
    '?starting_at=' +
    encodeURIComponent(query.startIso) +
    '&ending_at=' +
    encodeURIComponent(query.endIso) +
    '&time_bucket_width=' +
    encodeURIComponent(query.bucket) +
    '&limit=1000';

  for (var g = 0; g < query.groupBy.length; g++) {
    base += '&group_by' + suffix + '=' + encodeURIComponent(query.groupBy[g]);
  }

  var rows = [];
  var page = '';
  var refreshedAt = '';
  var pages = 0;

  while (pages < 20) {
    var path = base + (page === '' ? '' : '&page=' + encodeURIComponent(page));
    // 페이지를 쉬지 않고 연달아 당기면 **우리가 우리 한도를 때린다.**
    // 첫 페이지는 그냥 가고, 둘째부터만 잠시 쉬다.
    if (pages > 0) Utilities.sleep(700);
    var result = provider_retryOn429_(groupKey, path);
    pages++;
    if (!result.ok) {
      return {
        ok: false,
        rows: rows,
        reason: result.reason,
        status: result.status,
        refreshedAt: '',
      };
    }

    var data = result.json && result.json.data;
    if (!(data instanceof Array)) {
      return {
        ok: false,
        rows: rows,
        reason: '`data` 배열이 없습니다. 응답: ' + result.rawSample,
        status: result.status,
        refreshedAt: '',
      };
    }

    for (var i = 0; i < data.length; i++) rows.push(data[i]);
    refreshedAt = lib_cleanText(result.json.data_refreshed_at, '');

    if (!result.json.has_more) break;
    page = lib_cleanText(result.json.next_page);
    if (page === '') break;
  }

  return { ok: true, rows: rows, reason: '', status: 200, refreshedAt: refreshedAt };
}

/**
 * 429를 만났을 때 기다리는 시간(밀리초). 뒤로 갈수록 길어진다.
 *
 * 2·5·12초로 시작했다가 **늘렸다** (2026-12-07). 미리보기를 돌린 1분 뒤에
 * 실행을 불렀더니 19초를 전부 써도 429가 안 풀렸다 — 한도 창이 분 단위라
 * 초 단위로 기다려서는 못 넘는다. 합 130초라 6분 제한 안에 든다.
 */
var ANALYTICS_RETRY_WAITS_MS = [10000, 20000, 40000, 60000];

/**
 * Analytics를 호출하되 **429면 기다렸다 다시 건다.**
 *
 * 이 API는 한 달치가 여러 페이지로 오고(2026-11 기준 5,218행 · 6페이지), 묶음 축을
 * 바꿔 가며 몇 번 더 부르면 **스스로 한도를 때린다.** 그때 429를 그냥 실패로 돌리면
 * "권한이 없다"·"엔드포인트가 없다"와 구분되지 않아 **없는 결론을 내리게 된다.**
 *
 * 기다리는 시간을 늘려 가는 이유: 같은 간격으로 다시 걸면 한도가 풀리기 전에
 * 재시도를 다 써 버린다. 총 19초라 6분 제한 안에서 안전하다.
 * @param {string} groupKey 구독 그룹 키
 * @param {string} path 호출 경로
 * @returns {Object} `provider_callAnthropicAdmin_` 결과
 */
function provider_retryOn429_(groupKey, path) {
  var result = null;

  for (var attempt = 0; attempt <= ANALYTICS_RETRY_WAITS_MS.length; attempt++) {
    result = provider_callAnthropicAdmin_(groupKey, 'get', path, null, {
      'anthropic-beta': ANTHROPIC_ANALYTICS_BETA,
    });
    if (result.status !== 429) return result;
    if (attempt < ANALYTICS_RETRY_WAITS_MS.length) {
      Utilities.sleep(ANALYTICS_RETRY_WAITS_MS[attempt]);
    }
  }

  // 다 기다려도 429면 **그렇게 말한다.** 다른 이유로 바꿔 적지 않는다.
  result.reason = result.reason + ' (재시도 ' + ANALYTICS_RETRY_WAITS_MS.length + '회 후에도 한도)';
  return result;
}
