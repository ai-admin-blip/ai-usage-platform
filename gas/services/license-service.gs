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
 * 부여 대상으로 볼 **그룹사 이메일 도메인** (Q-86).
 *
 * 자회사 도메인도 담는다. Claude Enterprise 조직은 본사 전용이 아니라 **그룹사가
 * 함께 쓴다** — `socialmc`·`dadecomm` 이메일이 이미 사용량에 찍히고 있다(§9.5 실측).
 * 본사만 담으면 그 사람들에게는 좌석을 줄 방법이 화면에 없다.
 *
 * 명부 `소속법인`이 아니라 **도메인**으로 거르는 이유: 법인 칸은 사람이 적어 비거나
 * 표기가 흔들리지만, 이메일은 계정 식별자라 틀리면 로그인부터 안 된다.
 *
 * 그래도 **아무 도메인이나 받지는 않는다.** 명부에 외부 협력사 이메일이 섞여도
 * 그쪽에 사내 좌석을 내주지 않는다 — 늘리려면 이 목록에 한 줄 더한다.
 */
var LICENSE_GRANT_DOMAINS = ['thesmc.co.kr', 'socialmc.co.kr', 'dadecomm.co.kr', '3rabbits.com'];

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
 *
 * 부여 대상은 **그룹사 도메인 재직자 전원**이다 (Q-86) — 명부의 Claude Ent 칸이 비어 있어도
 * 담는다. 그 칸을 조건으로 두면 새로 입사한 사람이 영영 안 보인다.
 * @returns {{toRevoke: Object[], toGrant: Object[], pendingInvites: Object[], memberCount: number,
 *   seatTotal: number|null, seatRemaining: number|null, outsideDomain: number}} 대상 목록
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
      // `YYYY-MM-DD`로 정규화된 값이다 (`repo_buildMemberRecord_`).
      leftAt: resigned[r].leftDate || '',
      role: member.role,
    });
  }

  /*
    ② 부여 대상 — **그룹사 도메인 재직자 중 멤버도 초대도 아닌 사람 전부** (Q-86).

    전에는 명부의 Claude Ent 칸(L·M열)이 채워진 사람만 담았다. 그 칸은 사람이 적는
    것이고 09:00 동기화도 **이미 멤버인 사람**의 칸만 채우므로(Q-42), **새로 입사한
    사람은 어느 화면에도 나타나지 않았다.** 아무도 "이 사람 아직 아무것도 없다"를
    말해 주지 않는다.

    대신 두 가지를 행에 실어 **왜 비었는지**를 구분할 수 있게 한다:
      - `otherSeats` — 다른 구독 좌석. Claude Team으로 옮긴 사람(Q-29)은 **일부러**
        Ent를 뗀 것이라 부여하면 안 된다. 목록에서 빼지 않고 표시만 하는 이유는
        빼는 판정을 코드가 하면 진짜 신규 입사자까지 같이 사라지기 때문이다.
      - `hasRosterSeat` — 명부가 좌석을 적어 둔 사람. 이쪽은 "어긋남"이라 더 급하다.

    입사월 내림차순으로 정렬한다. 목록이 수십 명이 되는데 **찾는 사람은 보통 가장
    최근 입사자**다. 이름순으로 두면 매번 전체를 훑어야 한다.
  */
  var toGrant = [];
  var active = repo_listActiveEmployees();
  var outsideDomain = 0;
  for (var a = 0; a < active.length; a++) {
    var person = active[a];
    if (memberByEmail[person.email] || pendingByEmail[person.email]) continue;

    if (!svc_isCompanyEmail_(person.email)) {
      outsideDomain++;
      continue;
    }

    var otherSeats = [];
    var hasRosterSeat = false;
    for (var s = 0; s < person.seats.length; s++) {
      var seatKey = person.seats[s].subscriptionKey;
      if (seatKey === 'claude-ent') {
        hasRosterSeat = true;
        continue;
      }
      var sub = config_findSubscription(seatKey);
      var label = sub ? sub.label : seatKey;
      if (otherSeats.indexOf(label) === -1) otherSeats.push(label);
    }

    toGrant.push({
      email: person.email,
      name: person.name,
      division: lib_cleanText(person.org.division, '미지정'),
      department: lib_cleanText(person.org.department, '미지정'),
      joinedAt: person.joinedMonth || '',
      otherSeats: otherSeats,
      hasRosterSeat: hasRosterSeat,
    });
  }
  toGrant.sort(svc_compareGrantCandidates_);

  /*
    잔여석을 함께 보낸다 (Q-86).

    빈 좌석이 없으면 초대는 **좌석을 사지 않고 400**이 난다 (Q-39). 목록이 수십 명인데
    잔여석이 열 몇 석이면 전체 선택이 대부분 실패로 끝나는데, 화면에 숫자가 없으면
    그게 코드 문제로 보인다. 대기 초대도 좌석을 먹으므로 함께 뺀다 (Q-38).
    계약 좌석수를 못 찾으면 `null`이다 — 0으로 접으면 "자리가 없다"는 뜻이 된다 (§9.8).
  */
  var seatTotal = repo_getSubscriptionSeatTotal('claude-ent');
  var seatRemaining = seatTotal === null ? null : seatTotal - members.users.length - pending.length;

  return {
    toRevoke: toRevoke,
    toGrant: toGrant,
    pendingInvites: pending,
    memberCount: members.users.length,
    seatTotal: seatTotal,
    seatRemaining: seatRemaining,
    outsideDomain: outsideDomain,
  };
}

/**
 * 그룹사 도메인 이메일인지. 대소문자는 `lib_normalizeEmail`이 이미 낮췄다.
 * @param {string} email 사내이메일
 * @returns {boolean} 그룹사 도메인이면 true
 */
function svc_isCompanyEmail_(email) {
  var at = String(email || '').lastIndexOf('@');
  if (at === -1) return false;
  return LICENSE_GRANT_DOMAINS.indexOf(email.slice(at + 1)) !== -1;
}

/**
 * 부여 대상 정렬 — 최근 입사자가 위로.
 *
 * 입사월을 모르는 사람은 **방향과 무관하게 뒤로** 보낸다 (§9.8). 빈 값을 가장 오래된
 * 날짜로 치면 명부가 덜 채워진 사람이 목록 끝에 몰려 "오래된 사람"처럼 보인다.
 * @param {Object} a 앞 행
 * @param {Object} b 뒤 행
 * @returns {number} 정렬 순서
 */
function svc_compareGrantCandidates_(a, b) {
  if (a.joinedAt !== b.joinedAt) {
    if (a.joinedAt === '') return 1;
    if (b.joinedAt === '') return -1;
    return a.joinedAt < b.joinedAt ? 1 : -1;
  }
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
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
