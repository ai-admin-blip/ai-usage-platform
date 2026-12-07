/**
 * ===================================================================
 * 사용량 수집 진입점 — 편집기에서 사람이 직접 부른다
 * ===================================================================
 * `debug_previewUsageCollect()`는 **아무것도 바꾸지 않는다.**
 * `debug_collectUsage()`는 그 달의 기존 행을 **지우고** 다시 쓴다 — 되돌릴 수 없다.
 * 둘로 나눈 이유는 §5.4와 같다: 보고 나서 실행한다.
 */

/** Claude 구독 그룹. ChatGPT는 엔드포인트가 미확인이라 빠져 있다 (Q-36 · V-15). */
var COLLECTABLE_GROUPS = ['claude-ent', 'claude-team', 'claude-team-teammint'];

/**
 * 무엇을 쓸지 **보여주기만 한다.** 아무것도 바꾸지 않는다.
 * @param {string} [month] `YYYY-MM`. 생략하면 직전 달
 * @returns {void}
 */
function debug_previewUsageCollect(month) {
  debug_runCollect_(month, false);
}

/**
 * 🔴 실제로 **쓴다.** 그 달의 기존 행을 지우고 수집 결과로 바꾼다.
 *
 * 먼저 `debug_previewUsageCollect()`로 보고 나서 부른다.
 * 지운 내역은 **지우기 전에** `_감사로그`에 남는다.
 * @param {string} [month] `YYYY-MM`. 생략하면 직전 달
 * @returns {void}
 */
function debug_collectUsage(month) {
  debug_runCollect_(month, true);
}

/**
 * 수집을 돌리고 결과를 찍는다.
 * @param {string} month `YYYY-MM` 또는 빈 값
 * @param {boolean} confirm 실제로 쓸지 여부
 * @returns {void}
 */
function debug_runCollect_(month, confirm) {
  var target = lib_normalizeMonth(month) || svc_previousMonth_(lib_normalizeMonth(new Date()));
  Logger.log('=== 사용량 수집 ' + (confirm ? '실행' : '미리보기') + ' (v' + APP_VERSION + ') ===');
  Logger.log('대상 월: ' + target);
  Logger.log(confirm ? '🔴 기존 행을 지우고 다시 씁니다.' : '아무것도 바꾸지 않습니다.');
  Logger.log('');

  for (var g = 0; g < COLLECTABLE_GROUPS.length; g++) {
    debug_printCollectReport_(
      svc_collectClaudeUsage(COLLECTABLE_GROUPS[g], target, {
        confirm: confirm,
        actor: Session.getActiveUser().getEmail() || 'editor',
      }),
    );
    Logger.log('');
  }

  Logger.log('— 끝 —');
  if (!confirm) Logger.log('실제로 쓰려면 `debug_collectUsage()`를 부릅니다.');
}

/**
 * 수집 보고서를 읽기 좋게 찍는다.
 * @param {Object} report `svc_collectClaudeUsage()` 결과
 * @returns {void}
 */
function debug_printCollectReport_(report) {
  Logger.log('■ ' + report.groupKey + (report.sheetName ? ' → ' + report.sheetName : ''));

  if (report.reason !== '' && report.rows === 0) {
    Logger.log('  ⬜ ' + report.reason);
    return;
  }

  Logger.log(
    '  ' +
      (report.applied ? '✅ 기록' : '📋 미리보기') +
      ' — 수집 ' +
      report.rows +
      '행 · 기존 ' +
      report.existingRows +
      '행',
  );
  if (report.applied)
    Logger.log('     지움 ' + report.deleted + '행 · 씀 ' + report.written + '행');

  Logger.log(
    '     금액 $' +
      report.spendUsd.toFixed(2) +
      ' · 요청 ' +
      report.requests +
      ' · 토큰 입력 ' +
      report.promptTokens +
      ' / 출력 ' +
      report.completionTokens,
  );
  Logger.log('     제품: ' + (report.products.join(' / ') || '(없음)'));
  Logger.log(
    '     일자 ' +
      report.bucketDays +
      '일 (' +
      report.firstBucket +
      ' ~ ' +
      report.lastBucket +
      ') — 그 달 날짜 수와 다르면 범위가 잘린 것입니다',
  );
  if (report.refreshedAt !== '') Logger.log('     갱신 시각: ' + report.refreshedAt);

  /*
    이메일 없는 행과 경고는 **접지 않는다.** 펼쳐야 보이면 아무도 안 펼친다 (Q-46).
    사람 아닌 사용량(API 키 등)이 몇 건인지는 금액이 왜 덜 잡히는지의 단서다.
  */
  if (report.skippedNoEmail > 0) {
    Logger.log(
      '     ⚠ 이메일 없는 행 ' + report.skippedNoEmail + '건 — 사람에게 붙이지 않았습니다',
    );
  }
  for (var w = 0; w < report.warnings.length; w++) {
    Logger.log('     ⚠ ' + report.warnings[w]);
  }
  if (!report.applied && report.reason !== '') Logger.log('     ' + report.reason);
}

/**
 * 매일 수집하는 트리거를 설치한다.
 *
 * **매일** 도는 이유: 월말 뒤 7일간 Analytics 수치가 바뀐다. 한 번만 쓰고 말면
 * 월초에 수집한 달이 영영 낮게 남는다. `repo_replaceUsageMonth`가 덮어쓰므로
 * 여러 번 돌아도 행이 쌓이지 않는다.
 *
 * **당월과 전월 둘 다** 돌리는 이유: 달이 바뀐 직후에는 전월이 아직 확정되지 않았다.
 * 당월만 돌리면 전월의 마지막 보정이 영영 안 들어온다.
 *
 * 새벽 05:00인 이유: 04:00 집계 트리거 뒤다. 수집이 먼저면 좋겠지만 둘이 겹치면
 * 6분 제한에 함께 걸린다 — 다음 날 04:00 집계가 이 수집을 받아간다.
 * @returns {void}
 */
function debug_installCollectTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'trigger_collectUsage') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }

  ScriptApp.newTrigger('trigger_collectUsage').timeBased().atHour(5).everyDays(1).create();
  Logger.log('✅ `trigger_collectUsage` 설치 — 매일 05:00 KST (당월 + 전월)');
}

/**
 * 트리거가 부르는 수집. **실패해도 다음 구독을 계속한다.**
 *
 * 한 구독에서 멈추면 뒤의 멀쩡한 구독이 전부 안 돈다 (Q-48이 집계에서 겪은 일이다).
 * 실패는 `_감사로그`에 남긴다 — 트리거는 아무도 보고 있지 않아 그 기록이 유일한 단서다.
 * @returns {void}
 */
function trigger_collectUsage() {
  var now = lib_normalizeMonth(new Date());
  var months = [svc_previousMonth_(now), now];

  for (var m = 0; m < months.length; m++) {
    for (var g = 0; g < COLLECTABLE_GROUPS.length; g++) {
      try {
        svc_collectClaudeUsage(COLLECTABLE_GROUPS[g], months[m], {
          confirm: true,
          actor: 'trigger',
        });
      } catch (error) {
        repo_appendAudit(
          {
            actor: 'trigger',
            action: 'collectUsage',
            subscriptionKey: COLLECTABLE_GROUPS[g],
            before: months[m],
            result: AUDIT_RESULT.FAILURE,
            errorMessage: error.message,
          },
          'collect-usage',
        );
      }
    }
  }
}
