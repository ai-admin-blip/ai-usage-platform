/**
 * ===================================================================
 * 편집기에서 직접 실행하는 진단 함수
 * ===================================================================
 * Apps Script 편집기는 **함수의 반환값을 보여주지 않는다.** 그래서 `svc_*`를 바로 실행하면
 * "실행 완료"만 뜨고 결과를 볼 수 없다. 더 나쁜 것은, 항목별로 오류를 잡아내는 함수는
 * **전부 실패해도 "완료"로 끝난다**는 점이다.
 *
 * 여기 있는 `debug_*` 함수들은 결과를 **실행 로그에 글로 남긴다.**
 * 편집기에서 실행한 뒤 하단 "실행 로그"를 확인하면 된다.
 *
 * 실행 순서: debug_connection → debug_verifySheets → debug_setupAutoSheets → debug_checkOrgMapping
 */

/**
 * ① 스프레드시트 연결 상태를 확인한다. **가장 먼저 실행할 것.**
 * @returns {void}
 */
function debug_connection() {
  var result = ss_diagnose();

  Logger.log('=== 스프레드시트 연결 진단 ===');
  Logger.log('프로젝트 유형: ' + result.mode);
  Logger.log('결과: ' + (result.ok ? '✅ 성공' : '❌ 실패'));
  Logger.log('메시지: ' + result.message);

  if (result.ok) {
    Logger.log('시트 이름: ' + result.name);
    Logger.log('탭 목록(' + result.tabs.length + '개):');
    for (var i = 0; i < result.tabs.length; i++) Logger.log('  - ' + result.tabs[i]);
  }
}

/**
 * ② 시트 구조가 코드의 기대와 맞는지 점검한다.
 * @returns {void}
 */
function debug_verifySheets() {
  var results = svc_verifySheetStructure();
  var failed = 0;

  Logger.log('=== 시트 구조 점검 (' + results.length + '개 항목) ===');
  for (var i = 0; i < results.length; i++) {
    var row = results[i];
    if (!row.ok) failed++;
    Logger.log((row.ok ? '✅' : '❌') + ' [' + row.target + '] ' + row.message);
  }

  Logger.log('--------------------------------');
  Logger.log(failed === 0 ? '✅ 전부 통과' : '❌ 실패 ' + failed + '건 — 위 목록 확인');
}

/**
 * ③ 자동 생성 탭 6개에 헤더를 기록한다. 멱등이므로 여러 번 실행해도 안전하다.
 * @returns {void}
 */
function debug_setupAutoSheets() {
  var result = svc_setupAutoSheets();

  Logger.log('=== 자동 생성 탭 헤더 기록 ===');
  Logger.log('새로 기록(' + result.created.length + '): ' + (result.created.join(', ') || '없음'));
  Logger.log(
    '이미 있어 건너뜀(' + result.skipped.length + '): ' + (result.skipped.join(', ') || '없음'),
  );
  Logger.log('탭 없음(' + result.missing.length + '): ' + (result.missing.join(', ') || '없음'));

  if (result.missing.length > 0) {
    Logger.log('⚠️ 위 탭은 시트에 직접 만들어주세요. 코드가 임의로 탭을 추가하지 않습니다.');
  }
}
