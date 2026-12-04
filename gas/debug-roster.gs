/**
 * ===================================================================
 * 명부 정리 진입점 — 확인용과 실행용을 **따로** 둔다
 * ===================================================================
 *
 * 함수를 둘로 나눈 이유 (CLAUDE.md §5.4): 재직자 명부의 행을 지우는 것은 되돌릴 수 없고,
 * 사람이 손으로 채운 한도·라이선스 칸까지 함께 날아간다. 편집기 드롭다운에서 한 칸 잘못
 * 고르는 일이 실제로 일어나므로, **지우는 함수의 이름에 `Delete`를 박아** 눈으로 구분되게 한다.
 */

/**
 * 퇴사자가 재직자 명부에 남아 있는지 **보기만 한다.** 아무것도 바꾸지 않는다.
 * @returns {void}
 */
function debug_inspectRoster() {
  Logger.log('=== 명부 정리 확인 (읽기 전용) ===');

  try {
    var found = svc_findResignedInActive();
    Logger.log(
      '재직자 명부 ' + found.activeCount + '명 / 퇴사자 명부 ' + found.resignedCount + '명',
    );
    Logger.log('');

    if (found.rows.length === 0) {
      Logger.log('✅ 퇴사자가 재직자 명부에 남아 있지 않습니다. 지울 것이 없습니다.');
      return;
    }

    Logger.log('⚠️ 양쪽에 모두 있는 사람: ' + found.rows.length + '명');
    Logger.log('   (재직자 명부의 해당 행이 삭제 대상입니다)');
    Logger.log('');

    var seatHolders = 0;
    for (var i = 0; i < found.rows.length; i++) {
      var row = found.rows[i];
      // 이메일을 통째로 찍지 않는다 — 실행 로그에 명부가 남는다 (CLAUDE.md §5.7).
      var at = row.email.indexOf('@');
      var masked = at > 2 ? row.email.substring(0, 2) + '***' + row.email.substring(at) : '***';
      Logger.log(
        '  · ' +
          row.name +
          ' (' +
          masked +
          ') — ' +
          row.activeRowNumbers.join(',') +
          '행' +
          (row.seatKeys.length > 0 ? ' · 남은 좌석: ' + row.seatKeys.join(', ') : ''),
      );
      if (row.seatKeys.length > 0) seatHolders++;
    }

    Logger.log('');
    if (seatHolders > 0) {
      // 좌석이 남아 있으면 그게 그대로 과다 계상 금액이다 (선결제는 좌석 요금이 곧 비용).
      Logger.log('🔴 이 중 ' + seatHolders + '명은 좌석이 남아 있어 매달 요금이 계상됩니다.');
    }
    Logger.log(
      '지우려면 `debug_deleteResignedFromActiveRoster()`를 실행하세요. 되돌릴 수 없습니다.',
    );
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 퇴사자의 행을 재직자 명부에서 **실제로 지운다. 되돌릴 수 없다.**
 *
 * 먼저 `debug_inspectRoster()`로 대상을 확인하고 부른다. 지운 내역은 `_감사로그`에 남는다.
 * @returns {void}
 */
function debug_deleteResignedFromActiveRoster() {
  Logger.log('=== 명부 정리 실행 ===');

  try {
    var result = svc_removeResignedFromActive({ confirm: true }, null, 'debug-roster');

    if (result.people.length === 0) {
      Logger.log('지울 것이 없습니다.');
      return;
    }

    Logger.log('✅ ' + result.people.length + '명 / ' + result.deletedRows + '행을 지웠습니다.');
    Logger.log('   `_감사로그`에 사람별로 기록했습니다 (액션: ' + ROSTER_CLEANUP_ACTION + ').');
    Logger.log('');
    Logger.log('⚠️ 과거 달 금액이 달라집니다 — 퇴사자 좌석 요금이 빠집니다.');
    Logger.log('   `debug_rebuildAllRollups()`로 재집계하세요.');
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}
