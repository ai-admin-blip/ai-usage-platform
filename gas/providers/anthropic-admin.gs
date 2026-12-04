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
 * @returns {{ok: boolean, status: number, json: (Object|null), rawSample: string, reason: string}} 호출 결과
 * @throws {Error} 스크립트 속성에 키가 없는 경우
 */
function provider_callAnthropicAdmin_(groupKey, method, path, body) {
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
