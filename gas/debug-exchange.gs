/**
 * ===================================================================
 * 환율 진단 — Apps Script 편집기에서 직접 실행
 * ===================================================================
 * 실행 순서
 *   1. `debug_verifyExchangeApi()`      → **실제 응답을 찍어 구조 확인** (키 등록 후 최초 1회)
 *   2. `debug_setupAutoSheets()`        → `_환율` 헤더 기록
 *   3. `debug_backfillExchangeRates()`  → 사용량이 있는 달의 환율 소급 수집
 *   4. `debug_installExchangeTrigger()` → 매달 1일 자동 수집 트리거 설치
 *   5. `debug_inspectExchangeRates()`   → `_환율` 탭 상태 확인
 */

/**
 * 제공사 응답을 **그대로 찍어** 구조를 확인한다.
 *
 * 왜 이것부터 하는가: 추측으로 구현한 연동이 동작하지 않았던 전례가 있어(기존 GAS의
 * OpenAI), **실제 응답을 눈으로 확인한 뒤** 어댑터를 확정한다 (CLAUDE.md 7절).
 * 구조는 2026-12-02에 확인을 마쳤고(V-9 해소), 이 함수는 이제 **제공사가 구조를 바꿨는지
 * 점검하는 용도**로 남는다.
 * @returns {void}
 */
function debug_verifyExchangeApi() {
  Logger.log('=== 환율 API 응답 확인 ===');

  try {
    provider_requireExchangeKey_();
  } catch (error) {
    Logger.log('❌ ' + error.message);
    Logger.log('   프로젝트 설정 → 스크립트 속성에 `KOREAEXIM_API_KEY`를 추가하세요.');
    return;
  }

  // 어제를 쓰는 이유: 오늘 고시가 아직 안 올라왔을 수 있다(영업일 오전에 올라온다).
  var yesterday = new Date(new Date().getTime() - 86400000);
  Logger.log('조회 날짜: ' + provider_toSearchDate_(yesterday));
  Logger.log('');

  var result = provider_fetchExchangeRateOn(yesterday);

  if (result.ok) {
    Logger.log('✅ USD 매매기준율: ' + result.rateKrwPerUsd);
    Logger.log('   응답 호스트: ' + result.host);
    Logger.log('');
    Logger.log('응답 앞부분 (구조 확인용)');
    Logger.log('  ' + result.rawSample);
    Logger.log('');
    Logger.log('▶ 응답 구조는 2026-12-02에 검증을 마쳤습니다 (V-9 해소).');
    Logger.log('   위 구조가 달라졌다면 제공사가 바꾼 것이니 어댑터를 고쳐야 합니다.');
  } else {
    Logger.log('❌ 실패: ' + result.reason);
    if (result.rawSample) {
      Logger.log('');
      Logger.log('응답 앞부분');
      Logger.log('  ' + result.rawSample);
    }
    Logger.log('');
    Logger.log('확인할 것');
    Logger.log('  · 인증키가 유효한가 (발급 직후 반영에 시간이 걸릴 수 있음)');
    Logger.log('  · **인증키는 2년마다 재동의가 필요하다** — 만료되면 조용히 실패한다');
    Logger.log('  · 주말·공휴일이면 고시가 없다 — 평일 날짜로 다시 시도');
    Logger.log('  · 일일 호출 한도는 1,000회다');
    Logger.log('');
    Logger.log('사유에 결과 코드가 적혀 있으면 날짜가 아니라 **설정 문제**다.');
    Logger.log('그 경우 날짜를 거슬러 재시도하지 않고 즉시 멈춘다(호출 낭비 방지).');
  }
}

/**
 * 사용량이 있는 달 중 환율이 없는 달을 소급 수집한다.
 * @returns {void}
 */
function debug_backfillExchangeRates() {
  Logger.log('=== 과거 달 환율 소급 수집 ===');

  try {
    var result = svc_backfillExchangeRates();

    if (result.collected.length === 0 && result.failed.length === 0) {
      Logger.log('✅ 수집할 달이 없습니다.');
      if (result.skipped.length > 0) {
        Logger.log('   이미 보유: ' + result.skipped.join(', '));
      } else {
        Logger.log('   사용량 데이터가 있는 달을 찾지 못했습니다.');
        Logger.log('   `debug_inspectUsageMonths()`로 먼저 확인하세요.');
      }
      return;
    }

    for (var i = 0; i < result.collected.length; i++) {
      var entry = result.collected[i];
      Logger.log(
        '  ✅ ' +
          entry.month +
          ' — ' +
          entry.rateKrwPerUsd +
          '원/$ (고시일 ' +
          entry.quotedDate +
          ', ' +
          entry.action +
          ')',
      );
    }
    for (var f = 0; f < result.failed.length; f++) {
      Logger.log('  ❌ ' + result.failed[f].month + ' — ' + result.failed[f].reason);
    }
    if (result.skipped.length > 0) {
      Logger.log('');
      Logger.log('이미 보유해 건너뜀: ' + result.skipped.join(', '));
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 매달 1일 자동 수집 트리거를 설치한다.
 * @returns {void}
 */
function debug_installExchangeTrigger() {
  Logger.log('=== 환율 수집 트리거 설치 ===');

  try {
    var result = svc_installExchangeRateTrigger();
    Logger.log('✅ ' + result.action + ' — 매달 1일 오전 10시(한국시간)에 실행');
    Logger.log('');
    Logger.log('1일이 주말·공휴일이면 고시가 없으므로 **직전 영업일로 거슬러** 찾습니다.');
    Logger.log('실패하면 `_감사로그`에 `환율수집 / 실패`로 남습니다 — 트리거는 아무도');
    Logger.log('보고 있지 않으므로 그 기록이 유일한 단서입니다.');
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * `_환율` 탭 상태와 사용량 달의 커버리지를 점검한다.
 * @returns {void}
 */
function debug_inspectExchangeRates() {
  Logger.log('=== `_환율` 탭 점검 ===');

  try {
    var rows = repo_readExchangeRates();
    Logger.log('기록된 행: ' + rows.length + '건');
    Logger.log('');

    for (var i = 0; i < rows.length; i++) {
      var mark = rows[i].rateKrwPerUsd === null ? '⚠️' : '  ';
      Logger.log(
        '  ' +
          mark +
          ' ' +
          rows[i].month +
          ' ' +
          rows[i].currency +
          ' — ' +
          (rows[i].rateKrwPerUsd === null ? '값 없음/범위 밖' : rows[i].rateKrwPerUsd) +
          (rows[i].quotedDate ? ' (고시일 ' + rows[i].quotedDate + ')' : ''),
      );
    }

    // 사용량이 있는 달 중 환율이 없는 달을 드러낸다. 그 달은 원화 표시가 다른 달 환율로 간다.
    var months = repo_listUsageMonths();
    var missing = [];
    for (var m = 0; m < months.length; m++) {
      var found = repo_findExchangeRateForMonth(months[m], rows);
      if (!found.isExact)
        missing.push(months[m] + (found.appliedMonth ? '→' + found.appliedMonth : ''));
    }

    Logger.log('');
    if (missing.length === 0) {
      Logger.log('✅ 사용량이 있는 ' + months.length + '개월 모두 해당 월 환율을 가지고 있습니다.');
    } else {
      Logger.log('⚠️ 해당 월 환율이 없는 달: ' + missing.join(', '));
      Logger.log('   화살표는 대신 적용되는 달입니다. `debug_backfillExchangeRates()`로 채우세요.');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}
