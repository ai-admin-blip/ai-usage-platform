/**
 * ===================================================================
 * 본부 내보내기 — 편집기에서 사람이 부르는 진입점
 * ===================================================================
 *
 * 화면에도 같은 기능이 있다 (내보내기 탭). 편집기 쪽을 함께 두는 이유:
 * **대상 시트를 열 권한이 있는지**를 화면보다 먼저, 로그로 확인할 수 있어서다.
 * 권한 문제는 코드로 고칠 수 없는데 화면에서는 그냥 "실패"로만 보인다.
 */

/**
 * 무엇을 어디에 쓸지 **미리 본다.** 아무것도 쓰지 않는다.
 *
 * ⚠️ 편집기 실행 버튼은 **인자를 넘기지 못한다** (§9.8). 달을 바꾸려면
 * `debug_previewDivisionExportPrevMonth()`를 쓴다.
 * @returns {void}
 */
function debug_previewDivisionExport() {
  debug_runDivisionExport_(lib_normalizeMonth(new Date()), false);
}

/** 전월을 미리 본다. 편집기 드롭다운에서 **함수 이름으로** 달을 고르게 하는 방식이다. */
function debug_previewDivisionExportPrevMonth() {
  debug_runDivisionExport_(svc_previousMonth_(lib_normalizeMonth(new Date())), false);
}

/**
 * 🔴 본부별 시트에 **실제로 쓴다.** 같은 이름 탭을 덮어쓴다.
 *
 * 미리보기를 먼저 보고 나서 부른다 (§5.4).
 * @returns {void}
 */
function debug_exportDivisions() {
  debug_runDivisionExport_(lib_normalizeMonth(new Date()), true);
}

/** 🔴 전월을 실제로 내보낸다. */
function debug_exportDivisionsPrevMonth() {
  debug_runDivisionExport_(svc_previousMonth_(lib_normalizeMonth(new Date())), true);
}

/**
 * 미리보기·실행 공통 로그.
 * @param {string} month `YYYY-MM`
 * @param {boolean} confirm true면 실제로 쓴다
 * @returns {void}
 */
function debug_runDivisionExport_(month, confirm) {
  Logger.log(
    '=== 본부 내보내기 ' + (confirm ? '실행' : '미리보기') + ' (v' + APP_VERSION + ') ===',
  );
  // 인자 없이 실행됐다는 것을 밝힌다 — 드롭다운에서 고르면 기본값으로 돌아간다 (§9.8).
  Logger.log('대상 월: ' + month + ' (인자 없이 실행)');

  var result = confirm
    ? svc_exportDivisions({ month: month, confirm: true }, { email: 'debug' }, 'debug-export')
    : svc_previewDivisionExport({ month: month });

  Logger.log('담는 구독: ' + result.subscriptionLabel);
  Logger.log('덮어쓸 탭: ' + result.tabName);

  if (result.missingTargets && result.missingTargets.length > 0) {
    // 가장 먼저 찍는다 — 이 본부들은 **어느 시트로도 나가지 않는다** (Q-48과 같은 판단).
    Logger.log('⚠️ `시트_내보내기`에 없는 본부: ' + result.missingTargets.join(', '));
  }

  if (!confirm) {
    for (var i = 0; i < result.divisions.length; i++) {
      var row = result.divisions[i];
      Logger.log(
        (row.hasUrl ? '  ' : '  ⚠️URL없음 ') +
          row.division +
          ' — ' +
          row.rowCount +
          '행 · 명부 ' +
          row.headcount +
          '명 · 활성 ' +
          row.activeCount +
          '명 · $' +
          row.spendUsd.toFixed(2),
      );
    }
    Logger.log('아무것도 쓰지 않았다. 실행하려면 `debug_exportDivisions()`.');
    return;
  }

  var failed = 0;
  for (var r = 0; r < result.results.length; r++) {
    var out = result.results[r];
    if (out.error === '') {
      Logger.log('  ✅ ' + out.division + ' — ' + out.rowCount + '행');
    } else {
      failed += 1;
      Logger.log('  ❌ ' + out.division + ' — ' + out.error);
    }
  }

  if (result.remaining.length > 0) {
    Logger.log('⚠️ 시간이 모자라 못 쓴 본부: ' + result.remaining.join(', ') + ' (다시 실행)');
  }
  if (result.auditError !== '') {
    Logger.log('⚠️ 감사 로그 기록 실패: ' + result.auditError);
  }
  Logger.log(
    '성공 ' +
      (result.results.length - failed) +
      '곳 · 실패 ' +
      failed +
      '곳 · ' +
      result.elapsedMs +
      'ms',
  );
}
