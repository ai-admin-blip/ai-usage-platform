/**
 * ===================================================================
 * 라이선스·좌석수 진입점
 * ===================================================================
 *
 * 해제 함수의 이름에 `Revoke`를 박은 이유: 편집기 드롭다운에서 한 칸 잘못 고르면
 * 사람의 Claude 접근 권한이 끊긴다. 눈으로 구분되게 한다 (CLAUDE.md §5.4).
 */

/**
 * 할당 좌석수가 API와 맞는지 **보기만 한다.** 아무것도 쓰지 않는다.
 * @returns {void}
 */
function debug_previewSeatSync() {
  try {
    var report = svc_syncClaudeEntSeats({ dryRun: true });
    Logger.log('=== Claude Ent 할당 좌석수 (미리보기) ===');
    Logger.log('  멤버        : ' + report.memberCount + '명');
    Logger.log('  대기 초대   : ' + report.pendingInvites + '건 (좌석을 먹는다)');
    Logger.log('  → 할당 좌석 : ' + report.assigned + '석');
    Logger.log('  시트에 적힌 값: ' + (report.before === null ? '(설정 없음)' : report.before));
    Logger.log('');
    if (report.changed) {
      Logger.log('⚠️ 다릅니다. `debug_syncSeats()`로 반영하세요.');
      Logger.log('   이 값은 **도입률의 분모**입니다 (Q-26).');
    } else {
      Logger.log('✅ 이미 같습니다.');
    }
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 할당 좌석수를 `API연동` 탭에 반영한다.
 * @returns {void}
 */
function debug_syncSeats() {
  try {
    var report = svc_syncClaudeEntSeats({}, null, 'debug-seat-sync');
    if (!report.changed) {
      Logger.log('✅ 이미 같습니다 (' + report.assigned + '석).');
      return;
    }
    Logger.log(
      '✅ 할당시트수를 ' +
        (report.before === null ? '(설정 없음)' : report.before) +
        ' → ' +
        report.assigned +
        '로 바꿨습니다.',
    );
    Logger.log('   (멤버 ' + report.memberCount + ' + 대기 초대 ' + report.pendingInvites + ')');
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 퇴사자 중 **아직 Claude 라이선스가 살아 있는** 사람을 보여준다. 읽기 전용이다.
 * @returns {void}
 */
function debug_inspectResignedLicenses() {
  Logger.log('=== 퇴사자 라이선스 확인 (읽기 전용) ===');

  try {
    var found = svc_findResignedWithLicense();
    Logger.log('조직 멤버 ' + found.memberCount + '명 / 퇴사자 명부 ' + found.resignedCount + '명');
    Logger.log('');

    if (found.rows.length === 0) {
      Logger.log('✅ 퇴사자 중 라이선스가 남은 사람이 없습니다.');
      return;
    }

    Logger.log('🔴 해제 대상: ' + found.rows.length + '명');
    Logger.log('   (좌석 요금이 계속 나가고, 퇴사자가 아직 Claude를 쓸 수 있습니다)');
    for (var i = 0; i < found.rows.length; i++) {
      var row = found.rows[i];
      var at = row.email.indexOf('@');
      var masked = at > 2 ? row.email.substring(0, 2) + '***' + row.email.substring(at) : '***';
      Logger.log('  · ' + row.name + ' (' + masked + ') — 역할 ' + row.role);
    }

    Logger.log('');
    Logger.log('해제하려면 `debug_revokeResignedLicenses()`를 실행하세요.');
    Logger.log('⚠️ 되돌릴 수 없습니다. 다시 넣으려면 초대를 새로 보내야 합니다.');
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 퇴사자의 Claude 라이선스를 **실제로 해제한다. 되돌릴 수 없다.**
 *
 * 먼저 `debug_inspectResignedLicenses()`로 대상을 확인하고 부른다.
 * @returns {void}
 */
function debug_revokeResignedLicenses() {
  Logger.log('=== 퇴사자 라이선스 해제 ===');

  try {
    var result = svc_revokeResignedLicenses({ confirm: true }, null, 'debug-license-revoke');

    if (result.people.length === 0) {
      Logger.log('해제할 대상이 없습니다.');
      return;
    }

    Logger.log('✅ ' + result.revoked + '명 해제했습니다. 좌석이 풀로 돌아갑니다.');
    if (result.failed.length > 0) {
      // 관리자 역할이거나 SCIM 관리 조직이면 API로는 못 지운다. 사람이 콘솔에서 해야 한다.
      Logger.log('⚠️ 실패 ' + result.failed.length + '명 — 콘솔에서 직접 처리해야 합니다:');
      for (var i = 0; i < result.failed.length; i++) {
        Logger.log('   · ' + result.failed[i].reason);
      }
    }
    Logger.log('');
    Logger.log(
      '다음: `debug_syncSeats()`로 좌석수를, `debug_inspectRoster()`로 명부를 정리하세요.',
    );
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}
