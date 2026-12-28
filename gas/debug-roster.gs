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

    /*
      **제외한 사람을 먼저 찍는다** (Q-104). 전에는 `rows`만 보고 「지울 것이 없다」고
      끝냈는데, 퇴사일이 아직 안 온 사람과 이메일이 안 맞아 못 찾은 사람이 그 한 줄
      뒤에 통째로 숨었다 — 양쪽 명부에 다 있는 사람이 로그에도 화면에도 없었다.
    */
    svc_logRosterExclusions_(found);

    if (found.rows.length === 0) {
      Logger.log('✅ 지금 지울 사람은 없습니다.');
      return;
    }

    Logger.log('⚠️ 양쪽에 모두 있는 사람: ' + found.rows.length + '명');
    Logger.log('   (재직자 명부의 해당 행이 삭제 대상입니다)');
    Logger.log('');

    var seatHolders = 0;
    var mismatches = 0;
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
          (row.seatKeys.length > 0 ? ' · 남은 좌석: ' + row.seatKeys.join(', ') : '') +
          /*
            이름이 다르면 **알리되 빼지는 않는다.** 맞추는 키는 이메일이다 (Q-35).
            이름까지 같아야 지우게 하면 개명·오타 하나로 안 지워지고 좌석 요금이
            매달 계속 쌓인다. 사람이 눌러야 하는 자리에 의심할 거리만 올린다.
          */
          (row.nameMatches ? '' : '  ⚠️ 이름 다름 (재직자 명부: ' + row.activeName + ')'),
      );
      if (row.seatKeys.length > 0) seatHolders++;
      if (!row.nameMatches) mismatches++;
    }

    Logger.log('');
    if (mismatches > 0) {
      Logger.log(
        '⚠️ ' +
          mismatches +
          '명은 두 명부의 **성명이 다릅니다.** 같은 사람이 맞는지 확인하고 지우세요.',
      );
    }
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

/**
 * 매일 겹치는 사람을 **찾기만 하는** 트리거를 건다. 지우지 않는다.
 *
 * 08:30인 이유: 한도 동기화(09:00)·좌석 동기화(08:50)보다 **먼저** 돈다.
 * 명부에 남아 있는 퇴사자가 그 둘의 대상에 섞이기 전에 눈에 띄는 편이 낫다.
 * 집계(04:00)·수집(05:00)과도 떨어져 있어 6분 제한을 함께 쓰지 않는다.
 *
 * ⚠️ 두 번 부르면 **트리거가 두 개** 생긴다. 먼저 기존 것을 지운다.
 * @returns {void}
 */
function debug_installRosterDetectTrigger() {
  var handler = 'trigger_detectResignedInActive';

  var existing = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(existing[i]);
      removed++;
    }
  }

  ScriptApp.newTrigger(handler).timeBased().atHour(8).nearMinute(30).everyDays(1).create();

  Logger.log('=== 명부 정리 탐지 트리거 ===');
  if (removed > 0) Logger.log('기존 트리거 ' + removed + '개를 지웠습니다.');
  Logger.log('✅ 매일 08:30 KST에 `' + handler + '`가 돕니다.');
  Logger.log('   **찾기만 합니다.** 지우는 것은 화면이나 편집기에서 사람이 합니다.');
  Logger.log('   찾았을 때만 `_감사로그`에 ' + ROSTER_CLEANUP_DETECT_ACTION + '으로 남습니다.');
}

/**
 * 두 명부의 **실제 열 구성**을 나란히 찍고, 어느 칸이 어디로 가는지 보여준다.
 * 아무것도 바꾸지 않는다.
 *
 * 왜 필요한가: `docs/04-sheet-spec.md`는 사람이 적는 문서라 **시트보다 늦는다.**
 * `부여월`(Q-29)·`비고`·`특이사항`이 한쪽에만 생기면 두 명부의 열 구성이 달라지는데,
 * 그걸 모른 채 위치로 옮기면 **한 칸부터 전부 밀린다.** 옮기기 전에 이걸 돌린다.
 * @returns {void}
 */
function debug_inspectRosterColumns() {
  Logger.log('=== 명부 열 구성 대조 (읽기 전용, v' + APP_VERSION + ') ===');

  try {
    var active = io_readAll(SHEET_NAMES.ACTIVE_MEMBERS);
    var left = io_readAll(SHEET_NAMES.LEFT_MEMBERS);
    if (active.length < 2 || left.length < 2) {
      Logger.log('❌ 명부에 헤더 2행이 없습니다.');
      return;
    }

    var activeGroups = io_buildGroupedHeaderIndex(active[0], active[1]);
    var leftGroups = io_buildGroupedHeaderIndex(left[0], left[1]);
    var activeBase = repo_findBaseGroup_(activeGroups);
    var leftBase = repo_findBaseGroup_(leftGroups);

    Logger.log(
      '재직자 명부 ' +
        active[1].length +
        '열 · 퇴사자 명부 ' +
        left[1].length +
        '열 (' +
        (active[1].length === left[1].length ? '같음' : '다름 — 위치로 옮기면 밀린다') +
        ')',
    );
    Logger.log('');

    var moved = 0;
    var blocked = 0;

    for (var groupName in activeGroups) {
      if (!Object.prototype.hasOwnProperty.call(activeGroups, groupName)) continue;
      if (groupName === activeBase || groupName === MEMBER_HR_GROUP) {
        Logger.log('⬜ [' + groupName + '] 옮기지 않음 (조직·고용 정보는 각자 가진다)');
        continue;
      }

      Logger.log('[' + groupName + ']');
      var headers = activeGroups[groupName];

      for (var headerName in headers) {
        if (!Object.prototype.hasOwnProperty.call(headers, headerName)) continue;

        // 라이선스 칸은 이름이 바뀌어 간다 (Q-23).
        var target =
          headerName === MEMBER_LICENSE_ACTIVE_HEADER || headerName === MEMBER_LICENSE_LEFT_HEADER
            ? MEMBER_LICENSE_LEFT_HEADER
            : headerName;

        var destCol =
          leftGroups[groupName] === undefined ? undefined : leftGroups[groupName][target];

        if (destCol === undefined) {
          blocked++;
          Logger.log(
            '  ❌ ' +
              debug_colLabel_(headers[headerName]) +
              ' `' +
              headerName +
              '` → 퇴사자 명부에 `' +
              target +
              '` 칸이 없음 (이 값은 옮겨지지 않는다)',
          );
        } else {
          moved++;
          Logger.log(
            '  ✅ ' +
              debug_colLabel_(headers[headerName]) +
              ' `' +
              headerName +
              '` → ' +
              debug_colLabel_(destCol) +
              ' `' +
              target +
              '`' +
              (target === headerName ? '' : '  (이름 바뀜 · 값은 `해지됨`으로)'),
          );
        }
      }
    }

    Logger.log('');
    Logger.log('옮길 수 있는 칸 ' + moved + '개 · 통하는 칸 없음 ' + blocked + '개');
    if (blocked > 0) {
      Logger.log('⚠️ ❌ 표시된 열을 퇴사자 명부에 **같은 그룹·같은 이름으로** 추가하세요.');
      Logger.log('   추가하지 않으면 그 값은 삭제와 함께 사라집니다.');
    }
    if (leftBase !== leftGroups && leftBase) Logger.log('퇴사자 명부 기본 그룹: ' + leftBase);
  } catch (error) {
    Logger.log('❌ ' + error.message);
  }
}

/**
 * 0부터 세는 열 번호를 시트 표기(`A`·`AF`)로 바꾼다. 로그를 시트와 대조하기 위한 것이다.
 * @param {number} index 0부터 세는 열 번호
 * @returns {string} 열 문자
 */
function debug_colLabel_(index) {
  var label = '';
  var n = index;
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * 제외된 사람을 로그에 찍는다. 아무것도 바꾸지 않는다.
 *
 * 왜 따로 찍는가 (Q-104): 「지울 것이 없다」와 「지울 수는 없지만 양쪽에 다 있다」는
 * 다른 상태다. 한 줄로 합치면 명부를 고쳐야 하는 사람이 고칠 거리를 못 받는다.
 * @param {Object} found `svc_findResignedInActive()` 결과
 * @returns {void}
 */
function svc_logRosterExclusions_(found) {
  var future = found.futureRows || [];
  if (future.length > 0) {
    Logger.log('⏳ 퇴사일이 아직 오지 않아 제외: ' + future.length + '명 (아직 재직 중)');
    for (var f = 0; f < future.length; f++) {
      // 이메일을 통째로 찍지 않는다 (§5.7).
      Logger.log(
        '  · ' +
          future[f].name +
          ' (' +
          lib_maskEmail(future[f].email) +
          ') — 퇴사일 ' +
          (future[f].leftDate === '' ? '미상' : future[f].leftDate),
      );
    }
    Logger.log('');
  }

  if (found.notInActiveCount > 0) {
    Logger.log(
      'ℹ️ 퇴사자 ' +
        found.notInActiveCount +
        '명은 재직자 명부에서 찾지 못했습니다 (대부분 이미 정리된 사람입니다).',
    );
    if (found.rows.length === 0 && future.length === 0) {
      // 전원이 여기로 빠졌다면 정리가 끝난 것이거나 **이메일 철자가 다른 것**이다.
      Logger.log(
        '   맞추는 키는 **사내이메일**입니다. 양쪽에 있는 줄 아는 사람이 안 보이면 철자를 대조하세요.',
      );
    }
    Logger.log('');
  }
}
