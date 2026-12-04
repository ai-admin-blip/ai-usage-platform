/**
 * ===================================================================
 * 명부 정리 — 퇴사자를 재직자 명부에서 걷어낸다
 * ===================================================================
 *
 * 왜 필요한가 (2026-12-04, Q-35):
 * 퇴사자 명부에 사람이 생겨도 재직자 명부의 행이 남아 있으면, 집계는 **재직자 명부만**
 * 읽으므로 그 사람의 좌석 요금이 계속 계상된다. 선결제 구독은 좌석 요금이 곧 비용이라
 * (Q-20) 퇴사자 한 명이 매달 $125씩 없는 비용으로 쌓인다.
 *
 * **되돌릴 수 없는 작업이다.** 그래서 §5.4대로 둘로 나눈다:
 *  1) `svc_findResignedInActive()` — 무엇이 지워질지 보여주기만 한다 (읽기 전용)
 *  2) `svc_removeResignedFromActive()` — `confirm`을 받아야 지우고, 감사 로그를 남긴다
 *
 * 퇴사자 명부에 **없던** 사람은 건드리지 않는다. 권한 해제와 퇴사는 다르고(Q-34),
 * 권한만 빠진 사람은 재직자 명부에 남아야 한다.
 */

/** 감사 로그에 남길 액션 이름. */
var ROSTER_CLEANUP_ACTION = '명부정리';

/**
 * 퇴사자 명부에 있으면서 **재직자 명부에도 남아 있는** 사람을 찾는다. 읽기 전용이다.
 *
 * 이메일로 맞추는 이유: 명부 양쪽에서 공통으로 신뢰할 수 있는 유일한 키다. 성명은
 * 동명이인이 있고(`김주연B`처럼 접미가 붙는다) 부서·직책은 바뀐다.
 * @returns {{rows: Object[], activeCount: number, resignedCount: number}} 겹치는 사람과 양쪽 인원수
 */
function svc_findResignedInActive() {
  var activeIndex = repo_indexMemberRows(SHEET_NAMES.ACTIVE_MEMBERS);
  var resigned = repo_listLeftEmployees();

  var rows = [];
  var seen = {};
  for (var i = 0; i < resigned.length; i++) {
    var email = resigned[i].email;
    if (seen[email]) continue;
    seen[email] = true;

    var activeRows = activeIndex[email];
    if (!activeRows) continue;

    // 퇴사자에게 남아 있는 좌석. 이게 그대로 과다 계상 금액이다.
    var seatKeys = [];
    for (var s = 0; s < resigned[i].seats.length; s++) {
      seatKeys.push(resigned[i].seats[s].subscriptionKey);
    }

    rows.push({
      email: email,
      name: resigned[i].name,
      activeRowNumbers: activeRows,
      seatKeys: seatKeys,
    });
  }

  return {
    rows: rows,
    activeCount: Object.keys(activeIndex).length,
    resignedCount: resigned.length,
  };
}

/**
 * 퇴사자의 행을 재직자 명부에서 지운다. **되돌릴 수 없다.**
 *
 * `confirm`을 반드시 받는 이유: 이 함수는 사람이 손으로 채운 한도·라이선스 칸까지 통째로
 * 날린다. 실수로 한 번 부르면 명부 복구가 시트 버전 기록밖에 없다 (CLAUDE.md §5.4).
 *
 * **지운 행을 감사 로그에 먼저 남기고 지운다.** 순서를 바꾸면 지우는 데 성공하고 로그에
 * 실패했을 때 무엇을 지웠는지 아무 데도 남지 않는다.
 * @param {{confirm: boolean}} payload `confirm: true`여야 실행한다
 * @param {Object} [session] 행위자 정보 (`{email}`)
 * @param {string} [requestId] 요청 ID (감사 로그 상관관계용)
 * @returns {{deletedRows: number, people: Object[], skipped: boolean}} 처리 결과
 * @throws {Error} `confirm`이 없는 경우
 */
function svc_removeResignedFromActive(payload, session, requestId) {
  var found = svc_findResignedInActive();

  if (!(payload && payload.confirm === true)) {
    // 확인 없이 부르면 **지우지 않고** 무엇이 지워질지만 돌려준다.
    return { deletedRows: 0, people: found.rows, skipped: true };
  }

  if (found.rows.length === 0) {
    return { deletedRows: 0, people: [], skipped: false };
  }

  var actor = (session && session.email) || '(편집기)';
  var rowNumbers = [];
  for (var i = 0; i < found.rows.length; i++) {
    for (var r = 0; r < found.rows[i].activeRowNumbers.length; r++) {
      rowNumbers.push(found.rows[i].activeRowNumbers[r]);
    }

    // 사람마다 한 줄씩 남긴다. 무엇을 지웠는지가 **지우기 전에** 기록돼야 한다.
    repo_appendAudit(
      {
        actor: actor,
        action: ROSTER_CLEANUP_ACTION,
        targetEmail: found.rows[i].email,
        before: '재직자 명부 ' + found.rows[i].activeRowNumbers.join(',') + '행',
        after: '삭제 (퇴사자 명부에 존재)',
        result: '성공',
      },
      requestId,
    );
  }

  var deleted = repo_deleteActiveMemberRows(rowNumbers);
  return { deletedRows: deleted.deleted, people: found.rows, skipped: false };
}
