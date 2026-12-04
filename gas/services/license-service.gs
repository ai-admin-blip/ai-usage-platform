/**
 * ===================================================================
 * Claude 라이선스 부여·해제
 * ===================================================================
 *
 * 되돌릴 수 없는 작업이다. 해제하면 그 사람은 **그 즉시 Claude를 못 쓴다.** 다시 넣으려면
 * 초대를 새로 보내야 하고, 그 사이 대화 기록 접근이 끊긴다. 그래서 §5.4대로:
 *  - `confirm` 없이 부르면 **대상만 돌려주고 아무것도 하지 않는다**
 *  - 감사 로그를 **먼저** 남기고 호출한다 (순서가 반대면 기록 없는 해제가 남는다)
 *  - 트리거로 자동 실행하지 않는다 — 아무도 안 보는 새벽에 사람의 접근 권한을 끊지 않는다
 *
 * ⚠️ 초대는 좌석 등급을 고를 수 없다 (`provider_inviteAnthropicUser` 주석).
 * 프리미엄 좌석을 주려면 콘솔에서 해야 한다.
 */

/** 감사 로그 액션 이름. */
var LICENSE_ACTION = { GRANT: '라이선스부여', REVOKE: '라이선스해제' };

/**
 * 퇴사자 명부에 있으면서 **아직 Claude 라이선스가 살아 있는** 사람을 찾는다. 읽기 전용이다.
 *
 * 명부가 아니라 **API를 기준으로** 판정하는 이유: 명부의 라이선스 칸은 사람이 적는 사본이고,
 * 실제로 쓸 수 있는지는 조직 멤버십이 정한다. 사본만 보면 "해지됨이라 적혀 있는데 실제로는
 * 아직 쓸 수 있는" 경우를 놓친다 — 돈도 계속 나간다.
 * @returns {{rows: Object[], memberCount: number, resignedCount: number}} 해제 대상
 * @throws {Error} 멤버 조회에 실패한 경우
 */
function svc_findResignedWithLicense() {
  var members = provider_listAnthropicUsers('claude-ent');
  if (!members.ok) throw new Error('멤버 조회 실패: ' + members.reason);

  var byEmail = {};
  for (var i = 0; i < members.users.length; i++) {
    byEmail[members.users[i].email] = members.users[i];
  }

  var resigned = repo_listLeftEmployees();
  var rows = [];
  var seen = {};

  for (var r = 0; r < resigned.length; r++) {
    var email = resigned[r].email;
    if (seen[email]) continue;
    seen[email] = true;

    var member = byEmail[email];
    if (!member) continue; // 이미 해제됨

    rows.push({
      email: email,
      name: resigned[r].name,
      userId: member.userId,
      role: member.role,
    });
  }

  return { rows: rows, memberCount: members.users.length, resignedCount: resigned.length };
}

/**
 * 퇴사자의 Claude 라이선스를 해제한다. **되돌릴 수 없다.**
 *
 * `confirm`이 true가 아니면 **대상만 돌려주고 아무것도 하지 않는다.**
 *
 * 한 명이 실패해도 멈추지 않는 이유: 관리자 역할이거나 SCIM 관리 조직이면 그 사람만 400이
 * 난다. 거기서 멈추면 뒤의 멀쩡한 대상이 전부 남는다. 실패도 **사유와 함께 감사 로그에**
 * 남겨 사람이 콘솔에서 처리하게 한다.
 * @param {{confirm: boolean}} payload `confirm: true`여야 실행한다
 * @param {Object} [session] 행위자 정보 (`{email}`)
 * @param {string} [requestId] 요청 ID
 * @returns {Object} 처리 결과
 * @throws {Error} 멤버 조회나 감사 로그 준비에 실패한 경우
 */
function svc_revokeResignedLicenses(payload, session, requestId) {
  var found = svc_findResignedWithLicense();

  if (!(payload && payload.confirm === true)) {
    return { revoked: 0, failed: [], people: found.rows, skipped: true };
  }
  if (found.rows.length === 0) {
    return { revoked: 0, failed: [], people: [], skipped: false };
  }

  // 기록이 불가능하면 아예 시작하지 않는다 (CLAUDE.md §5.4).
  repo_assertAuditReady();

  var actor = (session && session.email) || '(편집기)';
  var revoked = 0;
  var failed = [];

  for (var i = 0; i < found.rows.length; i++) {
    var row = found.rows[i];
    var result = provider_removeAnthropicUser('claude-ent', row.userId);

    repo_appendAudit(
      {
        actor: actor,
        action: LICENSE_ACTION.REVOKE,
        subscriptionKey: 'claude-ent',
        targetEmail: row.email,
        before: '멤버 (' + row.role + ')',
        after: result.ok ? '해제됨' : '해제 실패',
        result: result.ok ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
        errorMessage: result.ok ? '' : result.reason,
      },
      requestId || 'license-revoke',
    );

    if (result.ok) revoked++;
    else failed.push({ email: row.email, reason: result.reason, status: result.status });
  }

  return { revoked: revoked, failed: failed, people: found.rows, skipped: false };
}

/**
 * 한 사람의 Claude 라이선스를 해제한다. **되돌릴 수 없다.**
 *
 * 이메일로 받아 `user_id`를 **API에서 찾는다.** 호출부가 ID를 넘기게 하지 않는 이유:
 * 화면·시트 어디에도 `user_id`가 없고, 사람이 손으로 옮기면 **엉뚱한 사람을 지울 수 있다.**
 * @param {{email: string, confirm: boolean}} payload 대상과 확인 플래그
 * @param {Object} [session] 행위자 정보
 * @param {string} [requestId] 요청 ID
 * @returns {Object} 처리 결과
 * @throws {Error} 이메일이 없거나 멤버를 찾지 못한 경우
 */
function svc_revokeClaudeLicense(payload, session, requestId) {
  var email = lib_normalizeEmail(payload && payload.email);
  if (email === '') throw new Error('대상 이메일이 필요합니다.');

  var members = provider_listAnthropicUsers('claude-ent');
  if (!members.ok) throw new Error('멤버 조회 실패: ' + members.reason);

  var target = null;
  for (var i = 0; i < members.users.length; i++) {
    if (members.users[i].email === email) target = members.users[i];
  }
  if (!target) throw new Error('조직 멤버가 아닙니다: ' + email);

  if (!(payload && payload.confirm === true)) {
    return { skipped: true, email: email, role: target.role };
  }

  repo_assertAuditReady();
  var result = provider_removeAnthropicUser('claude-ent', target.userId);

  repo_appendAudit(
    {
      actor: (session && session.email) || '(편집기)',
      action: LICENSE_ACTION.REVOKE,
      subscriptionKey: 'claude-ent',
      targetEmail: email,
      before: '멤버 (' + target.role + ')',
      after: result.ok ? '해제됨' : '해제 실패',
      result: result.ok ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
      errorMessage: result.ok ? '' : result.reason,
    },
    requestId || 'license-revoke',
  );

  if (!result.ok) throw new Error('해제 실패: ' + result.reason);
  return { skipped: false, email: email, role: target.role };
}

/**
 * Claude 라이선스를 부여한다(초대를 보낸다).
 *
 * ⚠️ **대기 중인 초대도 좌석을 먹고, 좌석 등급을 고를 수 없다.** 빈 좌석이 없으면 좌석을
 * 사지 않고 400이 난다 — 그건 **정상 동작**이므로 오류를 그대로 전달한다.
 * @param {{email: string, confirm: boolean}} payload 대상과 확인 플래그
 * @param {Object} [session] 행위자 정보
 * @param {string} [requestId] 요청 ID
 * @returns {Object} 처리 결과
 * @throws {Error} 이메일이 없거나 초대에 실패한 경우
 */
function svc_grantClaudeLicense(payload, session, requestId) {
  var email = lib_normalizeEmail(payload && payload.email);
  if (email === '') throw new Error('대상 이메일이 필요합니다.');

  if (!(payload && payload.confirm === true)) {
    return { skipped: true, email: email };
  }

  repo_assertAuditReady();
  var result = provider_inviteAnthropicUser('claude-ent', email);

  repo_appendAudit(
    {
      actor: (session && session.email) || '(편집기)',
      action: LICENSE_ACTION.GRANT,
      subscriptionKey: 'claude-ent',
      targetEmail: email,
      before: '(없음)',
      after: result.ok ? '초대됨 ' + result.inviteId : '초대 실패',
      result: result.ok ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
      errorMessage: result.ok ? '' : result.reason,
    },
    requestId || 'license-grant',
  );

  if (!result.ok) throw new Error('초대 실패: ' + result.reason);
  return { skipped: false, email: email, inviteId: result.inviteId };
}

/**
 * 명부와 API를 **양방향으로** 대조해 부여·해지 대상을 뽑는다. 읽기 전용이다.
 *
 * 화면이 이 한 번의 조회로 두 목록을 그리는 이유: 따로 부르면 두 호출 사이에 멤버가
 * 바뀌어 **같은 사람이 양쪽에 동시에** 뜰 수 있다. 한 스냅샷에서 갈라야 모순이 없다.
 *
 * 대기 중인 초대를 부여 대상에서 빼는 이유: 초대는 이미 보냈고 **좌석도 먹고 있다**(Q-38).
 * 다시 초대하면 `invite_already_exists`로 실패하고, 화면에는 "안 됐다"로만 보인다.
 * @returns {{toRevoke: Object[], toGrant: Object[], pendingInvites: Object[], memberCount: number}} 대상 목록
 * @throws {Error} 멤버·초대 조회에 실패한 경우
 */
function svc_listLicenseCandidates() {
  var members = provider_listAnthropicUsers('claude-ent');
  if (!members.ok) throw new Error('멤버 조회 실패: ' + members.reason);

  var invites = provider_listAnthropicInvites('claude-ent');
  if (!invites.ok) throw new Error('초대 조회 실패: ' + invites.reason);

  var memberByEmail = {};
  for (var m = 0; m < members.users.length; m++) {
    memberByEmail[members.users[m].email] = members.users[m];
  }

  var pending = [];
  var pendingByEmail = {};
  for (var v = 0; v < invites.invites.length; v++) {
    if (invites.invites[v].status !== 'pending') continue;
    pending.push(invites.invites[v]);
    pendingByEmail[invites.invites[v].email] = true;
  }

  // ① 해지 대상 — 퇴사자인데 아직 멤버다.
  var toRevoke = [];
  var resigned = repo_listLeftEmployees();
  var seenResigned = {};
  for (var r = 0; r < resigned.length; r++) {
    var email = resigned[r].email;
    if (seenResigned[email]) continue;
    seenResigned[email] = true;

    var member = memberByEmail[email];
    if (!member) continue;

    toRevoke.push({
      email: email,
      name: resigned[r].name,
      division: lib_cleanText(resigned[r].org.division, '미지정'),
      department: lib_cleanText(resigned[r].org.department, '미지정'),
      leftAt: resigned[r].leftDate || '',
      role: member.role,
    });
  }

  // ② 부여 대상 — 재직자 명부에 Claude Ent 좌석이 적혀 있는데 멤버도 초대도 아니다.
  var toGrant = [];
  var active = repo_listActiveEmployees();
  for (var a = 0; a < active.length; a++) {
    var person = active[a];
    if (memberByEmail[person.email] || pendingByEmail[person.email]) continue;

    var hasSeat = false;
    for (var s = 0; s < person.seats.length; s++) {
      if (person.seats[s].subscriptionKey === 'claude-ent') hasSeat = true;
    }
    if (!hasSeat) continue;

    toGrant.push({
      email: person.email,
      name: person.name,
      division: lib_cleanText(person.org.division, '미지정'),
      department: lib_cleanText(person.org.department, '미지정'),
    });
  }

  return {
    toRevoke: toRevoke,
    toGrant: toGrant,
    pendingInvites: pending,
    memberCount: members.users.length,
  };
}

/**
 * 여러 명의 라이선스를 한 번에 처리한다. **해지는 되돌릴 수 없다.**
 *
 * 화면의 체크박스가 이 함수를 부른다. `confirm` 없이는 아무것도 하지 않는다 (§5.4) —
 * 체크 한 번에 멤버가 삭제되던 기존 GAS의 사고를 되풀이하지 않는다.
 *
 * 한 명이 실패해도 멈추지 않고 사유를 모아 돌려준다. 멈추면 뒤의 대상이 전부 남는다.
 * @param {{emails: string[], action: string, confirm: boolean}} payload 대상·동작·확인
 * @param {Object} [session] 행위자 정보
 * @param {string} [requestId] 요청 ID
 * @returns {{done: number, failed: Object[], skipped: boolean}} 처리 결과
 * @throws {Error} 동작이 잘못됐거나 대상이 비어 있는 경우
 */
function svc_applyLicenseChanges(payload, session, requestId) {
  var action = lib_cleanText(payload && payload.action);
  if (action !== 'grant' && action !== 'revoke') {
    throw new Error('action은 `grant` 또는 `revoke`여야 합니다.');
  }

  var emails = (payload && payload.emails) || [];
  if (!(emails instanceof Array) || emails.length === 0) {
    throw new Error('대상이 비어 있습니다.');
  }
  if (!(payload && payload.confirm === true)) {
    return { done: 0, failed: [], skipped: true };
  }

  var done = 0;
  var failed = [];
  for (var i = 0; i < emails.length; i++) {
    var one = { email: emails[i], confirm: true };
    try {
      if (action === 'grant') svc_grantClaudeLicense(one, session, requestId);
      else svc_revokeClaudeLicense(one, session, requestId);
      done++;
    } catch (error) {
      failed.push({ email: lib_normalizeEmail(emails[i]), reason: error.message });
    }
  }

  return { done: done, failed: failed, skipped: false };
}
