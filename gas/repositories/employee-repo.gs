/**
 * ===================================================================
 * 명부 저장소 — `AI사용자_명부` / `AI퇴사자_명부`
 * ===================================================================
 * 서비스 레이어가 **탭 이름도 열 위치도 모르게** 하는 것이 이 파일의 목적이다.
 * 반환값은 전부 도메인 객체이며, 열이 추가·이동돼도 여기만 영향을 받는다.
 */

/** 명부의 조직 정보 열 이름. */
var MEMBER_ORG_HEADERS = {
  COMPANY: '소속법인',
  BUSINESS_UNIT: '사업부',
  DIVISION: '본부',
  DEPARTMENT: '부서',
  JOB_ROLE: '직무',
  NAME: '성명',
  POSITION: '직책',
  EMAIL: '사내이메일',
  EMPLOYMENT_TYPE: '고용형태',
  JOINED_AT: '입사일',
  LEFT_AT: '퇴사일',
};

/**
 * 구독 그룹 안의 **좌석 부여월** 열 이름 (Q-29).
 *
 * 모든 그룹에 있지는 않다. 없으면 계약 시작월·입사월로 폴백하므로, 시트에서 필요한
 * 그룹에만 열을 더하면 코드를 고치지 않아도 된다 (현재는 Claude Team·ChatGPT Business).
 */
var MEMBER_SEAT_GRANTED_HEADER = '부여월';

/**
 * 라이선스 칸의 헤더 이름 — **두 명부가 다르다** (Q-23).
 *
 * 재직자는 체크박스(`TRUE`)라 오타가 안 나고, 퇴사자는 `해지됨` 텍스트라
 * **「미부여」와 「해지됨」이 구분된다.** `FALSE`로 통일하면 둘이 같아진다.
 */
var MEMBER_LICENSE_ACTIVE_HEADER = '라이센스부여';
/** 퇴사자 명부의 라이선스 칸 헤더. */
var MEMBER_LICENSE_LEFT_HEADER = '라이센스상태';
/**
 * 퇴사자 명부에 적는 해지 표기.
 *
 * `TRUE`를 그대로 옮기면 `lib_parseLicenseState`가 **부여됨**으로 읽어
 * 해지된 좌석이 살아 있는 것으로 보인다 (Q-34).
 */
var MEMBER_LICENSE_REVOKED_VALUE = '해지됨';

/** 명부 1행의 그룹 헤더 이름 (탭마다 다르다). */
var MEMBER_BASE_GROUPS = ['재직자명부', '퇴사자명부'];
/** 입퇴사 정보 그룹 헤더 이름. */
var MEMBER_HR_GROUP = '입퇴사 리스트 공유';

/**
 * 명부 한 탭을 읽어 도메인 객체 배열로 돌려준다.
 *
 * 헤더 행이 2행인 이유: 1행은 구독별 병합 그룹 헤더다 (`docs/04-sheet-spec.md` §2).
 * 같은 `한도`·`라이센스부여` 헤더가 구독마다 반복되므로, 열은 반드시
 * **그룹 + 헤더** 조합으로 찾아야 한다.
 * @param {string} sheetName 명부 탭 이름
 * @param {boolean} isActive 재직자 명부면 true
 * @returns {Object[]} 정규화된 임직원 레코드 배열
 */
function repo_readMemberSheet(sheetName, isActive) {
  var values = io_readAll(sheetName);
  if (values.length < 3) return [];

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var baseGroup = repo_findBaseGroup_(grouped);
  if (!baseGroup) {
    throw new Error(sheetName + ': 명부 기본 그룹(재직자명부/퇴사자명부)을 찾을 수 없습니다.');
  }

  var records = [];
  for (var row = 2; row < values.length; row++) {
    var record = repo_buildMemberRecord_(values[row], grouped, baseGroup, isActive);
    if (record) records.push(record);
  }
  return records;
}

/**
 * 그룹 맵에서 명부 기본 그룹 이름을 찾는다.
 * 탭마다 `재직자명부`/`퇴사자명부`로 다르므로 둘 다 받아들인다.
 * @param {Object} grouped 그룹별 헤더 인덱스
 * @returns {string|null} 찾은 그룹 이름 또는 null
 */
function repo_findBaseGroup_(grouped) {
  for (var i = 0; i < MEMBER_BASE_GROUPS.length; i++) {
    if (grouped[MEMBER_BASE_GROUPS[i]]) return MEMBER_BASE_GROUPS[i];
  }
  return null;
}

/**
 * 명부 한 행을 도메인 객체로 변환한다.
 * @param {Array<*>} row 행 값 배열
 * @param {Object} grouped 그룹별 헤더 인덱스
 * @param {string} baseGroup 명부 기본 그룹 이름
 * @param {boolean} isActive 재직 여부
 * @returns {Object|null} 임직원 레코드. 이메일이 없으면 null
 */
function repo_buildMemberRecord_(row, grouped, baseGroup, isActive) {
  var base = grouped[baseGroup];
  var email = lib_normalizeEmail(io_cell(row, base[MEMBER_ORG_HEADERS.EMAIL]));
  if (email === '') return null; // 빈 행 또는 이메일 미기재 행은 집계 대상이 아니다

  var hr = grouped[MEMBER_HR_GROUP] || {};

  return {
    email: email,
    name: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.NAME]), email),
    position: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.POSITION]), '-'),
    jobRole: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.JOB_ROLE]), '-'),
    org: {
      company: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.COMPANY]), '미지정'),
      businessUnit: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.BUSINESS_UNIT]), ''),
      division: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.DIVISION]), ''),
      department: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.DEPARTMENT]), ''),
      /*
        본부 해석의 **세 번째 단서**다. `org` 안에 두는 이유는
        `repo_resolveDivision(org, ...)`가 `org`만 받기 때문이다 — 바깥에 두면
        호출처마다 따로 넘겨야 하고, 한 군데라도 빌뜨리면 그 경로만 조용히 미지정이 된다.
      */
      jobRole: lib_cleanText(io_cell(row, base[MEMBER_ORG_HEADERS.JOB_ROLE]), ''),
    },
    employmentType: lib_cleanText(io_cell(row, hr[MEMBER_ORG_HEADERS.EMPLOYMENT_TYPE]), '-'),
    /*
      입사월 (`YYYY-MM`). 없으면 null = "모름"이다.

      왜 필요한가: 명부는 **지금 이 순간의 스냅샷**이라, 그대로 월별 좌석을 계상하면
      10월 입사자도 7월 좌석 요금에 잡힌다. 입사월 이후인 달만 세야 과거 달 금액이 맞는다.
      모를 때 좌석을 빼지 않는 이유: 빈 칸 하나가 **돈을 조용히 지운다.** 돈은 실제로
      나갔을 가능성이 높으므로 남기고, 사람이 명부를 채우는 쪽이 맞다.
    */
    joinedMonth: lib_normalizeMonth(io_cell(row, hr[MEMBER_ORG_HEADERS.JOINED_AT])),
    /*
      퇴사일 (표시용 문자열). 퇴사자 명부에만 있고 재직자 명부에는 열이 없어 빈 문자열이 된다.

      월(`YYYY-MM`)이 아니라 **날짜까지** 두는 이유: 화면에 "언제 퇴사했는지"를 날짜까지
      보여줘야 관리자가 해지해도 되는 사람인지 판단한다. 월로 접으면 그달 말 퇴사자와
      그달 초 퇴사자가 같아 보인다.

      ⚠️ 전에는 `lib_cleanText`였다. 그러면 날짜 서식이 걸린 셀이 **Date로 들어와
      `String()`을 거치면서** `Thu Dec 31 2026 00:00:00 GMT+0900 (한국 표준시)`로
      굳었다 — 라이선스·명부 정리 화면에 그대로 찍혔다. 여기서 굳고 나면 뒤에서는
      되돌릴 수 없다(그 글자에는 `YYYY-MM-DD` 꼴이 없어 다시 파싱되지 않는다).
      **정규화는 Date가 아직 Date인 이 자리에서 해야 한다.**
      읽지 못한 값은 `lib_dateText`가 원문 그대로 둔다 — `2026년 말`처럼 적힌 칸을
      지우면 "퇴사일이 비어 있다"와 구분되지 않는다 (§9.8).
    */
    leftDate: lib_dateText(io_cell(row, hr[MEMBER_ORG_HEADERS.LEFT_AT])),
    isActive: isActive,
    seats: repo_buildSeats_(row, grouped, email),
  };
}

/**
 * 한 행에서 구독별 좌석 정보를 뽑는다.
 *
 * 레지스트리의 `memberGroup`으로 그룹을 찾기 때문에, 명부에 구독 열이 추가·이동돼도
 * `gas/config/subscriptions.gs`만 고치면 된다.
 * 한도와 라이선스가 모두 비어 있는 구독은 **좌석 자체가 없는 것**으로 보고 건너뛴다.
 * @param {Array<*>} row 행 값 배열
 * @param {Object} grouped 그룹별 헤더 인덱스
 * @param {string} fallbackEmail 계정이메일 열이 없는 구독에서 쓸 사내이메일
 * @returns {Object[]} 좌석 배열
 */
function repo_buildSeats_(row, grouped, fallbackEmail) {
  var seats = [];

  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    var sub = SUBSCRIPTIONS[i];
    var group = grouped[sub.memberGroup];
    if (!group) continue; // 이 탭에 해당 구독 열 그룹이 없음

    var limit = lib_parseSpendLimit(io_cell(row, group['한도']));
    var licenseState = lib_parseLicenseState(
      io_cell(
        row,
        group[MEMBER_LICENSE_LEFT_HEADER] !== undefined
          ? group[MEMBER_LICENSE_LEFT_HEADER]
          : group[MEMBER_LICENSE_ACTIVE_HEADER],
      ),
    );

    var accountEmail = fallbackEmail;
    var hasAccountEmail = false;
    if (sub.hasAccountEmailColumn) {
      var emailCol =
        group['그룹계정 이메일'] !== undefined ? group['그룹계정 이메일'] : group['계정이메일'];
      var raw = lib_normalizeEmail(io_cell(row, emailCol));
      if (raw !== '') {
        accountEmail = raw;
        hasAccountEmail = true;
      }
    }

    /*
      빈 칸을 건너뛰되 **계정이메일도 근거로 쓴다** (2026-12-07).
      전에는 한도·라이선스가 둘 다 비면 좌석을 만들지 않았는데, 그러면
      **그룹계정 이메일만 적혀 있는 행이 통째로 버려진다.** 그 계정으로 들어오는
      사용량은 주인을 찾지 못해 전부 `(명부 없음)`으로 뜨고 어느 본부에도 안 붙는다.
      계정을 적어 둔 것 자체가 "이 사람이 이 구독을 쓴다"는 기록이다.
    */
    if (limit.kind === 'unassigned' && licenseState === 'none' && !hasAccountEmail) continue;

    seats.push({
      subscriptionKey: sub.key,
      accountEmail: accountEmail,
      limit: limit,
      licenseState: licenseState,
      /*
        좌석 부여월 (`YYYY-MM`). 열이 없거나 비면 null이다.

        왜 구독 그룹마다 따로 읽는가: 한 사람이 구독을 **옮길** 수 있다. Claude Enterprise를
        쓰다 12월에 Team으로 옮기면 Team 좌석은 12월부터인데, 명부는 지금 상태만 담고 있어
        이 값이 없으면 계약 시작월(7월)부터 요금이 잡힌다.
      */
      grantedMonth: lib_normalizeMonth(io_cell(row, group[MEMBER_SEAT_GRANTED_HEADER])),
    });
  }

  return seats;
}

/**
 * 재직자 명부를 읽는다.
 * @returns {Object[]} 재직자 레코드 배열
 */
function repo_listActiveEmployees() {
  return repo_readMemberSheet(SHEET_NAMES.ACTIVE_MEMBERS, true);
}

/**
 * 퇴사자 명부를 읽는다.
 * @returns {Object[]} 퇴사자 레코드 배열
 */
function repo_listLeftEmployees() {
  return repo_readMemberSheet(SHEET_NAMES.LEFT_MEMBERS, false);
}

/**
 * 재직자 명부를 이메일 → 레코드 맵으로 돌려준다.
 * 사용량 집계에서 이메일로 조직을 찾을 때 쓴다.
 * @returns {Object<string, Object>} 이메일 → 레코드
 */
function repo_buildActiveEmployeeMap() {
  var list = repo_listActiveEmployees();
  var map = {};
  for (var i = 0; i < list.length; i++) map[list[i].email] = list[i];
  return map;
}

/**
 * 재직자 **이메일만** 모아 돌려준다.
 *
 * `repo_buildActiveEmployeeMap()`과 나눠 둔 이유: 그쪽은 480행 각각에 대해
 * **구독 8개의 좌석·한도·라이선스를 전부 조립한다.** "이 사람이 재직중인가"만
 * 물으려고 그 전부를 만드는 것은 조회마다 더해지는 비용이다 — 드릴다운이 그렇게
 * 부르고 있었고, 화면을 열 때마다 그 비용을 치렀다.
 * @returns {Object<string, boolean>} 사내이메일 → true
 */
function repo_listActiveEmails() {
  var values = io_readAll(SHEET_NAMES.ACTIVE_MEMBERS);
  if (values.length < 3) return {};

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var base = repo_findBaseGroup_(grouped);
  if (!base || base[MEMBER_ORG_HEADERS.EMAIL] === undefined) return {};

  var emails = {};
  for (var row = 2; row < values.length; row++) {
    var email = lib_normalizeEmail(io_cell(values[row], base[MEMBER_ORG_HEADERS.EMAIL]));
    if (email !== '') emails[email] = true;
  }
  return emails;
}

/**
 * 같은 구독의 등급 열이 동시에 채워진 행을 찾는다 (중복 집계 방지 검증).
 *
 * 한 사람이 Team Premium과 Standard를 동시에 가질 수 없다는 전제를 데이터가 지키는지 확인한다.
 * 지키지 않으면 좌석 수와 비용이 이중 계상된다.
 * @param {Object[]} employees 임직원 레코드 배열
 * @returns {Object[]} `{email, subscriptionKeys}` 형태의 위반 목록
 */
function repo_findTierConflicts(employees) {
  var conflicts = [];

  for (var i = 0; i < employees.length; i++) {
    var seatsBySheet = {};
    var seats = employees[i].seats;

    for (var j = 0; j < seats.length; j++) {
      var sub = config_findSubscription(seats[j].subscriptionKey);
      if (!sub || sub.tier === PLAN_TIER.NONE) continue;
      if (!seatsBySheet[sub.usageSheet]) seatsBySheet[sub.usageSheet] = [];
      seatsBySheet[sub.usageSheet].push(sub.key);
    }

    Object.keys(seatsBySheet).forEach(function (sheetName) {
      if (seatsBySheet[sheetName].length > 1) {
        conflicts.push({ email: employees[i].email, subscriptionKeys: seatsBySheet[sheetName] });
      }
    });
  }

  return conflicts;
}

/**
 * 명부 탭에서 **이메일 → 행 번호** 색인을 만든다.
 *
 * `repo_readMemberSheet`과 따로 두는 이유: 그쪽은 도메인 객체만 돌려주고 행 번호를 버린다.
 * 행을 지우거나 고치려면 번호가 필요한데, 도메인 객체에 시트 좌표를 섞으면 서비스
 * 레이어가 탭 구조를 알게 된다 (CLAUDE.md §3 배치 규칙).
 *
 * 한 이메일에 행이 여럿일 수 있어 **배열**로 담는다 — 중복 입력이 실제로 일어난다.
 * @param {string} sheetName 명부 탭 이름
 * @returns {Object<string, number[]>} 사내이메일 → 행 번호(1부터) 배열
 */
function repo_indexMemberRows(sheetName) {
  var values = io_readAll(sheetName);
  if (values.length < 3) return {};

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var baseGroup = repo_findBaseGroup_(grouped);
  if (!baseGroup) {
    throw new Error(sheetName + ': 명부 기본 그룹(재직자명부/퇴사자명부)을 찾을 수 없습니다.');
  }
  var emailCol = grouped[baseGroup][MEMBER_ORG_HEADERS.EMAIL];

  var index = {};
  for (var row = 2; row < values.length; row++) {
    var email = lib_normalizeEmail(io_cell(values[row], emailCol));
    if (email === '') continue;
    if (!index[email]) index[email] = [];
    // 시트 행 번호는 1부터이므로 배열 인덱스 + 1이다.
    index[email].push(row + 1);
  }
  return index;
}

/**
 * 명부의 **사내이메일 → 성명** 색인을 만든다.
 *
 * `repo_indexMemberRows`와 나눠 둔 이유: 그쪽은 행 번호 배열을 돌려주는데, 반환
 * 모양을 바꾸면 이미 그걸 쓰는 한도 동기화(`svc_syncLimits`)가 조용히 깨진다.
 * `io_readAll`이 한 실행 안에서 탭을 한 번만 읽으므로(§9.8) 따로 불러도 비용이 없다.
 *
 * `repo_listActiveEmployees()`를 쓰지 않는 이유: 그것은 480행 각각에 대해 구독 8개의
 * 좌석·한도·라이선스를 전부 조립한다. 이름 하나를 얻으려고 치를 비용이 아니다.
 * @param {string} sheetName 명부 탭 이름
 * @returns {Object<string, string>} 사내이메일 → 성명
 * @throws {Error} 명부 기본 그룹을 찾지 못한 경우
 */
function repo_indexMemberNames(sheetName) {
  var values = io_readAll(sheetName);
  if (values.length < 3) return {};

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var baseGroup = repo_findBaseGroup_(grouped);
  if (!baseGroup) {
    throw new Error(sheetName + ': 명부 기본 그룹(재직자명부/퇴사자명부)을 찾을 수 없습니다.');
  }
  var emailCol = grouped[baseGroup][MEMBER_ORG_HEADERS.EMAIL];
  var nameCol = grouped[baseGroup][MEMBER_ORG_HEADERS.NAME];

  var names = {};
  for (var row = 2; row < values.length; row++) {
    var email = lib_normalizeEmail(io_cell(values[row], emailCol));
    if (email === '') continue;
    // 같은 이메일이 여러 행이면 **먼저 나온 이름**을 쓴다. 결정적이어야 비교가 흔들리지 않는다.
    if (names[email] === undefined) names[email] = lib_cleanText(io_cell(values[row], nameCol));
  }
  return names;
}

/**
 * 명부의 **이메일 → 이름·직급** 목록을 만든다. 구독 열은 읽지 않는다.
 *
 * `repo_listActiveEmployees()`를 쓰지 않는 이유: 그것은 480행 각각에 대해 구독 8개의
 * 좌석·한도·라이선스를 전부 조립한다. 여기서 필요한 것은 **이름 하나**뿐이라
 * 조회마다 그 비용을 치를 이유가 없다 — 2026-12-09에 드릴다운에서 뺐던 바로 그 비용이다.
 *
 * `repo_indexMemberNames`와도 나눈다: 그쪽은 `이메일 → 이름` **문자열 맵**이라
 * 아이디 색인(`svc_buildLocalPartIndex_`)을 만들 수 없고 직급도 없다. 반환 모양을
 * 바꾸면 그걸 쓰는 명부 정리가 조용히 깨진다 (Q-83).
 * @param {string} sheetName 명부 탭 이름
 * @returns {Array<{email: string, name: string, position: string}>} 이메일이 있는 행만
 * @throws {Error} 명부 기본 그룹을 찾지 못한 경우
 */
function repo_listMemberIdentities(sheetName) {
  var values = io_readAll(sheetName);
  if (values.length < 3) return [];

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var baseGroup = repo_findBaseGroup_(grouped);
  if (!baseGroup) {
    throw new Error(sheetName + ': 명부 기본 그룹(재직자명부/퇴사자명부)을 찾을 수 없습니다.');
  }
  var base = grouped[baseGroup];

  var seen = {};
  var rows = [];
  for (var row = 2; row < values.length; row++) {
    var email = lib_normalizeEmail(io_cell(values[row], base[MEMBER_ORG_HEADERS.EMAIL]));
    if (email === '') continue;
    // 같은 이메일이 여러 행이면 **먼저 나온 행**을 쓴다. 결정적이어야 화면이 흔들리지 않는다.
    if (seen[email]) continue;
    seen[email] = true;
    rows.push({
      email: email,
      // 이름이 비면 이메일로 둔다 — `repo_buildMemberRecord_`와 같은 규칙이다.
      name: lib_cleanText(io_cell(values[row], base[MEMBER_ORG_HEADERS.NAME]), email),
      position: lib_cleanText(io_cell(values[row], base[MEMBER_ORG_HEADERS.POSITION]), '-'),
    });
  }
  return rows;
}

/**
 * 재직자 명부에서 행들을 지운다. **되돌릴 수 없다.**
 *
 * 호출 전에 `svc_findResignedInActive()`로 무엇이 지워질지 확인하고, 감사 로그를 남긴다
 * (CLAUDE.md §5.4 — 파괴적 액션은 확인 단계 + 감사 로그 없이 실행하지 않는다).
 * @param {number[]} rowNumbers 지울 행 번호
 * @returns {{deleted: number, blocks: number}} 지운 행 수
 */
function repo_deleteActiveMemberRows(rowNumbers) {
  return io_deleteRows(SHEET_NAMES.ACTIVE_MEMBERS, rowNumbers);
}

/**
 * 명부의 특정 구독 열 하나에 값을 써 넣는다 (`한도`·`라이센스부여` 등).
 *
 * 열 전체를 한 번에 읽고 한 번에 쓰는 이유: 바뀐 칸만 개별로 쓰면 호출이 행 수만큼 늘어
 * 6분 제한에 닿는다 (CLAUDE.md 2절 제약 6). 첫 동기화는 300칸 넘게 고친다.
 *
 * ⚠️ 열 전체를 되쓰므로 **실행 중 사람이 같은 열을 고치면 덮어쓴다.** 트리거는 새벽에
 * 돌기 때문에 겹칠 일이 드물지만, 낮에 수동으로 부를 때는 그 점을 알고 불러야 한다.
 * @param {string} subscriptionKey 구독 레지스트리 키 (명부 열 그룹을 찾는 데 쓴다)
 * @param {string} headerName 2행 헤더 이름
 * @param {Object<number, *>} valuesByRow 행 번호(1부터) → 써 넣을 값
 * @returns {{written: number, column: number}} 바뀐 칸 수와 열 번호
 * @throws {Error} 구독·그룹·그 열을 찾지 못한 경우
 */
function repo_writeMemberColumn(subscriptionKey, headerName, valuesByRow) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub) throw new Error('레지스트리에 없는 구독입니다: ' + subscriptionKey);

  var sheet = ss_getSheet(SHEET_NAMES.ACTIVE_MEMBERS);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  if (lastRow < 3) return { written: 0, column: 0 };

  var headerRows = sheet.getRange(1, 1, 2, lastCol).getValues();
  var grouped = io_buildGroupedHeaderIndex(headerRows[0], headerRows[1]);
  var group = grouped[sub.memberGroup];
  if (!group) {
    throw new Error(
      '명부에서 그룹 `' + sub.memberGroup + '`를 찾을 수 없습니다. 1행 병합 헤더를 확인하세요.',
    );
  }
  var colIndex = group[headerName];
  if (colIndex === undefined) {
    throw new Error('그룹 `' + sub.memberGroup + '` 안에 `' + headerName + '` 열이 없습니다.');
  }

  // 시트 열 번호는 1부터, 헤더 색인은 0부터다.
  var column = colIndex + 1;
  var bodyRows = lastRow - 2;
  var range = sheet.getRange(3, column, bodyRows, 1);
  var current = range.getValues();

  var written = 0;
  var rowNumbers = Object.keys(valuesByRow);
  for (var i = 0; i < rowNumbers.length; i++) {
    var rowNumber = Number(rowNumbers[i]);
    var offset = rowNumber - 3;
    if (offset < 0 || offset >= bodyRows) continue; // 범위 밖은 건드리지 않는다
    current[offset][0] = valuesByRow[rowNumbers[i]];
    written++;
  }

  if (written > 0) range.setValues(current);
  io_forgetCache();
  return { written: written, column: column };
}

/**
 * 명부 한 행에서 **구독 블록 전체**를 그룹·헤더 이름으로 읽는다.
 *
 * 기본 그룹(`재직자명부`/`퇴사자명부`)과 `입퇴사 리스트 공유`는 **뺀다.** 조직·고용
 * 정보는 양쪽 명부가 각자의 값을 가지고 있어야 하고, 특히 퇴사일·마지막근무일은
 * 재직자 명부에 아예 없다. 그 둘을 덮으면 **사람이 적어 둔 퇴사일이 지워진다.**
 *
 * 열 위치가 아니라 이름으로 읽는 이유: 두 명부의 열 구성이 이미 다르다
 * (`부여월`이 재직자 쪽에만 있고, `비고`·`특이사항`도 한쪽에만 있을 수 있다).
 * 위치로 옮기면 **한 칸부터 전부 밀려** 한도 값이 라이선스 칸에 들어간다.
 * @param {string} sheetName 명부 탭 이름
 * @param {number} rowNumber 시트 행 번호 (1부터)
 * @returns {Object<string, Object<string, *>>} 그룹 → (헤더 → 값)
 * @throws {Error} 명부 기본 그룹을 찾지 못한 경우
 */
function repo_readMemberBlocks(sheetName, rowNumber) {
  var values = io_readAll(sheetName);
  if (rowNumber < 3 || rowNumber > values.length) return {};

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var baseGroup = repo_findBaseGroup_(grouped);
  if (!baseGroup) {
    throw new Error(sheetName + ': 명부 기본 그룹(재직자명부/퇴사자명부)을 찾을 수 없습니다.');
  }

  var row = values[rowNumber - 1];
  var blocks = {};

  for (var groupName in grouped) {
    if (!Object.prototype.hasOwnProperty.call(grouped, groupName)) continue;
    if (groupName === baseGroup || groupName === MEMBER_HR_GROUP) continue;

    var headers = grouped[groupName];
    for (var headerName in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, headerName)) continue;
      if (!blocks[groupName]) blocks[groupName] = {};
      blocks[groupName][headerName] = io_cell(row, headers[headerName]);
    }
  }
  return blocks;
}

/**
 * 명부의 여러 행에 값을 써 넣는다. **그룹·헤더 이름으로 칸을 찾는다.**
 *
 * 한 사람당 `setValues` **한 번**으로 쓴다. 칸마다 쓰면 왕복이 칸 수만큼 늘어
 * 6분 제한에 닿는다 (CLAUDE.md §2 제약 6).
 *
 * **통하는 칸이 없으면 조용히 버리지 않고 `unmatched`로 올린다.** 버리면 한도 값이
 * 어디로 갔는지 모른 채 사라진다 — 그게 위치로 옮길 때 나는 사고다.
 *
 * ⚠️ 행 하나를 통째로 되쓰므로 **실행 중 사람이 같은 행을 고치면 덮어쓴다.**
 * 화면에서 누를 때 도는 작업이라 그 점을 알고 불러야 한다.
 * @param {string} sheetName 명부 탭 이름
 * @param {{rowNumber: number, blocks: Object<string, Object<string, *>>}[]} updates 행별 쓸 값
 * @returns {{writtenCells: number, writtenRows: number, unmatched: Object[]}} 결과
 * @throws {Error} 명부 기본 그룹을 찾지 못한 경우
 */
function repo_writeMemberBlocks(sheetName, updates) {
  if (updates.length === 0) return { writtenCells: 0, writtenRows: 0, unmatched: [] };

  var sheet = ss_getSheet(sheetName);
  var values = io_readAll(sheetName);
  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);

  var writtenCells = 0;
  var writtenRows = 0;
  var unmatched = [];

  for (var u = 0; u < updates.length; u++) {
    var rowNumber = updates[u].rowNumber;
    if (rowNumber < 3 || rowNumber > values.length) continue;

    // 스냅샷을 복사해 메모리에서 고친 뒤, 건드린 범위만 되쓴다.
    var row = values[rowNumber - 1].slice();
    var minCol = -1;
    var maxCol = -1;

    var blocks = updates[u].blocks;
    for (var groupName in blocks) {
      if (!Object.prototype.hasOwnProperty.call(blocks, groupName)) continue;
      var headers = blocks[groupName];

      for (var headerName in headers) {
        if (!Object.prototype.hasOwnProperty.call(headers, headerName)) continue;

        var col = grouped[groupName] === undefined ? undefined : grouped[groupName][headerName];
        if (col === undefined) {
          unmatched.push({ rowNumber: rowNumber, group: groupName, header: headerName });
          continue;
        }

        row[col] = headers[headerName];
        if (minCol === -1 || col < minCol) minCol = col;
        if (col > maxCol) maxCol = col;
        writtenCells++;
      }
    }

    if (minCol === -1) continue;
    sheet
      .getRange(rowNumber, minCol + 1, 1, maxCol - minCol + 1)
      .setValues([row.slice(minCol, maxCol + 1)]);
    writtenRows++;
  }

  // 쓰고 나면 반드시 캐시를 버린다 — 안 그러면 같은 실행 안에서 **쓰기 전 값**이 돌아온다.
  io_forgetCache();
  return { writtenCells: writtenCells, writtenRows: writtenRows, unmatched: unmatched };
}
