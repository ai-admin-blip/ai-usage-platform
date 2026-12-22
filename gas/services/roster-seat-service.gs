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
 * 그 달 **명부 기준** 구독별 좌석 수를 센다.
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
 * @param {string} month `YYYY-MM`
 * @param {Object} context `svc_buildRollupContext_()` 결과 (`employees`를 쓴다)
 * @param {Object} summary `repo_readSummary()` 결과 (계약 시작월)
 * @returns {Object} `{구독키: 좌석수}`. 그 달 좌석이 없는 구독은 키가 없다
 * @throws {Error} 월 형식이 `YYYY-MM`이 아닐 때
 */
function svc_countRosterSeats(month, context, summary) {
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

  return counts;
}
