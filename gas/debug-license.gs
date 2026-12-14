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

/**
 * Claude Enterprise 좌석수를 **매일 자동으로** `API연동`에 반영하는 트리거를 설치한다.
 *
 * 왜 자동인가: `할당시트수`는 사람이 손으로 적던 값인데 **도입률의 분모**다 (Q-26).
 * 멤버가 들어오고 나갈 때마다 바뀌는데 사람이 따라 적지 않으면 지표가 조용히 낡는다 —
 * 실측에서 명부 407석 / API 멤버 399명으로 벌어져 있었다 (Q-38).
 *
 * 08:50인 이유: 09:00 한도 동기화 **직전**이다. 좌석이 먼저 맞아야 그 뒤 한도·라이선스
 * 반영이 같은 멤버 목록 위에서 돈다. 둘을 같은 시각에 두면 6분 제한에 함께 걸린다.
 *
 * **쓰는 값은 `할당시트수`뿐이다.** `총시트수`(계약 좌석)는 건드리지 않는다 —
 * 계약서에서 오는 값이라 API가 모른다 (Q-38).
 * @returns {void}
 */
function debug_installSeatSyncTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'trigger_syncClaudeEntSeats') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }

  ScriptApp.newTrigger('trigger_syncClaudeEntSeats')
    .timeBased()
    .atHour(8)
    .nearMinute(50)
    .everyDays(1)
    .create();
  Logger.log('✅ `trigger_syncClaudeEntSeats` 설치 — 매일 08:50 KST (`할당시트수`만)');
}

/**
 * 트리거가 부르는 좌석 동기화. **실패를 감사 로그에 남긴다.**
 *
 * 트리거는 아무도 보고 있지 않아 그 기록이 유일한 단서다. 던지고 끝내면 다음 날
 * 지표가 낡아 있는데 이유를 알 수 없다.
 * @returns {void}
 */
function trigger_syncClaudeEntSeats() {
  try {
    svc_syncClaudeEntSeats({}, null, 'seat-sync-trigger');
  } catch (error) {
    repo_appendAudit(
      {
        actor: 'trigger',
        action: 'syncClaudeEntSeats',
        result: AUDIT_RESULT.FAILURE,
        errorMessage: error.message,
      },
      'seat-sync-trigger',
    );
  }
}

/**
 * 부여 대상 목록을 **아무것도 바꾸지 않고** 찍는다 (Q-86).
 *
 * 화면과 같은 함수를 부르므로, 특정 인원이 화면에 안 보일 때 **어디서 걸러졌는지**를
 * 여기서 가린다. 세 가지 중 하나다: 이미 멤버 / 대기 초대 / 그룹사 도메인 아님.
 *
 * 이메일은 `lib_maskEmail`로 가린다 — 로그는 복사돼 어디로든 간다 (§5.7).
 * 대신 아이디 앞 두 글자가 남아 명부에서 찾기에는 충분하다.
 * @returns {void}
 */
function debug_inspectGrantCandidates() {
  var result = svc_listLicenseCandidates();

  Logger.log('=== 부여 대상 (Q-86) ===');
  Logger.log(
    '조직 멤버: ' + result.memberCount + '명 / 대기 초대: ' + result.pendingInvites.length + '건',
  );
  Logger.log(
    '계약 좌석: ' +
      (result.seatTotal === null ? '설정 없음' : result.seatTotal + '석') +
      ' / 초대 가능: ' +
      (result.seatRemaining === null ? '알 수 없음' : result.seatRemaining + '석'),
  );
  Logger.log(
    '그룹사 도메인(' +
      LICENSE_GRANT_DOMAINS.join(', ') +
      ')이 아니라 제외: ' +
      result.outsideDomain +
      '명',
  );
  Logger.log('부여 대상: ' + result.toGrant.length + '명 (입사월 내림차순)');

  /*
    전부 찍지 않고 30명에서 끊는다. 수십 명이 나오는 목록이라 전부 찍으면 로그가
    잘려 **앞부분이 사라진다** — 정렬이 최근 입사자 순이므로 앞 30명이 찾던 사람이다.
  */
  var limit = Math.min(result.toGrant.length, 30);
  for (var i = 0; i < limit; i++) {
    var row = result.toGrant[i];
    var seats = row.hasRosterSeat
      ? '명부에 좌석 있음'
      : row.otherSeats.length === 0
        ? '구독 없음 ← 신규'
        : row.otherSeats.join(' · ');
    Logger.log(
      '  ' +
        (row.joinedAt === '' ? '(입사월 미상)' : row.joinedAt) +
        ' · ' +
        row.name +
        ' · ' +
        lib_maskEmail(row.email) +
        ' · ' +
        seats,
    );
  }
  if (result.toGrant.length > limit) {
    Logger.log('  … 그 외 ' + (result.toGrant.length - limit) + '명 (화면에서 전부 보인다)');
  }
}
