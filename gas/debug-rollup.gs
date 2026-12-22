/**
 * ===================================================================
 * 집계 진단 — Apps Script 편집기에서 직접 실행
 * ===================================================================
 * 실행 순서
 *   1. `debug_inspectUsageMonths()` → 어떤 달에 데이터가 있는지 확인
 *   2. `debug_rebuildAllRollups()`  → **사용량이 있는 모든 달** 집계 (보통 이것을 쓴다)
 *   3. `debug_repairRollups()`      → **두 집계 탭의 월이 어긋났는지 점검·복구**
 *   4. `debug_installRollupTrigger()` → 매일 자동 갱신 트리거 설치
 *   5. `debug_inspectSummary()`     → 대시보드가 받을 숫자를 그대로 출력
 *
 * `debug_rebuildRollups(month)`는 **한 달만** 다시 돌릴 때 쓴다.
 * 인자 없이 부르면 가장 최근 달 하나만 집계되므로 추이 차트가 점 하나로 남는다.
 */

/**
 * 사용량 탭에 어떤 달의 데이터가 있는지 본다.
 *
 * 집계를 돌리기 전에 확인하는 이유: 데이터가 없는 달로 집계하면 빈 결과가 나오는데,
 * 그게 "집계가 안 됐다"인지 "그 달에 사용이 없다"인지 구분되지 않는다.
 * @returns {void}
 */
function debug_inspectUsageMonths() {
  Logger.log('=== 사용량 데이터 현황 ===');

  // `repo_listUsageMonths()`는 인자를 받지 않고 **모든 탭의 합집합**을 돌려준다.
  // 탭 이름을 넘기며 루프를 돌면 탭마다 같은 목록이 찍힌다(실제로 그렇게 짰다가 고쳤다).
  try {
    var months = repo_listUsageMonths();
    Logger.log(
      '데이터가 있는 달 (전체 탭 합집합): ' +
        (months.length === 0 ? '없음' : months.length + '개월 — ' + months.join(', ')),
    );
  } catch (error) {
    Logger.log('❌ 월 목록 조회 실패 — ' + error.message);
  }

  Logger.log('');
  Logger.log('탭별 행 수 (헤더 제외)');

  var sheets = config_listUsageSheets();
  for (var i = 0; i < sheets.length; i++) {
    try {
      var values = io_readAll(sheets[i]);
      var rowCount = Math.max(0, values.length - 1);
      Logger.log('  ' + sheets[i] + ' — ' + (rowCount === 0 ? '비어 있음' : rowCount + '행'));
    } catch (error) {
      Logger.log('  ❌ ' + sheets[i] + ' — ' + error.message);
    }
  }
}

/**
 * 사전 집계를 만든다. 인자가 없으면 **데이터가 있는 가장 최근 달**을 쓴다.
 * @param {string} [month] `YYYY-MM`
 * @returns {void}
 */
function debug_rebuildRollups(month) {
  var targetMonth = lib_normalizeMonth(month) || '';

  if (targetMonth === '') {
    try {
      var all = repo_listUsageMonths();
      all.sort();
      targetMonth = all.length > 0 ? all[all.length - 1] : '';
    } catch (error) {
      Logger.log('월 목록을 읽지 못했습니다: ' + error.message);
    }
  }

  Logger.log('=== 사전 집계 생성 ===');
  if (targetMonth === '') {
    Logger.log('❌ 사용량 데이터가 있는 달을 찾지 못했습니다.');
    Logger.log('   `debug_inspectUsageMonths()`로 먼저 확인하세요.');
    return;
  }
  Logger.log('대상 월: ' + targetMonth);

  var started = new Date().getTime();
  try {
    var result = svc_rebuildRollups(targetMonth);
    var elapsed = new Date().getTime() - started;

    Logger.log('');
    Logger.log('✅ 완료 (' + Math.round(elapsed / 1000) + '초)');
    Logger.log('  사용량 원본 행 : ' + result.monthly.usageRowCount + '행');
    Logger.log('  _집계_월별     : ' + result.monthly.rowCount + '행');
    Logger.log('  _집계_개인월별 : ' + result.person.rowCount + '행');
    Logger.log('  활성 사용자    : ' + result.monthly.activeUserCount + '명');
    Logger.log('  한도 초과자    : ' + result.person.overLimitCount + '명');
    Logger.log('');

    // 읽지 못한 탭을 **가장 먼저** 찍는다. 그 탭의 금액은 통째로 빠져 있다 (Q-48).
    if (result.monthly.unreadableSheets.length > 0) {
      Logger.log(
        '❌ 읽지 못한 사용량 탭 ' +
          result.monthly.unreadableSheets.length +
          '개 — 이 탭의 금액은 빠졌습니다:',
      );
      for (var u = 0; u < result.monthly.unreadableSheets.length; u++) {
        Logger.log('   · ' + result.monthly.unreadableSheets[u].reason);
      }
      Logger.log('');
    }

    // 조용히 틀린 분류가 생기지 않도록, 가리지 못한 것들을 금액과 함께 드러낸다.
    if (result.monthly.unresolvedTierUsd > 0) {
      Logger.log('⚠️ 등급을 가리지 못한 사용액: $' + result.monthly.unresolvedTierUsd.toFixed(2));
      Logger.log('   사용량 탭을 공유하는 구독(프리미엄·스탠다드)을 가르려면');
      Logger.log('   명부의 한도 또는 라이선스 열이 채워져 있어야 합니다 (Q-15).');
      Logger.log('   그때까지는 그룹 키(claude-team 등)로 묶여 기록됩니다.');
      Logger.log('');
    }
    if (result.monthly.unknownEmails.length > 0) {
      Logger.log('⚠️ 명부에 없는 이메일 ' + result.monthly.unknownEmails.length + '건');
      Logger.log('   `미등록` 조직으로 집계됩니다(합계에서 빠지지 않습니다).');
      var sample = result.monthly.unknownEmails.slice(0, 5);
      for (var k = 0; k < sample.length; k++) Logger.log('     · ' + sample[k]);
      if (result.monthly.unknownEmails.length > 5) {
        Logger.log('     … 외 ' + (result.monthly.unknownEmails.length - 5) + '건');
      }
    }

    if (elapsed > 180000) {
      Logger.log('');
      Logger.log('⚠️ 3분을 넘었습니다. 6분 제한에 가까우므로 월 단위로 나눠 실행하세요.');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * **사용량이 있는 모든 달**을 집계한다. 보통 이것을 쓰면 된다.
 *
 * `debug_rebuildRollups()`는 인자가 없으면 **가장 최근 달 하나만** 돌린다.
 * 그래서 7월~11월 데이터가 있어도 11월만 집계되어 추이 차트가 점 하나로 남는다.
 * 이 함수가 그 문제를 없앤다.
 *
 * 6분 제한에 걸릴 것 같으면 **남은 달을 보고하고 멈춘다.** 그 경우 다시 실행하면
 * 이어서 진행된다(이미 끝난 달은 다시 돌아도 결과가 같다 — 멱등).
 * @returns {void}
 */
function debug_rebuildAllRollups() {
  Logger.log('=== 전체 월 사전 집계 ===');

  try {
    var result = svc_rebuildAllRollups();

    if (result.months.length === 0) {
      Logger.log('❌ 사용량 데이터가 있는 달을 찾지 못했습니다.');
      Logger.log('   `debug_inspectUsageMonths()`로 먼저 확인하세요.');
      return;
    }

    Logger.log('대상 ' + result.months.length + '개월: ' + result.months.join(', '));
    Logger.log('소요 ' + Math.round(result.elapsedMs / 1000) + '초');
    Logger.log('');

    var totalUnresolvedUsd = 0;
    var unreadable = {};
    for (var i = 0; i < result.done.length; i++) {
      var entry = result.done[i];
      totalUnresolvedUsd += entry.unresolvedTierUsd;
      // 달마다 같은 탭이 반복되므로 사유로 묶어 한 번만 찍는다.
      for (var v = 0; v < entry.unreadableSheets.length; v++) {
        unreadable[entry.unreadableSheets[v].reason] = true;
      }
      Logger.log(
        '  ✅ ' +
          entry.month +
          ' — 월별 ' +
          entry.monthlyRows +
          '행 / 개인 ' +
          entry.personRows +
          '행 / 활성 ' +
          entry.activeUserCount +
          '명 / 초과 ' +
          entry.overLimitCount +
          '명',
      );
    }

    var unreadableKeys = Object.keys(unreadable);
    if (unreadableKeys.length > 0) {
      Logger.log('');
      Logger.log('❌ 읽지 못한 사용량 탭이 있습니다 — **그 탭의 금액은 모든 달에서 빠졌습니다**:');
      for (var k = 0; k < unreadableKeys.length; k++) {
        Logger.log('   · ' + unreadableKeys[k]);
      }
      Logger.log('   → 시트 헤더를 고친 뒤 이 함수를 다시 돌리세요.');
    }

    if (result.remaining.length > 0) {
      Logger.log('');
      Logger.log('⏸ 시간이 모자라 ' + result.remaining.length + '개월을 남겼습니다:');
      Logger.log('   ' + result.remaining.join(', '));
      Logger.log('   **이 함수를 한 번 더 실행하면 이어서 진행됩니다.**');
      Logger.log('   (끝난 달을 다시 돌려도 결과는 같습니다 — 멱등)');
    } else {
      Logger.log('');
      Logger.log('✅ 모든 달 완료. `debug_inspectSummary()`로 숫자를 확인하세요.');
    }

    if (totalUnresolvedUsd > 0) {
      Logger.log('');
      Logger.log('⚠️ 등급을 가리지 못한 사용액 합계: $' + totalUnresolvedUsd.toFixed(2));
      Logger.log('   명부의 한도·라이선스 열이 채워지면 프리미엄·스탠다드로 나뉩니다 (Q-15).');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 두 집계 탭과 사용량 탭의 월이 어긋났는지 점검하고, 빠진 달을 메운다.
 *
 * 왜 필요한가: `io_upgradeHeaders`는 **헤더가 바뀐 탭만** 본문을 비운다. 그래서 열을
 * 추가한 쪽만 비워지고 다른 쪽은 과거 월이 남는다. 실제로 `_집계_월별`은 7~12월인데
 * `_집계_개인월별`은 11월만 남는 일이 있었고, **화면은 그냥 비어 보였다.**
 * @returns {void}
 */
function debug_repairRollups() {
  Logger.log('=== 집계 누락 점검·복구 ===');

  try {
    var gaps = svc_findRollupGaps();
    Logger.log('사용량 탭      : ' + (gaps.usageMonths.join(', ') || '없음'));
    Logger.log('_집계_월별     : ' + (gaps.monthlyMonths.join(', ') || '없음'));
    Logger.log('_집계_개인월별 : ' + (gaps.personMonths.join(', ') || '없음'));
    Logger.log('');

    if (gaps.missing.length === 0) {
      Logger.log('✅ 빠진 달이 없습니다.');
      return;
    }

    Logger.log('⚠️ 집계가 빠진 달: ' + gaps.missing.join(', '));
    Logger.log('   메우는 중…');
    Logger.log('');

    var result = svc_repairRollups();
    for (var i = 0; i < result.done.length; i++) {
      var entry = result.done[i];
      Logger.log(
        '  ✅ ' +
          entry.month +
          ' — 월별 ' +
          entry.monthlyRows +
          '행 / 개인 ' +
          entry.personRows +
          '행 / 활성 ' +
          entry.activeUserCount +
          '명',
      );
    }

    Logger.log('');
    Logger.log('소요 ' + Math.round(result.elapsedMs / 1000) + '초');
    if (result.remaining.length > 0) {
      Logger.log('⏸ 시간이 모자라 남긴 달: ' + result.remaining.join(', '));
      Logger.log('   **이 함수를 한 번 더 실행하면 이어서 진행됩니다.**');
    } else {
      Logger.log('✅ 모두 메웠습니다. 화면을 새로고침하세요.');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 매일 도는 집계 갱신 트리거를 설치한다.
 *
 * 이걸 걸어두면 **시트에 수기로 채운 데이터가 다음 날 자동으로 화면에 올라온다.**
 * 즉시 보고 싶으면 화면의 "재집계" 버튼을 쓴다.
 * @returns {void}
 */
function debug_installRollupTrigger() {
  Logger.log('=== 집계 갱신 트리거 설치 ===');

  try {
    var result = svc_installRollupTrigger();
    Logger.log('✅ ' + result.action + ' — 매일 새벽 4시(한국시간)에 실행');
    Logger.log('');
    Logger.log('하는 일');
    Logger.log('  ① 집계가 빠진 달을 메운다 (수기로 채운 과거 데이터가 올라온다)');
    Logger.log('  ② 당월·전월을 다시 집계한다 (그 구간은 데이터가 계속 들어온다)');
    Logger.log('');
    Logger.log('업무 시간이 아니라 새벽에 도는 이유: 6분짜리 실행이 조회와 겹치면 느려진다.');
    Logger.log('실패하면 `_감사로그`에 `집계갱신 / 실패`로 남습니다.');
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 대시보드가 받을 KPI 숫자를 그대로 출력한다.
 *
 * 화면을 만들기 전에 숫자를 눈으로 확인하기 위함이다. 차트가 비어 있을 때
 * "데이터가 없는 것"인지 "조회가 깨진 것"인지 여기서 먼저 가른다.
 * @param {string} [month] `YYYY-MM`. 생략하면 집계된 가장 최근 달
 * @returns {void}
 */
function debug_inspectSummary(month) {
  var targetMonth = lib_normalizeMonth(month) || '';

  if (targetMonth === '') {
    var rows = repo_readMonthlyRollup({});
    var months = {};
    for (var i = 0; i < rows.length; i++) months[rows[i].month] = true;
    var sorted = Object.keys(months).sort();
    targetMonth = sorted.length > 0 ? sorted[sorted.length - 1] : '';
  }

  Logger.log('=== 대시보드 요약 ===');
  if (targetMonth === '') {
    Logger.log('❌ 사전 집계가 비어 있습니다. `debug_rebuildRollups()`를 먼저 실행하세요.');
    return;
  }

  try {
    var summary = svc_getUsageSummary({ month: targetMonth });

    Logger.log('대상 월: ' + summary.month + ' (전월: ' + summary.previousMonth + ')');
    Logger.log('');
    Logger.log('  사용액        : $' + summary.spendUsd.toFixed(2));
    Logger.log('  전월 사용액   : $' + summary.previousSpendUsd.toFixed(2));
    Logger.log('  요청수        : ' + summary.requests);
    Logger.log('  활성 사용자   : ' + summary.activeUserCount + '명');
    // 설정 · 배정을 **나란히** 찍는다. 한 칸만 보면 잔여석이 몇 석인지 알 수 없고,
    // 둘이 어젤때 같은 값으로 찍히던 사고(2026-12-22)를 로그에서도 보지 못했다.
    Logger.log('  설정 좌석수   : ' + summary.seatTotal + '석');
    Logger.log(
      '  배정 좌석수   : ' +
        summary.seatAssignedTotal +
        '석 (잔여 ' +
        (summary.seatTotal - summary.seatAssignedTotal) +
        '석)',
    );
    Logger.log('  한도 초과자   : ' + summary.overLimitCount + '명');
    // 환율은 값과 **출처**를 함께 찍는다. 숫자만 보면 그 달 수집분인지 직전 달에서
    // 거슬러 온 값인지 알 수 없고, 없을 때도 사람이 뭘 고쳐야 할지 알 수 없다.
    Logger.log(
      '  적용 환율     : ' +
        (summary.exchangeRateKrwPerUsd === null
          ? '(없음)'
          : summary.exchangeRateKrwPerUsd + ' 원/$') +
        ' · ' +
        summary.exchangeRateSource,
    );
    /*
      `hasData`가 true인데 **합계는 null일 수 있다** (Q-44): 행은 있는데 금액 칸이
      비었거나 통화를 환산하지 못하면 합계를 내지 않는다. 그걸 안 막아 `.toFixed()`가
      터지면서 **진단이 통째로 죽었다** (2026-12-22) — 아래 구독별 줄까지 못 찍혔다.
      행 수를 함께 찍어 **`미입력`과 구분**한다. 「아직 안 적었다」와 「적었는데 합계를
      못 낸다」는 사람이 할 조치가 다르다.
    */
    var billingText = '미입력';
    if (summary.billing.hasData) {
      billingText =
        summary.billing.totalUsd === null
          ? summary.billing.rows.length + '건 입력됨 — 금액이 비어 합계를 낼 수 없음'
          : '$' + summary.billing.totalUsd.toFixed(2);
    }
    Logger.log('  실청구(수기)  : ' + billingText);

    // 합계를 못 낼 때는 **어느 줄 때문인지** 보여준다. 건수만 알면 시트에서 다시 찾아야 한다.
    if (summary.billing.hasData && summary.billing.totalUsd === null) {
      for (var b = 0; b < summary.billing.rows.length; b++) {
        var bill = summary.billing.rows[b];
        Logger.log(
          '    · ' +
            bill.label +
            ' — USD ' +
            (bill.billedUsd === null ? '(없음)' : bill.billedUsd) +
            ' / KRW ' +
            (bill.billedKrw === null ? '(없음)' : bill.billedKrw),
        );
      }
    }
    Logger.log('');

    /*
      구독별로 **네 숫자를 나란히** 찍는다 (2026-12-22). 화면 한 줄이 틀렸을 때
      "명부가 비었나 · `API연동`이 낡았나 · 수집이 안 됐나"를 가르려면 셋이 함께
      보여야 한다. 전에는 합계만 찍어서, 어느 구독이 끌어내렸는지 알 수 없었다.
      보유와 배정이 **같은 값인 것이 정상**이다 — 둘 다 그 달 명부 좌석을 센다.
    */
    Logger.log('구독별 (보유=배정: 명부 월별 · 설정: `API연동` 수기)');
    for (var sub = 0; sub < summary.subscriptions.length; sub++) {
      var item = summary.subscriptions[sub];
      var setSeats = item.seatTotal === null ? '설정없음' : item.seatTotal + '석';
      var spare =
        item.seatTotal === null || item.seatAssigned === null
          ? '-'
          : item.seatTotal - item.seatAssigned + '석';
      Logger.log(
        '  ' +
          item.label +
          ' — 보유 ' +
          item.personCount +
          '명 · 사용 ' +
          item.activeUserCount +
          '명 · 배정 ' +
          item.seatAssigned +
          '석 · 설정 ' +
          setSeats +
          ' · 잔여 ' +
          spare +
          (item.seatReason === '' ? '' : '  ⟵ ' + item.seatReason),
      );
    }
    Logger.log('');

    var divisions = svc_getSpendByDivision({ month: targetMonth }).rows;
    Logger.log('본부별 상위 5개');
    for (var d = 0; d < Math.min(5, divisions.length); d++) {
      Logger.log('  ' + divisions[d].label + ' — $' + divisions[d].spendUsd.toFixed(2));
    }

    var models = svc_getSpendByModel({ month: targetMonth }).rows;
    Logger.log('');
    Logger.log('모델별 상위 5개');
    for (var m = 0; m < Math.min(5, models.length); m++) {
      Logger.log('  ' + models[m].label + ' — $' + models[m].spendUsd.toFixed(2));
    }

    var trend = svc_getSpendTrend({ months: 6 }).rows;
    Logger.log('');
    Logger.log('월별 추이 (' + trend.length + '개월)');
    for (var t = 0; t < trend.length; t++) {
      Logger.log('  ' + trend[t].month + ' — $' + trend[t].spendUsd.toFixed(2));
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 자동 생성 탭의 헤더를 현재 코드 정의로 맞춘다. **열을 추가한 뒤 한 번 실행한다.**
 *
 * 열이 중간에 끼면 기존 행이 한 칸씩 밀려 조용히 어긋나므로, 바뀐 탭은 본문을 비운다.
 * 비운 뒤에는 반드시 `debug_rebuildAllRollups()`로 다시 집계해야 한다.
 * @returns {void}
 */
function debug_upgradeHeaders() {
  Logger.log('=== 자동 생성 탭 헤더 갱신 ===');

  try {
    var result = svc_upgradeAutoSheetHeaders();

    if (result.upgraded.length === 0) {
      Logger.log('✅ 모든 탭이 현재 정의와 같습니다. 할 일 없음.');
    } else {
      for (var i = 0; i < result.upgraded.length; i++) {
        var entry = result.upgraded[i];
        Logger.log(
          '  🔄 ' +
            entry.sheetName +
            ' — 열 ' +
            entry.beforeCount +
            '개 → ' +
            entry.afterCount +
            '개, 본문 ' +
            entry.clearedRows +
            '행 비움',
        );
      }
      Logger.log('');
      Logger.log('⚠️ 본문을 비웠습니다. **`debug_rebuildAllRollups()`를 반드시 실행**하세요.');
      Logger.log('   그 전까지 대시보드는 빈 화면으로 보입니다.');
    }

    if (result.unchanged.length > 0) {
      Logger.log('');
      Logger.log('변경 없음: ' + result.unchanged.join(', '));
    }
    if (result.missing.length > 0) {
      Logger.log('❌ 탭 없음: ' + result.missing.join(', '));
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}
