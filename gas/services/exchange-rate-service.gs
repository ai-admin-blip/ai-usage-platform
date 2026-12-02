/**
 * ===================================================================
 * 환율 수집 서비스
 * ===================================================================
 * 매달 1일 트리거가 `svc_collectMonthlyExchangeRate()`를 부른다.
 * 1일이 주말·공휴일이면 고시가 없으므로 **직전 영업일로 거슬러** 찾는다.
 *
 * 수집한 값은 `_환율` 탭에 **그 달의 환율로 고정**된다. 나중에 다시 조회해도 같은 숫자가
 * 나와야 보고서가 흔들리지 않는다.
 */

/** 과거 달 소급 수집에서 한 번에 처리할 최대 개월 수. */
var EXCHANGE_BACKFILL_LIMIT = 24;

/**
 * 한 달의 환율을 수집해 `_환율` 탭에 기록한다.
 *
 * 기준일을 **그 달 1일**로 잡는 이유: "매달 1일에 받는다"는 운영 규칙을 소급 수집에도
 * 그대로 적용해야 달마다 기준이 흔들리지 않는다. 7월분을 12월에 받아도 7월 1일(또는
 * 직전 영업일) 고시를 쓴다.
 * @param {string} month `YYYY-MM`
 * @returns {{month: string, ok: boolean, rateKrwPerUsd: (number|null), quotedDate: string, reason: string, action: string}} 처리 결과
 * @throws {Error} 월 형식이 올바르지 않거나 인증키가 없는 경우
 */
function svc_collectMonthlyExchangeRate(month) {
  var targetMonth = lib_normalizeMonth(month) || '';
  if (targetMonth === '') throw new Error('월은 YYYY-MM 형식이어야 합니다: ' + month);

  var year = parseInt(targetMonth.substring(0, 4), 10);
  var monthNumber = parseInt(targetMonth.substring(5, 7), 10);
  var firstDay = new Date(year, monthNumber - 1, 1);

  var found = provider_findNearestExchangeRate(firstDay);
  if (!found.ok) {
    return {
      month: targetMonth,
      ok: false,
      rateKrwPerUsd: null,
      quotedDate: '',
      reason: found.reason,
      action: 'none',
    };
  }

  var written = repo_putExchangeRate({
    month: targetMonth,
    rateKrwPerUsd: found.rateKrwPerUsd,
    quotedDate: found.quotedDate,
    source: '한국수출입은행 매매기준율',
  });

  return {
    month: targetMonth,
    ok: true,
    rateKrwPerUsd: found.rateKrwPerUsd,
    quotedDate: found.quotedDate,
    reason: '',
    action: written.action,
  };
}

/**
 * **트리거 진입점.** 이번 달 환율을 수집한다.
 *
 * 트리거 함수를 따로 둔 이유: 시간 기반 트리거는 **인자를 넘길 수 없다.**
 * 인자가 필요한 함수를 직접 걸면 `month`가 `undefined`로 들어와 매번 실패한다.
 * @returns {void}
 */
function trigger_collectExchangeRate() {
  var now = new Date();
  var month = String(now.getFullYear()) + '-' + lib_pad2(now.getMonth() + 1);

  try {
    var result = svc_collectMonthlyExchangeRate(month);
    repo_tryAppendAudit(
      {
        actor: '(트리거)',
        action: '환율수집',
        after: result.ok ? month + ' = ' + result.rateKrwPerUsd : '실패',
        result: result.ok ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
        errorMessage: result.reason,
      },
      'trigger-exchange',
    );
    Logger.log('환율 수집: ' + JSON.stringify(result));
  } catch (error) {
    // 트리거는 아무도 보고 있지 않다. 실패를 감사 로그에 남겨야 나중에 알 수 있다.
    repo_tryAppendAudit(
      {
        actor: '(트리거)',
        action: '환율수집',
        result: AUDIT_RESULT.FAILURE,
        errorMessage: error && error.message,
      },
      'trigger-exchange',
    );
    Logger.log('환율 수집 실패: ' + (error && error.message));
  }
}

/**
 * 매달 1일에 도는 트리거를 설치한다. 이미 있으면 다시 만들지 않는다.
 *
 * 기존 트리거를 지우고 다시 만드는 이유: 같은 함수에 트리거를 여러 번 걸면 **하루에
 * 여러 번 실행**되어 API 호출만 늘어난다. 설치는 멱등해야 한다.
 * @returns {{action: string, triggerCount: number}} 처리 결과
 */
function svc_installExchangeRateTrigger() {
  var handler = 'trigger_collectExchangeRate';
  var existing = ScriptApp.getProjectTriggers();
  var removed = 0;

  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(existing[i]);
      removed++;
    }
  }

  // 1일 오전 중에 돈다. 고시는 영업일 오전에 올라오므로 너무 이르면 전날로 거슬러 간다.
  ScriptApp.newTrigger(handler).timeBased().onMonthDay(1).atHour(10).create();

  return { action: removed > 0 ? 'reinstalled' : 'installed', triggerCount: removed + 1 };
}

/**
 * 환율이 없는 과거 달을 소급 수집한다.
 *
 * 사용량이 있는 달을 기준으로 삼는 이유: 환율은 **환산에 쓸 달에만** 있으면 된다.
 * 전체 과거를 긁으면 API 호출만 늘고 쓰이지 않는 행이 쌓인다.
 * @param {number} [limit] 한 번에 수집할 최대 개월 수
 * @returns {{collected: Object[], skipped: string[], failed: Object[]}} 처리 결과
 */
function svc_backfillExchangeRates(limit) {
  var max = limit > 0 ? limit : EXCHANGE_BACKFILL_LIMIT;
  var months = repo_listUsageMonths();
  var existing = repo_readExchangeRates();

  var have = {};
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].rateKrwPerUsd !== null) have[existing[i].month] = true;
  }

  var collected = [];
  var skipped = [];
  var failed = [];

  for (var m = 0; m < months.length && collected.length < max; m++) {
    if (have[months[m]]) {
      skipped.push(months[m]);
      continue;
    }
    var result = svc_collectMonthlyExchangeRate(months[m]);
    if (result.ok) collected.push(result);
    else failed.push(result);
  }

  return { collected: collected, skipped: skipped, failed: failed };
}
