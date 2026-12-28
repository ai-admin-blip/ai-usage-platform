/**
 * ===================================================================
 * 명부 좌석 집계 — "그 달에 누가 좌석을 가졌나"
 * ===================================================================
 *
 * `prepaid-seat-service.gs`와 **축이 다르다.** 저쪽은 "얼마가 왜 나가나"이고
 * 여기는 "몇 자리가 나갔나"다. 금액 규칙(좌석 단가 폴백·`무제한` 제외·미할당
 * 계상)이 **인원수를 조용히 바꾸면 안 되기** 때문에 파일을 나눈다 — 실제로
 * 그 규칙들 때문에 좌석이 빠진 적이 있다 (Q-61).
 *
 * 다만 **월 판정은 공유한다** (`svc_seatStartMonth_`). "그 달에 좌석이 있었나"는
 * 한 가지 질문이라, 두 군데서 따로 답하면 반드시 한쪽을 빼뜨린다 (Q-67).
 */

/**
 * 그 달 **명부 기준** 구독별 좌석을 읽는다 — 수와 **누가 가졌는지**를 함께 준다.
 *
 * 왜 집계 탭이 아니라 명부인가 (2026-12-22): `_집계_개인월별`에는 **후결제 구독의
 * 좌석 행이 없다.** 선결제만 좌석 행을 만들기 때문에(`svc_addPrepaidSeatPeople`),
 * Claude Enterprise는 **그달 실제로 쓴 사람**만 보유 인원으로 잡혔다 —
 * 라이선스는 있는데 안 쓴 사람이 통째로 빠져 명부 399명이 333명으로 보였다.
 *
 * 좌석이 있다고 보는 기준은 `repo_buildSeats_`가 만든 좌석 그대로다
 * (명부의 `한도`·`라이센스부여`·`계정이메일` 중 하나라도 채워진 블록).
 * **금액을 보지 않는다** — 단가를 모르는 좌석도 자리는 차지한다.
 *
 * 계약 시작월을 **못 찾아도 세는** 이유: 비용은 모르면 계상하지 않는 것이 맞지만
 * (Q-21 — 임의로 깔면 없는 비용이 생긴다), 인원은 모른다고 0으로 접으면
 * **사람이 사라진다.** `null`은 0이 아니다 (§9.8).
 *
 * **누가 가졌는지도 함께 주는 이유** (2026-12-28, Q-105): 도입률의 분자(그 달 실제로
 * 쓴 사람)가 **로우데이터**에서 오는데 분모는 여기서 온다. 두 집합이 다르면 —
 * 퇴사자나 명부에 없는 자회사 사람이 로우데이터에만 있으면 — **도입률이 100%를
 * 넘는다.** 분자를 이 집합으로 걸러야 「배정 좌석 중 몇 %가 쓰였나」가 성립한다.
 * @param {string} month `YYYY-MM`
 * @param {Object} context `svc_buildRollupContext_()` 결과 (`employees`를 쓴다)
 * @param {Object} summary `repo_readSummary()` 결과 (계약 시작월)
 * @returns {{counts: Object<string, number>, holders: Object<string, Object<string, boolean>>}}
 *   `counts`는 좌석 수(공유 계정은 계정 단위로 접힌다), `holders`는 구독키 → 사내이메일 집합.
 *   그 달 좌석이 없는 구독은 키가 없다
 * @throws {Error} 월 형식이 `YYYY-MM`이 아닐 때
 */
function svc_readRosterSeats(month, context, summary) {
  var target = lib_normalizeMonth(month) || '';
  if (target === '') throw new Error('월은 YYYY-MM 형식이어야 합니다: ' + month);

  // 구독마다 계약 시작월을 한 번만 찾는다. 사람마다 찾으면 `요약` 탭을 480번 훑는다.
  var contractMonths = {};
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    contractMonths[SUBSCRIPTIONS[i].key] = svc_findContractStartMonth(
      SUBSCRIPTIONS[i],
      summary,
    ).month;
  }

  var counts = {};
  /*
    구독키 → 그 좌석을 가진 **사내이메일** 집합. 도입률의 분자를 거르는 데 쓴다.
    공유 계정은 접지 않고 **공유자 전원**을 담는다 — 수를 세는 쪽(`counts`)과 달리
    여기는 "이 사람이 그 좌석을 가졌나"를 묻는 자리라 접으면 나머지가 남이 된다.
  */
  var holders = {};
  // 공유 계정은 좌석의 단위가 **사람이 아니라 계정**이다 (Q-30).
  // 사람 단위로 세면 ChatGPT Enterprise가 48석이 아니라 152석이 된다.
  var seenAccounts = {};
  var emails = Object.keys(context.employees);

  for (var e = 0; e < emails.length; e++) {
    var employee = context.employees[emails[e]];

    for (var s = 0; s < employee.seats.length; s++) {
      var seat = employee.seats[s];
      var key = seat.subscriptionKey;

      /*
        **좌석을 가지기 전인 달은 세지 않는다.** 명부는 지금 이 순간의 스냅샷이라
        이 검사를 빼면 10월 입사자가 7월에도 좌석을 가졌던 것으로 잡힌다 (Q-28·Q-29).
        계약월을 못 찾으면 `''`이고, 어떤 달도 `''`보다 크므로 하한선이 없는 것과 같다.
      */
      var start = svc_seatStartMonth_(
        contractMonths[key] || '',
        employee.joinedMonth,
        seat.grantedMonth,
      );
      if (target < start) continue;

      /*
        **접기 전에** 담는다. 공유 계정은 아래에서 계정 단위로 접히는데, 거기서
        담으면 같은 계정을 쓰는 둘째 사람부터 좌석이 없는 것으로 읽힌다.
      */
      if (!holders[key]) holders[key] = {};
      holders[key][employee.email] = true;

      var sub = config_findSubscription(key);
      if (sub && sub.isSharedAccount) {
        /*
          키를 `svc_collectSharedSeat_`과 **같은 모양**(구독키 + 계정이메일)으로 만든다.
          좌석 요금이 세는 자리와 인원이 세는 자리가 다르면 **같은 계정이 한쪽에서는
          1석, 다른 쪽에서는 3석**이 되어 좌석당 단가가 설명되지 않는다.
        */
        var accountKey = key + ROLLUP_KEY_SEPARATOR + lib_normalizeEmail(seat.accountEmail);
        if (seenAccounts[accountKey]) continue;
        seenAccounts[accountKey] = true;
      }

      counts[key] = (counts[key] || 0) + 1;
    }
  }

  return { counts: counts, holders: holders };
}

/**
 * 그 달 **배정 좌석을 어디서 가져올지** 고른다 (Q-107).
 *
 * 당월이면 제공사 API 실측(`API연동`의 `할당시트수`, 매일 08:50 동기화)을 쓴다.
 * 콘솔이 보여주는 수는 **멤버 + 수락 대기 중인 초대**라(Q-38) 명부로는 셀 수 없고,
 * 잔여 좌석이 콘솔과 어긋나면 **빈 좌석이 없는데 초대를 보내 400을 본다** (Q-39).
 *
 * 과거 달에 실측을 쓰지 않는 이유: 그 칸은 **현재 값 하나**라 10월을 골라도 12월
 * 숫자가 나온다 (Q-98). 월별로 맞는 유일한 기록은 명부다.
 *
 * 실측이 `null`인 구독(선결제 6종 — `API연동`에 할당 항목이 없다)은 당월에도
 * 명부로 센다. API가 없어 명부가 유일한 기록이다 (Q-95).
 *
 * 함수로 빼 둔 이유: 이 **한 줄이 숫자의 성격을 가른다.** 호출부 안에 묻어 두면
 * 경계(당월/전월, 실측 없음)를 테스트로 잠글 수 없다 — Q-96에서 폴백이 살아 있는
 * 채로 테스트를 통과한 적이 있다.
 * @param {string} month 조회 월 (`YYYY-MM`)
 * @param {string} currentMonth 오늘이 속한 월 (`YYYY-MM`, KST)
 * @param {number|null} apiAssigned 제공사 실측 좌석 수. 항목이 없으면 null
 * @param {number} rosterSeatCount 그 달 명부 좌석 수
 * @returns {{assigned: number, source: string}} 쓸 값과 출처 (`api` 또는 `roster`)
 */
function svc_pickSeatAssigned(month, currentMonth, apiAssigned, rosterSeatCount) {
  if (month === currentMonth && apiAssigned !== null && apiAssigned !== undefined) {
    return { assigned: apiAssigned, source: 'api' };
  }
  return { assigned: rosterSeatCount, source: 'roster' };
}
