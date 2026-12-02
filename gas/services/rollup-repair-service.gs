/**
 * ===================================================================
 * 집계 자가 복구
 * ===================================================================
 * **왜 필요한가**: 두 집계 탭의 월이 서로 어긋날 수 있다.
 * `io_upgradeHeaders`는 **헤더가 바뀐 탭만** 본문을 비우므로, 열을 추가한 쪽만 비워지고
 * 다른 쪽은 과거 월이 남는다. 실제로 `_집계_월별`은 7~12월인데 `_집계_개인월별`은
 * 11월만 남는 일이 있었다.
 *
 * 그때 **아무도 알려주지 않는 것**이 진짜 문제였다. 화면은 그냥 비어 보이고,
 * 사용자는 집계가 고장난 것인지 데이터가 없는 것인지 구분할 수 없다.
 * 그래서 빠진 달을 **찾아서 스스로 메우고**, 메운 사실을 보고한다.
 */

/**
 * 사용량은 있는데 집계가 빠진 달을 찾는다.
 *
 * 두 탭을 **각각** 확인하는 이유: 한쪽만 비는 경우가 실제 사고 양상이다.
 * 합집합으로 보면 "둘 중 하나에는 있으니 괜찮다"로 읽혀 어긋남을 놓친다.
 * @returns {{usageMonths: string[], monthlyMonths: string[], personMonths: string[], missing: string[]}} 점검 결과
 */
function svc_findRollupGaps() {
  var usageMonths = repo_listUsageMonths();
  var monthlyMonths = repo_listRollupMonths(SHEET_NAMES.ROLLUP_MONTHLY);
  var personMonths = repo_listRollupMonths(SHEET_NAMES.ROLLUP_PERSON);

  var haveMonthly = {};
  for (var a = 0; a < monthlyMonths.length; a++) haveMonthly[monthlyMonths[a]] = true;
  var havePerson = {};
  for (var b = 0; b < personMonths.length; b++) havePerson[personMonths[b]] = true;

  var missing = [];
  for (var i = 0; i < usageMonths.length; i++) {
    var month = usageMonths[i];
    if (!haveMonthly[month] || !havePerson[month]) missing.push(month);
  }

  return {
    usageMonths: usageMonths,
    monthlyMonths: monthlyMonths,
    personMonths: personMonths,
    missing: missing,
  };
}

/**
 * 빠진 달을 찾아 집계를 다시 만든다.
 *
 * 전체를 다시 돌리지 않는 이유: 달마다 20초 남짓 걸려 12개월이면 4분이다. 매일 도는
 * 트리거가 그걸 반복하면 실행 시간만 태운다. **빠진 달만** 메운다.
 * @param {number} [budgetMs] 쓸 수 있는 시간(밀리초)
 * @returns {{gaps: Object, done: Object[], remaining: string[], elapsedMs: number}} 처리 결과
 */
function svc_repairRollups(budgetMs) {
  var gaps = svc_findRollupGaps();
  if (gaps.missing.length === 0) {
    return { gaps: gaps, done: [], remaining: [], elapsedMs: 0 };
  }

  var result = svc_rebuildRollupsForMonths(gaps.missing, budgetMs);
  return {
    gaps: gaps,
    done: result.done,
    remaining: result.remaining,
    elapsedMs: result.elapsedMs,
  };
}

/**
 * **트리거 진입점.** 매일 집계를 최신으로 맞춘다.
 *
 * 하는 일 두 가지
 *   1. 빠진 달을 메운다 (수기로 채운 과거 데이터가 자동으로 올라온다)
 *   2. **당월과 전월을 다시 집계한다** — 그 두 달은 데이터가 계속 들어오므로
 *      "이미 있다"는 이유로 건너뛰면 어제 숫자에서 멈춘다
 *
 * 트리거 함수를 따로 둔 이유: 시간 기반 트리거는 **인자를 넘길 수 없다.**
 * @returns {void}
 */
function trigger_refreshRollups() {
  var startedAt = new Date().getTime();
  var refreshed = [];
  var failed = [];

  try {
    // ① 빠진 달 메우기. 예산을 3분으로 둬서 ②를 돌릴 여유를 남긴다.
    var repair = svc_repairRollups(180000);
    for (var i = 0; i < repair.done.length; i++) refreshed.push(repair.done[i].month);

    // ② 당월·전월 갱신. 수집이 계속 들어오는 구간이라 매일 다시 만들어야 한다.
    var now = new Date();
    var current = String(now.getFullYear()) + '-' + lib_pad2(now.getMonth() + 1);
    var previous = svc_previousMonth_(current);

    var hot = [previous, current];
    for (var h = 0; h < hot.length; h++) {
      if (new Date().getTime() - startedAt > 300000) break; // 6분 제한 앞에서 멈춘다
      try {
        svc_rebuildRollups(hot[h]);
        refreshed.push(hot[h]);
      } catch (error) {
        failed.push(hot[h] + ': ' + (error && error.message));
      }
    }

    repo_tryAppendAudit(
      {
        actor: '(트리거)',
        action: '집계갱신',
        after: refreshed.join(', ') || '없음',
        result: failed.length === 0 ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
        errorMessage: failed.join(' / '),
      },
      'trigger-rollup',
    );
    Logger.log(
      '집계 갱신: ' + refreshed.join(', ') + (failed.length ? ' / 실패 ' + failed.join(' ') : ''),
    );
  } catch (error) {
    // 트리거는 아무도 보고 있지 않다. 실패를 감사 로그에 남겨야 나중에 알 수 있다.
    repo_tryAppendAudit(
      {
        actor: '(트리거)',
        action: '집계갱신',
        result: AUDIT_RESULT.FAILURE,
        errorMessage: error && error.message,
      },
      'trigger-rollup',
    );
    Logger.log('집계 갱신 실패: ' + (error && error.message));
  }
}

/**
 * 매일 도는 집계 갱신 트리거를 설치한다. 이미 있으면 다시 만들지 않는다.
 *
 * 기존 트리거를 지우고 다시 만드는 이유: 같은 함수에 여러 번 걸면 **하루에 여러 번
 * 실행**되어 실행 시간만 태운다. 설치는 멱등해야 한다.
 * @returns {{action: string, triggerCount: number}} 처리 결과
 */
function svc_installRollupTrigger() {
  var handler = 'trigger_refreshRollups';
  var existing = ScriptApp.getProjectTriggers();
  var removed = 0;

  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(existing[i]);
      removed++;
    }
  }

  // 새벽에 돈다. 업무 시간에 돌면 6분짜리 실행이 조회와 겹쳐 느려진다.
  ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(4).create();

  return { action: removed > 0 ? 'reinstalled' : 'installed', triggerCount: removed + 1 };
}
