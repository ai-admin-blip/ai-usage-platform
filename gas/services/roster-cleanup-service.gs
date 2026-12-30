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

/** 감사 로그에 남길 액션 이름 — 실제로 지웠을 때. */
var ROSTER_CLEANUP_ACTION = '명부정리';

/**
 * 감사 로그에 남길 액션 이름 — **찾기만** 했을 때.
 *
 * 지운 것과 **다른 이름을 쓰는 이유**: 감사 로그에서 한 이름으로 섞이면
 * "매일 뭔가 지워지고 있다"로 읽힌다. 탐지는 아무것도 바꾸지 않는다.
 */
var ROSTER_CLEANUP_DETECT_ACTION = '명부정리필요';

/**
 * 퇴사자 명부에 있으면서 **재직자 명부에도 남아 있는** 사람을 찾는다. 읽기 전용이다.
 *
 * 이메일로 맞추는 이유: 명부 양쪽에서 공통으로 신뢰할 수 있는 유일한 키다. 성명은
 * 동명이인이 있고(`김주연B`처럼 접미가 붙는다) 부서·직책은 바뀐다.
 * 퇴사일이 **아직 오지 않은** 사람은 지우지 않지만 `futureRows`로 돌려준다 (Q-104).
 * 지우지 않는 것과 **보여주지 않는 것**은 다른 일이다 — 수만 세고 버리면
 * 양쪽 명부에 다 있는 사람이 화면 어디에도 없게 된다.
 * @returns {{rows: Object[], futureRows: Object[], activeCount: number, resignedCount: number}} 겹치는 사람과 양쪽 인원수
 */
function svc_findResignedInActive() {
  var activeIndex = repo_indexMemberRows(SHEET_NAMES.ACTIVE_MEMBERS);
  var activeNames = repo_indexMemberNames(SHEET_NAMES.ACTIVE_MEMBERS);
  var leftIndex = repo_indexMemberRows(SHEET_NAMES.LEFT_MEMBERS);
  var resigned = repo_listLeftEmployees();
  var today = svc_todayDateKey_();

  var rows = [];
  var futureRows = [];
  var seen = {};
  var nameMismatchCount = 0;
  var notInActiveCount = 0;

  for (var i = 0; i < resigned.length; i++) {
    var email = resigned[i].email;
    if (seen[email]) continue;
    seen[email] = true;

    var activeRows = activeIndex[email];
    if (!activeRows) {
      /*
        재직자 명부에서 못 찾았다. **대부분은 정상이다** — 이미 정리된 퇴사자다.
        그래도 세는 이유: 맞추는 키가 사내이메일 하나뿐이라(Q-35), 두 명부의
        철자가 다르면 **양쪽에 다 있는 사람도 여기로 빠진다.** 세어 두면
        화면이 "전원 못 찾음"일 때 이메일을 의심하라고 말할 수 있다.
      */
      notInActiveCount += 1;
      continue;
    }

    var row = svc_buildRosterCleanupRow_(
      resigned[i],
      activeRows,
      activeNames[email] || '',
      leftIndex[email] || [],
    );

    /*
      **퇴사일이 오늘보다 뒤면 아직 재직 중이다.** 미리 적어 둔 행이라 지우지 않는다.

      「오늘인 날만」으로 좁히지 않는 이유 (2026-12-14 확정): 명부에는 보통 **퇴사한
      뒤에** 적는다. 그날 하루만 보면 하루라도 늦게 적힌 사람과, 그날 트리거가 실패한
      날의 사람이 **영영 안 잡힌다** — 좌석 요금은 그동안 계속 나간다.
      날짜를 못 읽으면 **제외하지 않는다.** 빈 칸 하나가 사람을 조용히 숨기면 안 된다.

      ⚠️ 전에는 수만 세고 **사람을 버렸다** (2026-12-28, Q-104). 그래서 월말 퇴사자처럼
      퇴사일이 아직 안 온 사람은 양쪽 명부에 다 있는데도 화면 어디에도 없었고,
      전원이 그 상태면 화면이 「지울 것이 없습니다」라고 **없는 사실을 말했다.**
      이제 목록째 돌려준다 — 지우지 않는 것과 보여주지 않는 것은 다른 일이다.
    */
    var leftKey = lib_normalizeDate(resigned[i].leftDate) || '';
    if (leftKey !== '' && leftKey > today) {
      futureRows.push(row);
      continue;
    }

    if (!row.nameMatches) nameMismatchCount += 1;
    rows.push(row);
  }

  return {
    rows: rows,
    /*
      퇴사일이 아직 안 와 **지우지 않는** 사람. 화면이 따로 보여준다.
      지우는 경로는 `rows`만 보므로 여기 담겨도 지워질 수 없다.
    */
    futureRows: futureRows,
    activeCount: Object.keys(activeIndex).length,
    /*
      화면이 **퇴사 예정자도 골라** 지울 수 있는 백엔드인지 알리는 표시 (Q-110).

      `supportsSelection`과 **따로 두는 이유**: 선택 기능은 2026-12-17부터 있었지만
      퇴사 예정자는 `found.rows`에 없어 이메일을 보내도 **조용히 버려졌다.** 한 표시로
      묶으면 그 사이 버전에서 체크는 되는데 아무 일도 안 일어난다 — 되돌릴 수 없는
      작업 옆에서 「눌렀는데 안 됐다」가 가장 혼란스럽다 (Q-87과 같은 판단).
    */
    supportsFutureSelection: true,
    resignedCount: resigned.length,
    // 화면이 「확인이 필요한 건수」를 맨 위에서 셀 수 있게 미리 센다 (Q-46과 같은 판단).
    nameMismatchCount: nameMismatchCount,
    /*
      퇴사일이 미래라 이번에 건너뛴 사람 수. **세어서 알린다** — 숫자가 안 맞는데
      이유가 화면에 없으면 기능이 고장난 줄 안다.
    */
    futureCount: futureRows.length,
    // 퇴사자 명부에는 있는데 재직자 명부에서 못 찾은 수. 전원이 이것이면 이메일을 의심한다.
    notInActiveCount: notInActiveCount,
    /*
      화면이 **사람을 골라** 지울 수 있는 백엔드인지 알리는 표시 (Q-87).

      GAS는 "붙여넣기 ≠ 배포"라(§9.2) 구버전이 살아 있을 수 있다. 화면이 고른
      이메일을 보내도 구버전은 그 칸을 **모르고 전원을 지운다** — 되돌릴 수 없는
      작업에서 가장 나쁜 실패다. 그래서 화면은 이 표시가 있을 때만 체크박스를
      그리고, 없으면 전부 지우는 예전 버튼으로 돌아간다.
    */
    supportsSelection: true,
  };
}

/**
 * 퇴사자 레코드와 명부 색인을 화면이 쓰는 한 행으로 조립한다.
 *
 * 따로 뺀 이유: 지울 사람과 **퇴사일이 아직 안 온 사람**이 같은 모양이어야
 * 화면이 같은 표로 그린다. 두 자리에서 각각 만들면 한쪽에만 칸이 빠진다.
 * @param {Object} person 퇴사자 명부 레코드
 * @param {number[]} activeRowNumbers 재직자 명부의 행 번호
 * @param {string} activeName 재직자 명부의 성명 (없으면 빈 문자열)
 * @param {number[]} leftRowNumbers 퇴사자 명부의 행 번호
 * @returns {Object} 화면 한 행
 */
function svc_buildRosterCleanupRow_(person, activeRowNumbers, activeName, leftRowNumbers) {
  // 퇴사자에게 남아 있는 좌석. 이게 그대로 과다 계상 금액이다.
  var seatKeys = [];
  for (var s = 0; s < person.seats.length; s++) {
    seatKeys.push(person.seats[s].subscriptionKey);
  }

  /*
    **이름이 다르면 알린다 — 다르다고 빼지는 않는다** (2026-12-14 확정).
    맞추는 키는 이메일이다 (Q-35: 성명은 동명이인이 있고 `김주연B`처럼 접미가
    붙으며 부서·직책은 바뀐다). 이름까지 같아야 지우게 하면 개명·오타 하나로
    **안 지워지고 좌석 요금이 매달 계속 쌓인다** — Q-35가 막으려던 바로 그 일이다.
    그래서 판정은 이메일로 하고, 사람이 눌러야 하는 자리에 **의심할 거리**만 올린다.
  */
  var nameMatches = lib_cleanText(activeName) === lib_cleanText(person.name);

  return {
    email: person.email,
    name: person.name,
    activeName: activeName,
    nameMatches: nameMatches,
    activeRowNumbers: activeRowNumbers,
    // 값을 옮겨 넣을 퇴사자 명부 행. 없으면 옮기지 못한다 — 그 사실을 화면이 말한다.
    leftRowNumbers: leftRowNumbers,
    leftDate: person.leftDate,
    seatKeys: seatKeys,
  };
}

/**
 * 오늘 날짜를 비교용 키(`YYYY-MM-DD`)로 돌려준다.
 *
 * KST로 고정하는 이유: 스크립트 시간대가 바뀌어도 「오늘」의 뜻이 흔들리면 안 된다.
 * @returns {string} `YYYY-MM-DD`
 */
function svc_todayDateKey_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}

/**
 * 겹치는 사람이 있는지 **매일 확인만 한다.** 아무것도 지우지 않는다.
 *
 * 왜 탐지만 하는가: 명부 행을 지우는 것은 되돌릴 수 없고, 사람이 손으로 채운
 * 한도·라이선스 칸까지 통째로 날아간다 (§5.4). 퇴사자 명부에 이메일을 잘못 적으면
 * **멀쩡한 사람의 행이 새벽에 조용히 사라진다** — 아무도 보고 있지 않은 시간에
 * 그런 일이 일어나게 두지 않는다 (Q-40과 같은 판단).
 *
 * 왜 그래도 매일 도는가: 안 돌면 **아무도 안 부른다.** 퇴사자 한 명이 재직자 명부에
 * 남아 있으면 선결제 좌석 요금이 매달 $125씩 없는 비용으로 쌓이는데(Q-20),
 * 그 사실을 알려 주는 것이 지금은 아무것도 없었다.
 *
 * **찾았을 때만 기록한다.** 매일 「0명」을 남기면 감사 로그가 그 줄로 덮여
 * 정작 봐야 할 줄이 묻힌다.
 * @returns {void}
 */
function trigger_detectResignedInActive() {
  var found;
  try {
    found = svc_findResignedInActive();
  } catch (e) {
    // 탐지 자체가 실패하면 **실패로 남긴다.** 감사 로그 화면이 실패를 맨 위에서 센다 (Q-46).
    repo_tryAppendAudit(
      {
        actor: '(트리거)',
        action: ROSTER_CLEANUP_DETECT_ACTION,
        result: AUDIT_RESULT.FAILURE,
        errorMessage: String(e && e.message ? e.message : e),
      },
      'roster-detect',
    );
    return;
  }

  if (found.rows.length === 0) return;

  var emails = [];
  for (var i = 0; i < found.rows.length; i++) {
    // 사내 이메일을 그대로 찍지 않는다 (§5.7). 명부에서 찾기에는 충분하게 남긴다.
    emails.push(lib_maskEmail(found.rows[i].email));
  }

  repo_tryAppendAudit(
    {
      actor: '(트리거)',
      action: ROSTER_CLEANUP_DETECT_ACTION,
      result: AUDIT_RESULT.SUCCESS,
      before: found.rows.length + '명이 양쪽 명부에 모두 있음',
      after:
        emails.join(', ') +
        (found.nameMismatchCount > 0 ? ' · 이름 불일치 ' + found.nameMismatchCount + '명' : ''),
    },
    'roster-detect',
  );
}

/**
 * 퇴사자의 행을 재직자 명부에서 지운다. **되돌릴 수 없다.**
 *
 * `confirm`을 반드시 받는 이유: 이 함수는 사람이 손으로 채운 한도·라이선스 칸까지 통째로
 * 날린다. 실수로 한 번 부르면 명부 복구가 시트 버전 기록밖에 없다 (CLAUDE.md §5.4).
 *
 * **지운 행을 감사 로그에 먼저 남기고 지운다.** 순서를 바꾸면 지우는 데 성공하고 로그에
 * 실패했을 때 무엇을 지웠는지 아무 데도 남지 않는다.
 * `payload.emails`를 주면 **그 사람만** 지운다 (Q-87). 생략하면 전부다 —
 * 편집기 진입점은 인자를 넘기지 못하기 때문이다 (§9.8). 빈 배열은 "전부"가 아니라
 * "하나도 고르지 않았다"로 본다.
 *
 * **퇴사일이 아직 안 온 사람은 이름을 찍었을 때만 지운다** (Q-110). 생략형(전부)은
 * 예전 그대로 `rows`만 본다 — 트리거·편집기처럼 **사람이 목록을 보지 않는 경로**에서
 * 아직 재직 중인 사람이 쓸려 나가면 안 된다 (Q-85). 반대로 화면에서 그 사람을 콕
 * 집었다면 그건 판단이 선 것이고, 지금은 그 판단을 반영할 길이 아예 없었다.
 * @param {{confirm: boolean, emails: string[]}} payload `confirm: true`여야 실행한다
 * @param {Object} [session] 행위자 정보 (`{email}`)
 * @param {string} [requestId] 요청 ID (감사 로그 상관관계용)
 * @returns {{deletedRows: number, people: Object[], skipped: boolean}} 처리 결과
 * @throws {Error} `emails`가 배열이 아닌 경우
 */
function svc_removeResignedFromActive(payload, session, requestId) {
  var found = svc_findResignedInActive();

  if (!(payload && payload.confirm === true)) {
    // 확인 없이 부르면 **지우지 않고** 무엇이 지워질지만 돌려준다.
    return { deletedRows: 0, people: found.rows, skipped: true };
  }

  /*
    고른 사람만 지운다 (Q-87). `emails`가 없으면 **전부**다 — 편집기에서 부르는
    `debug_deleteResignedFromActiveRoster()`가 인자를 넘기지 못하기 때문이다(§9.8).
    빈 배열은 "전부"가 아니라 **"하나도 고르지 않았다"**로 본다. 둘을 같게 두면
    화면에서 체크를 모두 푼 상태로 눌렀을 때 전원이 지워진다.
  */
  var rows = found.rows;

  /*
    퇴사일이 아직 안 온 사람의 이메일 (Q-110). **이름을 찍었을 때만** 후보가 되고,
    감사 로그에도 그렇게 적는다 — 기본 동작으로 지워진 것과 사람이 앞당겨 고른 것이
    같은 줄로 보이면, 나중에 「왜 아직 재직 중인 사람이 지워졌나」를 되짚을 수 없다.
  */
  var futureEmails = {};
  for (var x = 0; x < found.futureRows.length; x++) {
    futureEmails[found.futureRows[x].email] = true;
  }

  if (payload.emails !== undefined) {
    if (!(payload.emails instanceof Array)) {
      throw new Error('emails는 배열이어야 합니다.');
    }
    var wanted = {};
    for (var w = 0; w < payload.emails.length; w++) {
      wanted[lib_normalizeEmail(payload.emails[w])] = true;
    }
    /*
      **퇴사 예정자를 후보에 더한다 — 생략형(전부)에는 더하지 않는다** (Q-110).
      두 목록은 서로 겹치지 않는다(`svc_findResignedInActive`가 하나로만 담는다).
    */
    var pool = found.rows.concat(found.futureRows);
    rows = [];
    for (var f = 0; f < pool.length; f++) {
      if (wanted[pool[f].email]) rows.push(pool[f]);
    }
    /*
      고른 이메일 중 **대상에 없는 것**은 조용히 버린다. 화면을 열어 둔 사이에
      누가 먼저 지웠거나 퇴사일이 바뀐 경우라, 막아도 사람이 할 일이 없다.
      반대로 **하나도 안 남으면** 멈춘다 — 전부 지워지는 것보다 낫다.
    */
    if (rows.length === 0) {
      return { deletedRows: 0, people: [], skipped: false, selectedCount: 0 };
    }
  }

  if (rows.length === 0) {
    return { deletedRows: 0, people: [], skipped: false };
  }

  var actor = (session && session.email) || '(편집기)';

  /*
    **지우기 전에 옮긴다.** 순서를 바꾸면 되돌릴 방법이 없다 — 행이 사라진 뒤에는
    한도·라이선스·부여월 값이 어디에도 남지 않는다 (시트 버전 기록 말고는).
    옮기기가 실패해도 **지우지 않는다**: 옮기지 못한 값을 지우는 것은
    "일부만 성공"이 아니라 그냥 데이터 유실이다 (Q-55와 같은 판단).
  */
  var moved = svc_moveMemberBlocksToLeft_(rows);

  var rowNumbers = [];
  var futureDeleted = 0;
  for (var i = 0; i < rows.length; i++) {
    // 옮기지 못한 사람은 **지우지 않는다.** 왜 남았는지는 결과에 담겨 화면이 말한다.
    if (moved.failedEmails[rows[i].email]) continue;

    for (var r = 0; r < rows[i].activeRowNumbers.length; r++) {
      rowNumbers.push(rows[i].activeRowNumbers[r]);
    }

    /*
      **퇴사일이 아직 안 온 사람은 그렇다고 적는다** (Q-110). 같은 문구로 남기면
      기본 동작으로 지워진 사람과 구분되지 않아, 나중에 「왜 재직 중인 사람이
      지워졌나」를 로그만으로는 되짚을 수 없다. 퇴사일도 함께 남긴다.
    */
    var isFuture = futureEmails[rows[i].email] === true;
    if (isFuture) futureDeleted += 1;

    // 사람마다 한 줄씩 남긴다. 무엇을 지웠는지가 **지우기 전에** 기록돼야 한다.
    repo_appendAudit(
      {
        actor: actor,
        action: ROSTER_CLEANUP_ACTION,
        targetEmail: rows[i].email,
        before: '재직자 명부 ' + rows[i].activeRowNumbers.join(',') + '행',
        after:
          '삭제 (퇴사자 명부에 존재' +
          (isFuture ? ' · 퇴사일 ' + (rows[i].leftDate || '미상') + ' 미도래 — 선택 삭제' : '') +
          ') · 구독 블록 ' +
          (moved.cellsByEmail[rows[i].email] || 0) +
          '칸 이동',
        result: '성공',
      },
      requestId,
    );
  }

  var deleted = repo_deleteActiveMemberRows(rowNumbers);
  return {
    deletedRows: deleted.deleted,
    people: rows,
    // 화면이 고른 수와 실제 지운 수를 맞춰 볼 수 있게 함께 돌려준다.
    selectedCount: rows.length,
    /*
      그중 **퇴사일이 아직 안 온 사람** 수 (Q-110). 화면이 결과에 한 줄 적는다 —
      그 사람의 좌석은 이번 달 비용에서 빠지는데, 말하지 않으면 금액이 줄어든
      이유를 알 수 없다 (Q-98: 과거 달 좌석도 지금 명부에서 센다).
    */
    futureDeletedCount: futureDeleted,
    skipped: false,
    movedCells: moved.writtenCells,
    movedRows: moved.writtenRows,
    // 옮기지 못한 사람과 이유. 이들은 재직자 명부에 **그대로 남아 있다.**
    moveFailures: moved.failures,
    // 퇴사자 명부에 통하는 칸이 없어 못 넣은 값. 조용히 버리지 않는다.
    unmatchedCells: moved.unmatched,
  };
}

/**
 * 재직자 명부의 구독 블록을 퇴사자 명부의 같은 사람 행으로 옮긴다.
 *
 * **그룹·헤더 이름으로 맞춘다** (2026-12-14 확정). 위치(L~AF → L~AE)로 옮기지 않는
 * 이유: 두 명부의 열 구성이 이미 다르다 — `부여월`은 재직자 쪽에만 있고(Q-29),
 * `비고`·`특이사항`도 한쪽에만 있을 수 있다. 한 칸만 어긋나도 그 뒤가 전부 밀려
 * **한도 값이 라이선스 칸에 들어간다.**
 *
 * 조직·고용 정보(A~K)는 옮기지 않는다 — 퇴사자 명부에는 퇴사일·마지막근무일이
 * 따로 있고, 덮으면 **사람이 적어 둔 퇴사일이 지워진다.**
 * @param {Object[]} rows `svc_findResignedInActive()`가 찾은 사람들
 * @returns {Object} 옮긴 결과와 실패 목록
 */
function svc_moveMemberBlocksToLeft_(rows) {
  var updates = [];
  var failures = [];
  var failedEmails = {};
  var cellsByEmail = {};

  for (var i = 0; i < rows.length; i++) {
    var person = rows[i];

    if (person.leftRowNumbers.length === 0) {
      // 퇴사자 명부에 행이 없으면 옮길 곳이 없다. 이 사람은 지우지도 않는다.
      failedEmails[person.email] = true;
      failures.push({
        email: person.email,
        name: person.name,
        reason: '퇴사자 명부 행을 찾지 못함',
      });
      continue;
    }

    /*
      재직자 명부에 같은 이메일이 여러 행이면 **첫 행만** 옮긴다. 뒤 행으로 덮으면
      어느 값이 남는지가 읽는 순서에 달리는데, 그건 사람이 보고 고칠 문제다.
      지우는 것은 그대로 전부 지운다 — 중복 행을 남길 이유가 없다.
    */
    var blocks = repo_readMemberBlocks(SHEET_NAMES.ACTIVE_MEMBERS, person.activeRowNumbers[0]);
    var mapped = svc_mapBlocksForLeftRoster_(blocks);
    cellsByEmail[person.email] = mapped.cellCount;

    updates.push({ rowNumber: person.leftRowNumbers[0], blocks: mapped.blocks });
  }

  if (updates.length === 0) {
    return {
      writtenCells: 0,
      writtenRows: 0,
      unmatched: [],
      failures: failures,
      failedEmails: failedEmails,
      cellsByEmail: cellsByEmail,
    };
  }

  var written = repo_writeMemberBlocks(SHEET_NAMES.LEFT_MEMBERS, updates);
  return {
    writtenCells: written.writtenCells,
    writtenRows: written.writtenRows,
    unmatched: written.unmatched,
    failures: failures,
    failedEmails: failedEmails,
    cellsByEmail: cellsByEmail,
  };
}

/**
 * 재직자 명부에서 읽은 블록을 **퇴사자 명부가 쓰는 말로** 바꾼다.
 *
 * 두 가지를 바꾼다:
 *  1) 헤더 이름 — 재직자는 `라이센스부여`, 퇴사자는 `라이센스상태`다 (Q-23).
 *  2) 값 — 체크박스 `TRUE`를 그대로 넣으면 파서가 **부여됨**으로 읽어
 *     (`lib_parseLicenseState`) 해지된 좌석이 살아 있는 것으로 보인다 (Q-34).
 *     부여돼 있던 칸만 **`해지됨`**으로 적고, 비어 있던 칸은 **비운 채로 둔다** —
 *     `해지됨`을 일괄로 적으면 "미부여"와 "해지됨"이 같아진다 (Q-23).
 * @param {Object<string, Object<string, *>>} blocks 재직자 명부에서 읽은 값
 * @returns {{blocks: Object, cellCount: number}} 바꾼 값과 칸 수
 */
function svc_mapBlocksForLeftRoster_(blocks) {
  var out = {};
  var cellCount = 0;

  for (var groupName in blocks) {
    if (!Object.prototype.hasOwnProperty.call(blocks, groupName)) continue;
    var headers = blocks[groupName];

    for (var headerName in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, headerName)) continue;

      var value = headers[headerName];
      var target = headerName;

      if (
        headerName === MEMBER_LICENSE_ACTIVE_HEADER ||
        headerName === MEMBER_LICENSE_LEFT_HEADER
      ) {
        target = MEMBER_LICENSE_LEFT_HEADER;
        value = lib_parseLicenseState(value) === 'granted' ? MEMBER_LICENSE_REVOKED_VALUE : '';
      }

      if (!out[groupName]) out[groupName] = {};
      out[groupName][target] = value;
      cellCount++;
    }
  }

  return { blocks: out, cellCount: cellCount };
}
