/**
 * ===================================================================
 * 조회 성능 진단 — 실행 안에서 시간이 **어디로 가는지** 찍는다
 * ===================================================================
 *
 * 왜 필요한가 (2026-12-21): 느린 원인을 두 번 연달아 틀리게 짚었다. 처음에는
 * 「호스팅을 옮기면 빨라진다」였는데 재 보니 GAS 고정 비용은 5%였고, 다음에는
 * 「조회가 같은 탭을 여섯 번 훑는 게 문제」였는데 재 보니 그 몫이 0.25초였다.
 * 둘 다 **밖에서 왕복 시간만 보고** 안을 짐작한 결과다 (Q-92).
 *
 * 밖에서는 「대시보드 6초」까지만 보인다. 그 6초가 시트를 끌어오는 데 간 것인지
 * 파싱에 간 것인지는 **여기서만** 갈린다. 둘은 고치는 방법이 전혀 다르다 —
 * 전자는 덜 읽어야 하고 후자는 덜 계산해야 한다.
 *
 * 이 함수는 **아무것도 바꾸지 않는다.**
 */

/**
 * 한 번 재고 걸린 밀리초를 돌려준다.
 *
 * 매번 `io_forgetCache()`로 캐시를 비우는 이유: 안 비우면 **두 번째 측정부터
 * 0ms**가 나온다. 그건 캐시가 도는 증거일 뿐, 그 일이 실제로 얼마나 드는지를
 * 말해 주지 않는다 — 우리가 알고 싶은 것은 **맨 처음 한 번의 값**이다.
 * @param {string} label 찍을 이름
 * @param {Function} work 잴 작업
 * @returns {number} 걸린 밀리초
 */
function debug_time_(label, work) {
  io_forgetCache();
  var started = new Date().getTime();
  var size = work();
  var elapsed = new Date().getTime() - started;
  Logger.log(
    '  ' + label + Array(Math.max(1, 34 - label.length)).join(' ') + elapsed + 'ms   ' + size,
  );
  return elapsed;
}

/**
 * 대시보드가 쓰는 조회들을 단계별로 재서 찍는다.
 * @param {string} [month] `YYYY-MM`. 생략하면 당월
 * @returns {void}
 */
function debug_profileQueries(month) {
  var target = lib_normalizeMonth(month) || lib_normalizeMonth(new Date());
  Logger.log('=== 조회 성능 (v' + APP_VERSION + ') ===');
  Logger.log('대상 월: ' + target + ' · 아무것도 바꾸지 않습니다.');
  Logger.log('');

  Logger.log('1) 시트를 끌어오는 비용 (파싱 전, 순수 읽기)');
  debug_time_('_집계_월별 전체', function () {
    var v = io_readAll(SHEET_NAMES.ROLLUP_MONTHLY);
    return v.length + '행';
  });
  debug_time_('_집계_개인월별 전체', function () {
    var v = io_readAll(SHEET_NAMES.ROLLUP_PERSON);
    return v.length + '행';
  });
  debug_time_('_집계_개인월별 그 달만', function () {
    var v = io_readMonthBlock(SHEET_NAMES.ROLLUP_PERSON, ROLLUP_PERSON_HEADERS.MONTH, target);
    return v.length + '행';
  });

  Logger.log('');
  Logger.log('2) 읽기 + 파싱 (저장소 계층)');
  debug_time_('repo_readMonthlyRollup', function () {
    return repo_readMonthlyRollup({ month: target }).length + '행';
  });
  debug_time_('repo_readPersonRollup', function () {
    return repo_readPersonRollup({ month: target }).length + '행';
  });

  Logger.log('');
  Logger.log('3) 조회 전체 (서비스 계층 — 네트워크·302 제외)');
  debug_time_('usageSummary', function () {
    svc_getUsageSummary({ month: target });
    return '';
  });
  debug_time_('spendTrend 12개월', function () {
    svc_getSpendTrend({ months: 12 });
    return '';
  });

  Logger.log('');
  Logger.log('읽는 데 간 시간이 크면 **덜 읽어야** 하고,');
  Logger.log('파싱에서 벌어지면 **덜 계산해야** 한다. 둘은 고치는 곳이 다르다.');
}
