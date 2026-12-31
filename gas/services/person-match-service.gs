/**
 * ===================================================================
 * 사람 찾기 — 사용량 이메일을 명부의 한 사람으로 되돌린다
 * ===================================================================
 *
 * 전에는 **재직자 명부에서 이메일이 정확히 같은 사람만** 찾았다. 그래서 두 가지가
 * 통째로 `(명부 없음)` · `미지정`으로 떨어졌다:
 *
 * ① **도메인이 바뀐 사람.** 아이디는 그대로인데 `@` 뒤가 달라졌다. 같은 사람인데
 *    사용액이 어느 본부에도 안 붙는다.
 * ② **퇴사자.** 재직자 명부에만 있으니 당연히 못 찾는다. 그 달에 실제로 쓴 금액인데
 *    본부 합계에서 빠져 `미지정`으로 쌓인다.
 *
 * 찾는 순서는 **좁은 것부터**다: 재직자 정확 → 재직자 아이디 → 퇴사자 정확 →
 * 퇴사자 아이디. 넓은 규칙을 먼저 쓰면 정확히 맞는 사람을 두고 엉뚱한 사람에게 붙는다.
 */

/**
 * 이메일에서 `@` 앞 아이디만 꺼낸다.
 * @param {string} email 정규화된 이메일
 * @returns {string} 아이디. `@`가 없으면 빈 문자열
 */
function svc_emailLocalPart_(email) {
  var at = email.indexOf('@');
  return at > 0 ? email.substring(0, at) : '';
}

/**
 * 재직자·퇴사자 명부로 **이메일 해석기**를 만든다.
 *
 * 아이디 색인을 **유일할 때만** 쓰는 이유: 도메인이 다른 동명 아이디가 둘 있으면
 * 어느 쪽인지 데이터가 말해주지 않는다. 그때 한쪽을 고르면 **남의 사용액이 내 본부에
 * 붙는다** — 조용히 틀리느니 못 찾은 것으로 둔다. 몇 건인지는 보고서에 남는다.
 * @param {Object<string, Object>} activeByEmail 재직자 이메일 → 레코드
 * @param {Object[]} resignedList 퇴사자 레코드 배열
 * @returns {Object} 해석기 (`svc_matchPerson_`에 넘긴다)
 */
function svc_buildPersonMatcher(activeByEmail, resignedList) {
  var resignedByEmail = {};
  for (var r = 0; r < resignedList.length; r++) {
    resignedByEmail[resignedList[r].email] = resignedList[r];
  }

  return {
    active: activeByEmail,
    resigned: resignedByEmail,
    activeByLocal: svc_buildLocalPartIndex_(activeByEmail),
    resignedByLocal: svc_buildLocalPartIndex_(resignedByEmail),
    ambiguous: {},
  };
}

/**
 * 이메일 → 레코드 맵에서 **아이디가 유일한 것만** 추려 색인을 만든다.
 * @param {Object<string, Object>} byEmail 이메일 → 레코드
 * @returns {Object<string, Object>} 아이디 → 레코드 (중복된 아이디는 빠진다)
 */
function svc_buildLocalPartIndex_(byEmail) {
  var counts = {};
  var picked = {};
  var emails = Object.keys(byEmail);

  for (var i = 0; i < emails.length; i++) {
    var local = svc_emailLocalPart_(emails[i]);
    if (local === '') continue;
    counts[local] = (counts[local] || 0) + 1;
    picked[local] = byEmail[emails[i]];
  }

  var index = {};
  var locals = Object.keys(picked);
  for (var k = 0; k < locals.length; k++) {
    // 둘 이상이면 가린다. 고르는 순간 남의 사용액이 엉뚱한 본부에 붙는다.
    if (counts[locals[k]] === 1) index[locals[k]] = picked[locals[k]];
  }
  return index;
}

/**
 * 사용량 이메일로 사람을 찾는다.
 *
 * `matchedBy`를 함께 돌려주는 이유: **어떻게 찾았는지**가 진단의 전부다. 아이디로
 * 찾은 건수가 갑자기 늘면 도메인이 바뀐 것이고, 퇴사자로 찾은 건수가 늘면 명부 정리가
 * 밀린 것이다. 그냥 찾았다/못 찾았다만 알면 둘을 구분할 수 없다.
 * @param {Object} matcher `svc_buildPersonMatcher()` 결과
 * @param {string} email 정규화된 사용량 이메일
 * @returns {{employee: Object|null, isResigned: boolean, matchedBy: string}} 찾은 결과
 */
function svc_matchPerson_(matcher, email) {
  if (matcher.active[email]) {
    return { employee: matcher.active[email], isResigned: false, matchedBy: 'email' };
  }

  var local = svc_emailLocalPart_(email);

  // 재직자가 퇴사자보다 먼저다 — 재입사한 사람은 지금 재직 중인 쪽이 맞는 정보다.
  if (local !== '' && matcher.activeByLocal[local]) {
    return { employee: matcher.activeByLocal[local], isResigned: false, matchedBy: 'local' };
  }
  if (matcher.resigned[email]) {
    return { employee: matcher.resigned[email], isResigned: true, matchedBy: 'resigned' };
  }
  if (local !== '' && matcher.resignedByLocal[local]) {
    return {
      employee: matcher.resignedByLocal[local],
      isResigned: true,
      matchedBy: 'resigned-local',
    };
  }

  return { employee: null, isResigned: false, matchedBy: 'none' };
}

/**
 * 퇴사자 이메일 집합을 만든다. 조회 시점에 **행을 가리는 데만** 쓴다.
 *
 * 집계 탭에 열을 더하지 않는 이유: 열을 바꾸면 `debug_upgradeHeaders()`가 본문을
 * 비워 **전체 재집계가 따라붙는다** (§10.2). 퇴사 여부는 명부를 보면 언제든 다시
 * 알 수 있는 값이라 집계에 굳혀 둘 이유가 없다 — 명부가 바뀌면 화면도 바로 따라간다.
 * @returns {Object<string, boolean>} 이메일·아이디 → true
 */
function svc_buildResignedLookup() {
  var list = repo_listLeftEmployees();
  var lookup = { byEmail: {}, byLocal: {} };
  var localCounts = {};

  for (var i = 0; i < list.length; i++) {
    var email = list[i].email;
    if (email === '') continue;
    lookup.byEmail[email] = true;

    var local = svc_emailLocalPart_(email);
    if (local === '') continue;
    localCounts[local] = (localCounts[local] || 0) + 1;
    lookup.byLocal[local] = true;
  }

  // 아이디가 겹치면 가린다 — 같은 아이디의 재직자를 퇴사자로 숨겨 버리면
  // 멀쩡히 쓰고 있는 사람이 화면에서 사라진다.
  var locals = Object.keys(lookup.byLocal);
  for (var k = 0; k < locals.length; k++) {
    if (localCounts[locals[k]] !== 1) delete lookup.byLocal[locals[k]];
  }

  return lookup;
}

/**
 * 그 이메일이 퇴사자인지 본다.
 * @param {Object} lookup `svc_buildResignedLookup()` 결과
 * @param {Object<string, *>} activeByEmail 재직자 이메일 색인 (값은 보지 않고 있는지만 묻는다)
 * @param {string} email 정규화된 이메일
 * @returns {boolean} 퇴사자면 true
 */
function svc_isResignedEmail(lookup, activeByEmail, email) {
  // **재직자가 우선이다.** 같은 사람이 양쪽 명부에 남아 있을 수 있는데(Q-35 정리 전),
  // 그때 숨기면 지금 쓰고 있는 사람이 화면에서 사라진다.
  if (activeByEmail[email]) return false;
  if (lookup.byEmail[email]) return true;

  var local = svc_emailLocalPart_(email);
  return local !== '' && lookup.byLocal[local] === true;
}

/**
 * **이름·직급만** 담은 가벼운 해석기를 만든다 (Q-112).
 *
 * 쓰이는 곳: 집계 탭에 `(명부 없음)`으로 **굳은** 행을 조회 시점에 되살린다.
 * 집계는 그때의 명부를 보고 이름을 박아 넣으므로, 뒤늦게 명부에 추가된 사람은
 * 과거 달에서 영영 `(명부 없음)`으로 남는다.
 *
 * 찾는 순서를 여기서 다시 적지 않고 `svc_buildPersonMatcher`를 그대로 쓰는 이유:
 * **한 가지를 두 군데서 가르면 한쪽을 반드시 빠뜨린다** (Q-67). 집계와 조회가
 * 다른 순서로 찾으면 같은 사람이 화면마다 다른 이름으로 뜬다.
 * @returns {Object} `svc_matchPerson_`에 넘길 해석기
 */
function svc_buildIdentityMatcher() {
  var active = repo_listMemberIdentities(SHEET_NAMES.ACTIVE_MEMBERS);
  var activeByEmail = {};
  for (var i = 0; i < active.length; i++) activeByEmail[active[i].email] = active[i];
  return svc_buildPersonMatcher(activeByEmail, repo_listMemberIdentities(SHEET_NAMES.LEFT_MEMBERS));
}
