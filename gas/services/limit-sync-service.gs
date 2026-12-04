/**
 * ===================================================================
 * Claude Enterprise 1인 한도 동기화 — API → 명부
 * ===================================================================
 *
 * 왜 필요한가 (2026-12-04 실측, Q-37):
 * `debug_verifyAdminApi()`로 재어 보니 **명부 342명분의 Claude Ent 한도가 비어 있고**,
 * API에는 실제 한도가 들어 있다. 비면 구독 기본값 $50로 폴백하는데, 실제로는 $100·$200·
 * $1,000·무제한인 사람이 약 65명이다. 그래서 **그 사람들의 한도 대비율이 전부 틀렸다** —
 * $200 쓰는 사람이 $50 한도로 4배 초과처럼 보인다.
 *
 * **API가 정답이다.** 한도는 Claude 콘솔에서 실제로 적용되는 값이고 명부는 그 사본이다.
 * 그래서 다를 때 API 쪽으로 맞춘다. 사람이 적은 값을 덮으므로 **바뀐 칸은 전부 감사 로그에**
 * 남긴다.
 *
 * `effective` 한도를 쓰는 이유: 개인 지정(`user`)이든 좌석 등급(`seat_tier`)이든 그룹
 * (`rbac_group`)이든, **그 사람에게 실제로 적용되는 금액**이 한도 대비율의 분모다.
 * 출처별로 가려 쓰면 좌석 등급으로 상속받은 사람의 한도가 비어 버린다.
 */

/** 감사 로그 액션 이름. */
var LIMIT_SYNC_ACTION = '한도동기화';

/** 무제한을 명부에 적을 때 쓰는 문자열 (Q-4). */
var LIMIT_UNLIMITED_TEXT = '무제한';

/**
 * 라이선스 칸에 적을 문자열 (Q-42).
 *
 * `TRUE` 대신 `부여됨`을 쓰는 이유: 체크박스 칸에 문자열을 넣으면 체크박스가
 * 깨져 보이고, 사람이 고친 값과 코드가 넣은 값을 구분할 수도 없다.
 * 파서는 둘 다 `granted`로 읽는다 (`lib_parseLicenseState`).
 */
var LIMIT_LICENSE_TEXT = '부여됨';

/**
 * Claude Enterprise 한도를 API에서 읽어 명부에 반영한다.
 *
 * `dryRun`을 기본으로 두지 않는 이유: 이 작업은 **되돌릴 수 있다**(한도 칸을 다시 고치면
 * 된다). 행을 지우는 명부 정리(Q-35)와 달리 확인 단계를 강제하지 않는다. 대신 바뀐 칸을
 * 전부 감사 로그에 남겨 무엇이 언제 왜 바뀌었는지 추적된다.
 * @param {{dryRun: boolean}} [payload] `dryRun: true`면 쓰지 않고 비교 결과만 돌려준다
 * @param {Object} [session] 행위자 정보 (`{email}`)
 * @param {string} [requestId] 요청 ID
 * @returns {Object} 동기화 결과 요약
 * @throws {Error} 키가 없거나 API 호출이 실패한 경우
 */
function svc_syncClaudeEntLimits(payload, session, requestId) {
  var isDryRun = !!(payload && payload.dryRun);
  var subscriptionKey = 'claude-ent';

  var limits = provider_listAnthropicSpendLimits('claude-ent');
  if (!limits.ok) {
    throw new Error('한도 조회 실패: ' + limits.reason);
  }

  var rowIndex = repo_indexMemberRows(SHEET_NAMES.ACTIVE_MEMBERS);
  var employees = repo_buildActiveEmployeeMap();

  var report = {
    subscriptionKey: subscriptionKey,
    apiRowCount: limits.rows.length,
    unchanged: 0,
    changes: [],
    licenseWritten: 0,
    notInRoster: [],
    deletedMembers: 0,
    dryRun: isDryRun,
    written: 0,
  };

  var valuesByRow = {};
  var auditEntries = [];
  var actor = (session && session.email) || '(트리거)';

  for (var i = 0; i < limits.rows.length; i++) {
    var row = limits.rows[i];

    // 탈퇴한 멤버는 건너뛴다. API가 기록을 남겨 두는 것이지 지금 좌석이 있는 게 아니다.
    if (row.isDeleted) {
      report.deletedMembers++;
      continue;
    }
    if (row.email === '') continue;

    var rows = rowIndex[row.email];
    if (!rows) {
      // 명부에 없는 사람. **행을 만들지 않는다** — 명부는 사람이 관리하는 원본이고,
      // 코드가 행을 늘리면 오타난 이메일이 조용히 새 사람으로 생긴다.
      report.notInRoster.push(row.email);
      continue;
    }

    var nextValue = row.limitUsd === null ? LIMIT_UNLIMITED_TEXT : row.limitUsd;
    var currentValue = svc_rosterLimitOf_(employees[row.email], subscriptionKey);

    if (svc_isSameLimit_(currentValue, nextValue)) {
      report.unchanged++;
      continue;
    }

    report.changes.push({
      email: row.email,
      before: currentValue,
      after: nextValue,
      source: row.source,
    });

    for (var r = 0; r < rows.length; r++) valuesByRow[rows[r]] = nextValue;
    auditEntries.push({
      actor: actor,
      action: LIMIT_SYNC_ACTION,
      subscriptionKey: subscriptionKey,
      targetEmail: row.email,
      before: currentValue === null ? '(공백)' : String(currentValue),
      after: String(nextValue),
      result: AUDIT_RESULT.SUCCESS,
      errorMessage: '출처: ' + row.source,
    });
  }

  if (isDryRun || report.changes.length === 0) return report;

  // **기록이 가능한지 먼저 확인한다.** 명부를 고친 뒤 로그에 실패하면 기록 없는 변경이
  // 남는다 (CLAUDE.md §5.4).
  repo_assertAuditReady();

  var result = repo_writeMemberColumn(subscriptionKey, '한도', valuesByRow);
  report.written = result.written;

  /*
    라이선스 칸도 함께 채운다 (Q-42). API에 한도가 있다는 건 그 사람이
    **실제 멤버**라는 뜻이다 — 한도만 채우고 라이선스를 비워 두면 명부만 보는
    사람에게 "한도는 있는데 권한은 없는" 모순으로 보인다.
    `부여됨`은 파서가 이미 `granted`로 읽는 값이라 집계 동작은 바띀 게 없다.
  */
  var licenseByRow = {};
  var licenseRows = Object.keys(valuesByRow);
  for (var L = 0; L < licenseRows.length; L++) {
    licenseByRow[licenseRows[L]] = LIMIT_LICENSE_TEXT;
  }
  var licenseResult = repo_writeMemberColumn(subscriptionKey, '라이센스부여', licenseByRow);
  report.licenseWritten = licenseResult.written;
  repo_appendAuditBatch(auditEntries, requestId || 'limit-sync');

  return report;
}

/**
 * 명부에 적힌 그 구독의 한도를 꺼낸다.
 * @param {Object} employee 명부 레코드. 없으면 undefined
 * @param {string} subscriptionKey 구독 키
 * @returns {number|string|null} 금액, `무제한`, 또는 null(공백·미배정)
 */
function svc_rosterLimitOf_(employee, subscriptionKey) {
  if (!employee) return null;

  for (var i = 0; i < employee.seats.length; i++) {
    if (employee.seats[i].subscriptionKey !== subscriptionKey) continue;
    var limit = employee.seats[i].limit;
    if (limit.kind === 'amount') return limit.limitUsd;
    if (limit.kind === 'zero') return 0;
    if (limit.kind === 'unlimited') return LIMIT_UNLIMITED_TEXT;
    return null;
  }
  return null;
}

/**
 * 두 한도 값이 같은지 본다.
 *
 * 숫자와 문자열을 섞어 비교하는 이유: 명부에는 `무제한`이 문자열로 들어가고 금액은
 * 숫자로 들어간다. 느슨하게 비교하면 `0`과 `''`가 같아져 **한도 0인 사람의 칸을
 * 매번 다시 쓴다.**
 * @param {number|string|null} a 명부 값
 * @param {number|string} b API 값
 * @returns {boolean} 같으면 true
 */
function svc_isSameLimit_(a, b) {
  if (a === null) return false; // 공백은 어떤 값과도 다르다 — 채워야 한다
  if (typeof a === 'string' || typeof b === 'string') return String(a) === String(b);
  return a === b;
}

/**
 * 매일 도는 한도 동기화 트리거.
 *
 * 실패를 감사 로그에 남기는 이유: 트리거는 아무도 보고 있지 않아 그 기록이 유일한 단서다
 * (CLAUDE.md §9.7). 키 만료·권한 변경은 조용히 실패한다.
 * @returns {void}
 */
function trigger_syncClaudeEntLimits() {
  try {
    var report = svc_syncClaudeEntLimits({}, null, 'trigger-limit-sync');
    if (report.changes.length === 0) return; // 바뀐 게 없으면 로그를 늘리지 않는다

    repo_appendAudit(
      {
        actor: '(트리거)',
        action: LIMIT_SYNC_ACTION,
        subscriptionKey: 'claude-ent',
        after:
          report.changes.length +
          '명 반영 / 명부 밖 ' +
          report.notInRoster.length +
          '명 / 변화없음 ' +
          report.unchanged +
          '명',
        result: AUDIT_RESULT.SUCCESS,
      },
      'trigger-limit-sync',
    );
  } catch (error) {
    repo_appendAudit(
      {
        actor: '(트리거)',
        action: LIMIT_SYNC_ACTION,
        subscriptionKey: 'claude-ent',
        result: AUDIT_RESULT.FAILURE,
        errorMessage: error.message,
      },
      'trigger-limit-sync',
    );
  }
}
