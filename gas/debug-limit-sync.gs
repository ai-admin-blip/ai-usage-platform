/**
 * ===================================================================
 * 한도 동기화 진입점
 * ===================================================================
 *
 * 확인용(`dryRun`)과 실행용을 나눈 이유: 첫 실행은 300칸 넘게 고친다. 무엇이 어떻게
 * 바뀌는지 눈으로 본 뒤 돌리는 편이 안전하다. 다만 한도 칸은 다시 고칠 수 있으므로
 * 명부 행 삭제(Q-35)만큼 엄격하게 막지는 않는다.
 */

/**
 * 한도 동기화가 **무엇을 바꿀지** 보여준다. 아무것도 쓰지 않는다.
 * @returns {void}
 */
function debug_previewLimitSync() {
  debug_reportLimitSync_(svc_syncClaudeEntLimits({ dryRun: true }), true);
}

/**
 * 한도 동기화를 **실행한다.** 바뀐 칸은 전부 `_감사로그`에 남는다.
 * @returns {void}
 */
function debug_syncLimits() {
  debug_reportLimitSync_(svc_syncClaudeEntLimits({}, null, 'debug-limit-sync'), false);
}

/**
 * 매일 05:00에 한도를 동기화하는 트리거를 건다.
 *
 * 집계 트리거(04:00)보다 **뒤에** 두는 이유: 한도가 먼저 반영돼야 그날 집계의 한도
 * 대비율이 맞는다... 가 아니라 그 반대다. 집계는 전날까지의 사용량을 쓰므로 순서가
 * 중요하지 않고, 둘이 겹치면 6분 실행 두 개가 같은 시트를 동시에 건드린다.
 * @returns {void}
 */
function debug_installLimitSyncTrigger() {
  var handler = 'trigger_syncClaudeEntLimits';
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(existing[i]);
      Logger.log('기존 트리거를 지웠습니다.');
    }
  }

  ScriptApp.newTrigger(handler).timeBased().atHour(5).everyDays(1).create();
  Logger.log('✅ 매일 05:00 (KST) 한도 동기화 트리거를 걸었습니다.');
  Logger.log('   실패는 `_감사로그`에 남습니다 — 트리거는 아무도 보고 있지 않습니다.');
}

/**
 * 동기화 결과를 읽기 좋게 찍는다.
 *
 * 이메일을 마스킹하는 이유: 실행 로그에 명부가 그대로 남는다 (CLAUDE.md §5.7).
 * @param {Object} report `svc_syncClaudeEntLimits()` 결과
 * @param {boolean} isPreview 미리보기 여부
 * @returns {void}
 */
function debug_reportLimitSync_(report, isPreview) {
  Logger.log('=== Claude Enterprise 한도 동기화' + (isPreview ? ' (미리보기)' : '') + ' ===');
  Logger.log(
    'API 한도 ' + report.apiRowCount + '건 · 탈퇴 멤버 ' + report.deletedMembers + '건 제외',
  );
  Logger.log('');
  Logger.log('  변화 없음   : ' + report.unchanged + '명');
  Logger.log('  바뀔 대상   : ' + report.changes.length + '명');
  Logger.log('  명부에 없음 : ' + report.notInRoster.length + '명 (행을 만들지 않습니다)');
  if (!isPreview) Logger.log('  실제로 쓴 칸: ' + report.written + '칸');
  Logger.log('');

  if (report.changes.length === 0) {
    Logger.log('✅ 명부가 API와 이미 같습니다.');
    return;
  }

  // 공백을 채우는 것과 값을 덮는 것은 성격이 다르다. 덮는 쪽을 먼저 보여준다.
  var overwrites = [];
  var fills = 0;
  for (var i = 0; i < report.changes.length; i++) {
    if (report.changes[i].before === null) fills++;
    else overwrites.push(report.changes[i]);
  }

  Logger.log('  · 공백을 채움: ' + fills + '명');
  Logger.log('  · 값을 덮어씀: ' + overwrites.length + '명 (아래)');
  for (var o = 0; o < Math.min(20, overwrites.length); o++) {
    var change = overwrites[o];
    var at = change.email.indexOf('@');
    var masked = at > 2 ? change.email.substring(0, 2) + '***' + change.email.substring(at) : '***';
    Logger.log(
      '     ' +
        masked +
        ': ' +
        change.before +
        ' → ' +
        change.after +
        ' (출처 ' +
        change.source +
        ')',
    );
  }

  Logger.log('');
  if (isPreview) {
    Logger.log('실행하려면 `debug_syncLimits()`를 돌리세요.');
  } else {
    Logger.log('⚠️ 한도가 바뀌었으니 `debug_rebuildAllRollups()`로 재집계하세요.');
    Logger.log('   한도 대비율과 초과자 수가 달라집니다.');
  }
}
