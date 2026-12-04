/**
 * ===================================================================
 * 할당 좌석수 동기화 — API → `API연동` 탭
 * ===================================================================
 *
 * 왜 필요한가 (Q-38):
 * `API연동`의 `할당시트수`는 **사람이 손으로 적은 값**이다. 2026-12-04 실측에서 407로
 * 적혀 있는데 API 멤버는 399명이었다. 이 값이 **도입률의 분모**라(Q-26) 틀리면 지표가 틀린다.
 *
 * 할당 좌석 = **멤버 + 대기 중인 초대**다. 문서: *"a pending invite consumes a seat ...
 * Withdrawing the invite, letting it expire, or removing the member later returns the seat
 * to the pool."* 멤버만 세면 수락을 기다리는 좌석이 빠져 실제보다 적게 나온다.
 * 407과 399의 차이 8도 대기 초대로 설명될 수 있다 — 동기화가 그걸 드러낸다.
 *
 * `총시트수`(계약 좌석)는 **건드리지 않는다.** 그건 계약서에서 오는 값이고 API가 모른다.
 */

/** 감사 로그 액션 이름. */
var SEAT_SYNC_ACTION = '좌석수동기화';

/**
 * API에서 할당 좌석수를 세어 `API연동`의 `할당시트수`에 반영한다.
 * @param {{dryRun: boolean}} [payload] `dryRun: true`면 쓰지 않고 비교 결과만 돌려준다
 * @param {Object} [session] 행위자 정보
 * @param {string} [requestId] 요청 ID
 * @returns {Object} 동기화 결과
 * @throws {Error} 멤버·초대 조회에 실패한 경우
 */
function svc_syncClaudeEntSeats(payload, session, requestId) {
  var isDryRun = !!(payload && payload.dryRun);

  var members = provider_listAnthropicUsers('claude-ent');
  if (!members.ok) throw new Error('멤버 조회 실패: ' + members.reason);

  var invites = provider_listAnthropicInvites('claude-ent');
  if (!invites.ok) throw new Error('초대 조회 실패: ' + invites.reason);

  // 대기 중인 초대만 좌석을 먹는다. `accepted`는 이미 멤버로 세어졌고 `expired`·`deleted`는
  // 좌석이 풀로 돌아갔다. 둘 다 더하면 **같은 좌석을 두 번 센다.**
  var pending = 0;
  for (var i = 0; i < invites.invites.length; i++) {
    if (invites.invites[i].status === 'pending') pending++;
  }

  var assigned = members.users.length + pending;
  var apiConfig = repo_readApiConfig();
  var current = repo_getSubscriptionSeatAssigned('claude-ent', apiConfig);

  var report = {
    memberCount: members.users.length,
    pendingInvites: pending,
    assigned: assigned,
    before: current,
    changed: false,
    dryRun: isDryRun,
  };

  if (current === assigned) return report;
  if (isDryRun) {
    report.changed = true;
    return report;
  }

  repo_assertAuditReady();
  repo_writeConfigValue('claude-ent', '할당시트수', assigned);
  report.changed = true;

  repo_appendAudit(
    {
      actor: (session && session.email) || '(편집기)',
      action: SEAT_SYNC_ACTION,
      subscriptionKey: 'claude-ent',
      before: current === null ? '(설정 없음)' : String(current),
      after: String(assigned),
      result: AUDIT_RESULT.SUCCESS,
      errorMessage: '멤버 ' + members.users.length + ' + 대기 초대 ' + pending,
    },
    requestId || 'seat-sync',
  );

  return report;
}
