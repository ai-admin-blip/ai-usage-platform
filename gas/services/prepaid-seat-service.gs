/**
 * ===================================================================
 * 선결제 좌석 집계 — 로우데이터가 없어도 매월 계상한다
 * ===================================================================
 *
 * 왜 필요한가 (2026-12-04 확정):
 * Claude Team·팀민트·ChatGPT Business는 **좌석을 먼저 사두는** 구독이다. 그 달에 많이 써도
 * 적게 써도, 심지어 한 번도 안 써도 **나간 돈은 같다.** 그래서 사용량 탭이 비어 있다고
 * 그 달 비용을 $0으로 두면 실제로 지불한 돈이 대시보드에서 사라진다.
 *
 * 그래서 비용의 출처를 결제 방식으로 가른다 (`BILLING_MODE`):
 *  - 후결제: 사용량 탭의 `total_net_spend_usd`
 *  - 선결제: **명부에 적힌 좌석 요금** (`한도` 열). 로우데이터는 요청수·모델 상세로만 쓴다.
 *
 * 계약 시작월부터 계상하는 이유: 좌석 요금은 계약을 맺은 달부터 나가기 시작한다.
 * 로우데이터가 있는 달부터 세면 계약은 7월인데 9월부터 돈이 나간 것처럼 보인다.
 */

/**
 * 선결제 좌석 요금이 들어앉는 제품·모델 이름.
 *
 * 실제 제품이 아니라 **요금 자체**다. 좌석 요금은 모델별로 쪼개지지 않으므로
 * 모델 축에 억지로 배분하지 않고 이 한 칸에 모은다. 화면은 선결제 탭에서
 * 모델·제품 차트를 요청수로 재므로 이 칸이 차트를 가리지 않는다.
 */
var PREPAID_SEAT_LABEL = '좌석';

/**
 * 계약기간 문자열에서 시작월을 뽑는다.
 *
 * `요약` 탭의 계약기간이 `2026.07.01 ~ 2027.06.30` 같은 **문자열**이라 `new Date()`에
 * 그대로 넣으면 환경에 따라 결과가 달라진다. 그래서 앞쪽 날짜의 숫자만 읽는다.
 * @param {*} raw 시트에서 읽은 계약기간 값
 * @returns {string|null} `YYYY-MM` 또는 null
 * @example
 * svc_parseContractStartMonth('2026.07.01 ~ 2027.06.30'); // '2026-07'
 */
function svc_parseContractStartMonth(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return Utilities.formatDate(raw, 'Asia/Seoul', 'yyyy-MM');
  }

  var text = String(raw === null || raw === undefined ? '' : raw);
  var matched = /(\d{4})\s*[.\-/]\s*(\d{1,2})/.exec(text);
  if (!matched) return null;

  var monthNumber = parseInt(matched[2], 10);
  if (!(monthNumber >= 1 && monthNumber <= 12)) return null;
  return matched[1] + '-' + lib_pad2(monthNumber);
}

/**
 * `요약` 탭에서 구독의 계약 시작월을 찾는다.
 *
 * 열 이름을 **정규화해서** 비교하는 이유: `요약`의 1행 표기가 명부·레지스트리와 미묘하게
 * 다르다(`Claude Team Premium_teammint` ↔ `Claude Team Premium _Teammint` 등). 원문
 * 일치만 보면 표기가 한 글자 달라질 때마다 조용히 못 찾는다.
 * @param {Object} sub 구독 정의
 * @param {Object} summary `repo_readSummary()` 결과
 * @returns {{month: string, label: string}} 시작월(`YYYY-MM`)과 매칭된 열 이름. 못 찾으면 month=''
 */
function svc_findContractStartMonth(sub, summary) {
  var labels = Object.keys(summary || {});
  var wanted = lib_normalizeConfigKey(sub.memberGroup);

  for (var i = 0; i < labels.length; i++) {
    if (lib_normalizeConfigKey(labels[i]) !== wanted) continue;
    var month = svc_parseContractStartMonth(summary[labels[i]]['계약기간']);
    return { month: month || '', label: labels[i] };
  }
  return { month: '', label: '' };
}

/**
 * 그 달에 계상할 선결제 좌석 목록을 만든다.
 *
 * 좌석이 있다고 보는 기준은 명부의 `한도` 또는 `라이센스부여` 중 **하나라도 채워진 것**이다
 * (`repo_buildSeats_`와 같은 기준).
 *
 * 명부 한도가 비어 있으면 `API연동`의 **구독 기본 단가**로 폴백한다. 좌석이 배정된 이상
 * 돈은 나가고 있으므로, 명부 한 칸이 비었다고 그 좌석을 $0으로 두면 **실제 청구액보다
 * 적게 잡힌다.** 개인 한도가 이미 "명부 → `API연동` 기본값" 순서로 풀리고 있어
 * (`svc_resolvePersonLimitUsd_`) 좌석 요금만 다른 규칙을 쓸 이유가 없다.
 * 기본 단가마저 없으면 그때는 `skipped`에 담아 **조용히 빠지지 않게** 한다.
 * **좌석을 가지기 전인 달은 계상하지 않는다.** 시작월 판정은 `svc_seatStartMonth_()`에 있다
 * (계약월·입사월·부여월 중 가장 늦은 달). 명부가 현재 시점의 스냅샷이라 이 검사를 빼면
 * 10월 입사자나 12월에 플랜을 옮긴 사람이 **7월 좌석 요금까지** 잡힌다.
 * @param {string} month `YYYY-MM`
 * @param {Object} context `svc_buildRollupContext_()` 결과
 * @param {Object} summary `repo_readSummary()` 결과
 * @returns {{seats: Object[], skipped: Object[], notStarted: string[], noContract: string[], notHeld: Object[]}} 좌석과 제외 사유
 */
function svc_buildPrepaidSeats(month, context, summary) {
  var prepaid = config_listPrepaidSubscriptions();
  var startMonths = {};
  var notStarted = [];
  var noContract = [];

  for (var i = 0; i < prepaid.length; i++) {
    var found = svc_findContractStartMonth(prepaid[i], summary);
    if (found.month === '') {
      // 계약 시작월을 모르면 **계상하지 않는다.** 임의로 전체 기간에 깔면 있지도 않은
      // 비용이 과거 달에 생긴다. 대신 사유를 남겨 진단에서 보이게 한다.
      noContract.push(prepaid[i].key);
      continue;
    }
    if (month < found.month) {
      notStarted.push(prepaid[i].key);
      continue;
    }
    startMonths[prepaid[i].key] = found.month;
  }

  var seats = [];
  var skipped = [];
  var notHeld = [];
  // 공유 계정은 계정 단위로 접는다. 키는 `구독키 + 계정이메일`.
  var sharedSeats = {};
  var seatConflicts = [];
  var emails = Object.keys(context.employees);

  for (var e = 0; e < emails.length; e++) {
    var employee = context.employees[emails[e]];
    var org = employee.org;
    var division = repo_resolveDivision(org, context.dictionary).division;

    for (var s = 0; s < employee.seats.length; s++) {
      var seat = employee.seats[s];
      if (startMonths[seat.subscriptionKey] === undefined) continue;

      // 그 사람이 **그 좌석을 언제부터 가졌는지**. 이 달이 그 전이면 계상하지 않는다.
      var seatStart = svc_seatStartMonth_(
        startMonths[seat.subscriptionKey],
        employee.joinedMonth,
        seat.grantedMonth,
      );
      if (month < seatStart) {
        notHeld.push({
          email: emails[e],
          subscriptionKey: seat.subscriptionKey,
          startMonth: seatStart,
        });
        continue;
      }

      var seatUsd = svc_resolveSeatUsd_(seat, context.apiConfig);
      if (seatUsd === null) {
        skipped.push({
          email: emails[e],
          subscriptionKey: seat.subscriptionKey,
          reason: seat.limit.kind,
        });
        continue;
      }

      var personSeat = {
        subscriptionKey: seat.subscriptionKey,
        email: emails[e],
        name: employee.name,
        position: employee.position,
        company: org.company,
        division: division,
        department: lib_cleanText(org.department, '미지정'),
        seatUsd: seatUsd,
        /*
          이 좌석이 **왜** 생겼는지. 진단이 그룹짓는 데만 쓴다.
          명부 좌석이 계약보다 많을 때 어느 칸 때문인지 — 라이선스인지,
          한도만 미리 채워 둔 행인지 — 구분할 수 있어야 사람이 고칠 자리를 찾는다.
        */
        licenseState: seat.licenseState,
        limitKind: seat.limit.kind,
      };

      /*
        공유 계정 구독(Q-1)은 **좌석의 단위가 사람이 아니라 계정**이다.
        ChatGPT Enterprise는 그룹계정 48개를 152명이 나눠 쓴다. 사람마다 한 좌석으로 세면
        152석 × $33 = $5,016/월이 되는데 실제 청구는 48석 $1,584다 — **3배가 부풀었다.**
        인원수도 같은 이유로 152명으로 나왔다.

        그래서 계정 단위로 접고, 귀속 대상은 사용량과 **같은 규칙**으로 정한다
        (`svc_resolveAccountOwner` — 혼자 쓰면 그 사람, 여럿이 쓰면 `공용:<계정>`).
        금액과 사용량이 서로 다른 사람에게 붙으면 한 행이 두 행으로 갈라진다.
      */
      var sub = config_findSubscription(seat.subscriptionKey);
      if (sub && sub.isSharedAccount) {
        svc_collectSharedSeat_(sharedSeats, seatConflicts, personSeat, seat, context.accountIndex);
        continue;
      }

      seats.push(personSeat);
    }
  }

  // 계정 단위로 접힌 좌석을 합류시킨다.
  var sharedKeys = Object.keys(sharedSeats);
  for (var k = 0; k < sharedKeys.length; k++) seats.push(sharedSeats[sharedKeys[k]]);

  var unassigned = svc_addUnassignedSeats_(seats, startMonths, context.apiConfig);

  return {
    seats: seats,
    skipped: skipped,
    notStarted: notStarted,
    noContract: noContract,
    notHeld: notHeld,
    seatConflicts: seatConflicts,
    unassigned: unassigned,
  };
}

/** 아무에게도 배정되지 않은 좌석의 가상 사용자 접두사. */
var UNASSIGNED_SEAT_PREFIX = '미할당:';

/** 조직 축에서 미할당 좌석을 가리키는 이름. */
var UNASSIGNED_SEAT_ORG = '미할당';

/**
 * 계약 좌석에서 **명부에 없는 만큼**을 `미할당` 행으로 더한다.
 *
 * 왜 필요한가: 선결제는 **계약한 좌석만큼 돈이 나간다.** 명부만 세면
 * 아무에게도 안 준 좌석이 집계에서 통째로 빠져 대시보드 금액이 청구액보다
 * 적게 나온다 (CLAUDE.md §9.3(4) — 팀민트 스탠다드 5석이 그러했다).
 *
 * 사람에게 붙이지 않고 **따로 드러내는** 이유: 그 돈은 쓴 사람이 없다.
 * 아무에게나 나눠 붙이면 그 사람의 금액이 부풀고, 숨기면 **돈은 나가는데
 * 화면에는 없는** 좌석이 생긴다. `미할당`으로 보여줘야 줄일지 나눠줄지를 정한다.
 *
 * 명부가 계약보다 **많을** 때는 줄이지 않는다 — 지우면 실제 사람의 좌석이
 * 사라진다. 차이는 음수로 보고해 둘 중 어느 쪽이 틀렸는지 사람이 정하게 한다.
 * @param {Object[]} seats 명부 기준 좌석 배열 (직접 추가된다)
 * @param {Object} startMonths 이 달에 계상 대상인 구독
 * @param {Object} apiConfig `API연동` 설정
 * @returns {Object[]} `{subscriptionKey, contracted, roster, diff, seatUsd, usd}` 배열
 */
function svc_addUnassignedSeats_(seats, startMonths, apiConfig) {
  var rosterCount = {};
  for (var i = 0; i < seats.length; i++) {
    rosterCount[seats[i].subscriptionKey] = (rosterCount[seats[i].subscriptionKey] || 0) + 1;
  }

  var report = [];
  var keys = Object.keys(startMonths);

  for (var k = 0; k < keys.length; k++) {
    var key = keys[k];
    var contracted = repo_getSubscriptionSeatTotal(key, apiConfig);
    // 계약 좌석수를 모르면 **만들지 않는다.** 모르는 것을 0으로 접지 않는다.
    if (contracted === null) continue;

    var roster = rosterCount[key] || 0;
    var diff = contracted - roster;
    var seatUsd = repo_getSubscriptionLimitUsd(key, apiConfig);
    // 기본 단가를 모르면 금액을 지어낼 수 없다. 보고만 하고 계상하지 않는다.
    var usd = diff > 0 && seatUsd !== null ? diff * seatUsd : 0;

    /*
      좌석수가 **계약이 아닌** 구독은 차이를 계상하지 않는다 (Q-95). Claude Team·
      ChatGPT Business는 관리자가 콘솔에서 좌석을 언제든 더할 수 있어, 시트의
      좌석수는 사람이 적어 둔 참고값이다. 그걸로 `미할당`을 만들면 **아무도 안 산
      좌석에 돈이 붙는다** — 부여월이 9월인데 7월에 금액이 찍히던 원인이다.

      **보고에서는 빼지 않는다.** 차이가 사라지면 "명부에 안 적힌 좌석"을 찾을
      단서도 같이 사라진다 (Q-66이 막으려던 것). 계상만 하지 않고 드러낸다.
    */
    var subscription = config_findSubscription(key);
    var isContract = !subscription || subscription.seatTotalIsContract !== false;

    report.push({
      subscriptionKey: key,
      contracted: contracted,
      roster: roster,
      diff: diff,
      seatUsd: seatUsd,
      usd: isContract ? usd : 0,
      // 계상했는지. false면 위 `diff`는 **참고값**이고 금액에 들어가지 않았다.
      counted: isContract,
    });

    if (!isContract || diff <= 0 || seatUsd === null) continue;

    seats.push({
      subscriptionKey: key,
      email: UNASSIGNED_SEAT_PREFIX + key,
      // 몇 석인지를 이름에 박는다 — 한 행이 여러 좌석을 담고 있음을 밝힌다.
      name: UNASSIGNED_SEAT_ORG + ' (' + diff + '석)',
      // 한 행이 여러 좌석을 담는다. 세는 쪽이 1로 읽으면 좌석수가 틀린다.
      seatCount: diff,
      position: '-',
      company: UNASSIGNED_SEAT_ORG,
      division: UNASSIGNED_SEAT_ORG,
      department: UNASSIGNED_SEAT_ORG,
      seatUsd: usd,
    });
  }

  return report;
}

/**
 * 공유 계정 좌석을 **계정 단위로** 모은다. 같은 계정이 두 번째로 오면 세지 않는다.
 *
 * 귀속 대상을 `svc_resolveAccountOwner`로 정하는 이유: 사용량도 같은 규칙으로 귀속된다.
 * 좌석 요금만 다른 사람에게 붙이면 한 계정이 **두 행으로 갈라져** 인원수가 부풀고
 * 금액과 요청수가 서로 다른 행에 들어간다.
 *
 * 같은 계정에 서로 다른 금액이 적혀 있으면 **먼저 본 값을 쓰고 충돌을 남긴다.** 합치면
 * 청구에 없는 금액이 되고, 조용히 덮으면 어느 칸이 틀렸는지 사람이 알 수 없다.
 * @param {Object} sharedSeats 계정별 좌석 누적 맵 (수정된다)
 * @param {Object[]} conflicts 금액 충돌 기록 (수정된다)
 * @param {Object} personSeat 사람 기준으로 만든 좌석
 * @param {Object} seat 명부 좌석 (계정이메일을 담고 있다)
 * @param {Object} accountIndex `svc_buildAccountIndex()` 결과
 * @returns {void}
 */
function svc_collectSharedSeat_(sharedSeats, conflicts, personSeat, seat, accountIndex) {
  var accountEmail = lib_normalizeEmail(seat.accountEmail);
  var key = personSeat.subscriptionKey + ROLLUP_KEY_SEPARATOR + accountEmail;

  var existing = sharedSeats[key];
  if (existing) {
    if (existing.seatUsd !== personSeat.seatUsd) {
      conflicts.push({
        subscriptionKey: personSeat.subscriptionKey,
        accountEmail: accountEmail,
        kept: existing.seatUsd,
        found: personSeat.seatUsd,
      });
    }
    return;
  }

  var owner = svc_resolveAccountOwner(accountEmail, accountIndex);
  sharedSeats[key] = {
    subscriptionKey: personSeat.subscriptionKey,
    email: owner.email,
    // 공유 계정이면 사람 이름 대신 계정을 쓴다 — 누구 것인지 데이터에 없다.
    name: owner.isShared ? accountEmail : personSeat.name,
    position: owner.isShared ? '-' : personSeat.position,
    // 색인에 없는 계정은 조직을 모르므로 그 사람의 조직을 그대로 쓴다.
    company: owner.company === undefined ? personSeat.company : owner.company,
    division: owner.division === undefined ? personSeat.division : owner.division,
    department: owner.department === undefined ? personSeat.department : owner.department,
    seatUsd: personSeat.seatUsd,
  };
}

/**
 * 한 사람이 **그 좌석을 가지기 시작한 달**을 정한다. 셋 중 가장 늦은 달이다.
 *
 * 왜 세 값이 필요한가 (2026-12-04, Q-29):
 * 명부는 **지금 이 순간의 스냅샷**이라 좌석을 언제 받았는지가 담겨 있지 않았다. 그래서
 * Claude Enterprise를 쓰다 12월에 Team으로 옮긴 사람이 **7월 Team 좌석 요금까지** 잡혔다.
 *  - `contractMonth`: 구독 자체가 없던 달에는 좌석도 없다 (`요약` 탭 계약기간)
 *  - `joinedMonth`: 입사 전에는 좌석이 없다 (명부 `입사일`)
 *  - `grantedMonth`: 사람이 적은 **부여월**. 가장 정확하지만 열이 없는 그룹도 있다
 *
 * **가장 늦은 달을 고르는 이유**: 셋 다 "이 달 이전에는 좌석이 없었다"는 하한선이다.
 * 그중 하나라도 어기면 없던 비용이 생긴다. 부여월에 오타로 계약 전 날짜가 들어가도
 * 계약월이 막아준다 — 사람이 적는 칸을 코드가 그대로 믿지 않는다.
 * @param {string} contractMonth 구독 계약 시작월 `YYYY-MM`
 * @param {string|null} joinedMonth 입사월. 모르면 null
 * @param {string|null} grantedMonth 좌석 부여월. 열이 없거나 비면 null
 * @returns {string} 좌석 시작월 `YYYY-MM`
 * @example
 * svc_seatStartMonth_('2026-07', '2021-03', '2026-12'); // '2026-12'
 */
function svc_seatStartMonth_(contractMonth, joinedMonth, grantedMonth) {
  var start = contractMonth;
  if (joinedMonth && joinedMonth > start) start = joinedMonth;
  if (grantedMonth && grantedMonth > start) start = grantedMonth;
  return start;
}

/**
 * 좌석 하나에 계상할 금액을 정한다. **명부 → `API연동` 기본 단가** 순서다.
 *
 * `unlimited`(무제한)를 폴백으로 넘기지 않는 이유: 선결제 좌석에 "무제한"이라고 적혀
 * 있으면 요금을 적은 게 아니라 **한도 개념을 적은 것**이다. 그걸 기본 단가로 바꾸면
 * 사람이 쓴 값을 코드가 멋대로 다른 뜻으로 읽게 된다 — `skipped`로 드러내는 편이 낫다.
 * @param {Object} seat `repo_buildSeats_()`가 만든 좌석
 * @param {Object} apiConfig `repo_readApiConfig()` 결과
 * @returns {number|null} 계상할 USD 금액. 알 수 없으면 null
 */
function svc_resolveSeatUsd_(seat, apiConfig) {
  /*
    명부의 `한도` 칸이 **좌석 요금이 아닌** 구독은 명부를 보지 않는다 (2026-12-08).
    ChatGPT Enterprise가 그렇다 — 그 칸은 사람별 **크레딧 한도**($77)이고,
    실제로 나가는 돈은 시트당 정액($33)이다 (Q-24).
    한도를 요금으로 읽으면 좌석당 2.3배가 부풀고, 한도를 올려준 사람만
    **비싼 좌석**을 쓰는 것처럼 보인다.
    Q-58에서 그 둘을 갈랐는데 표시 쪽에만 적용하고 여기를 빠뜨렸다.
    `무제한`도 같다 — 크레딧이 무제한이어도 좌석 요금은 그대로 나간다.
  */
  if (!config_limitIsSeatPrice(seat.subscriptionKey)) {
    return repo_getSubscriptionLimitUsd(seat.subscriptionKey, apiConfig);
  }

  if (seat.limit.kind === 'amount') return seat.limit.limitUsd;
  if (seat.limit.kind === 'zero') return 0;
  if (seat.limit.kind !== 'unassigned') return null;

  // 한도 칸이 비어 있고 라이선스만 있는 좌석. 돈은 나가고 있으므로 기본 단가로 센다.
  return repo_getSubscriptionLimitUsd(seat.subscriptionKey, apiConfig);
}

/**
 * 구독이 선결제인지. 사용량 행의 금액을 비용으로 쓸지 가른다.
 * @param {string} subscriptionKey 구독 키 (등급 미해결 시 그룹 키일 수 있다)
 * @returns {boolean} 선결제면 true
 */
function svc_isPrepaidKey(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.billingMode === BILLING_MODE.PREPAID;

  // 등급을 가리지 못한 사용량은 **그룹 키**로 들어온다. 그룹 안의 구독으로 판정한다.
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    if (SUBSCRIPTIONS[i].groupKey === subscriptionKey) {
      return SUBSCRIPTIONS[i].billingMode === BILLING_MODE.PREPAID;
    }
  }
  return false;
}

/**
 * 선결제 좌석 요금을 **월별** 집계 버킷에 더한다.
 *
 * 제품·모델을 `좌석`으로 두는 이유는 `PREPAID_SEAT_LABEL` 주석에 있다.
 * 활성 사용자에는 넣지 않는다 — 좌석을 받았다고 쓴 것은 아니고, 도입률은
 * "좌석 대비 **실제 쓴** 인원"이어야 한다. 좌석을 세면 도입률이 항상 100%가 된다.
 * @param {Object} buckets `svc_buildMonthlyRollup`의 버킷
 * @param {string} month `YYYY-MM`
 * @param {Object[]} seats `svc_buildPrepaidSeats().seats`
 * @returns {number} 더한 금액 합계 (USD)
 */
function svc_addPrepaidSeatBuckets(buckets, month, seats) {
  var totalUsd = 0;

  for (var i = 0; i < seats.length; i++) {
    var seat = seats[i];
    var key = [
      month,
      seat.subscriptionKey,
      seat.company,
      seat.division,
      seat.department,
      PREPAID_SEAT_LABEL,
      PREPAID_SEAT_LABEL,
    ].join(ROLLUP_KEY_SEPARATOR);

    if (!buckets[key]) {
      buckets[key] = {
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        spendUsd: 0,
        users: {},
      };
    }
    buckets[key].spendUsd += seat.seatUsd;
    totalUsd += seat.seatUsd;
  }

  return totalUsd;
}

/**
 * 선결제 좌석 요금을 **개인별** 집계에 더한다.
 *
 * 같은 사람에게 로우데이터 행이 이미 있으면 그 행에 요금을 얹는다. 따로 만들면 한 사람이
 * 같은 구독에서 두 행이 되어 인원수가 부풀고, 요청수와 금액이 다른 행에 나뉘어 버린다.
 * @param {Object} people `svc_buildPersonRollup`의 사람별 버킷
 * @param {Object[]} seats `svc_buildPrepaidSeats().seats`
 * @returns {number} 좌석이 반영된 사람 수
 */
function svc_addPrepaidSeatPeople(people, seats) {
  for (var i = 0; i < seats.length; i++) {
    var seat = seats[i];
    var key = seat.subscriptionKey + ROLLUP_KEY_SEPARATOR + seat.email;

    if (!people[key]) {
      people[key] = {
        subscriptionKey: seat.subscriptionKey,
        email: seat.email,
        // 가상 행(`미할당`·`공용`)은 명부에서 이름을 찾을 수 없다. 좌석이 들고 온 이름을 넘긴다.
        name: seat.name,
        company: seat.company,
        division: seat.division,
        department: seat.department,
        spendUsd: 0,
        requests: 0,
        productUsd: {},
        // 좌석 행만 있는 사람도 이 칸이 있어야 한다. 없으면 쓸 때 터진다.
        productRequests: {},
      };
    }
    people[key].spendUsd += seat.seatUsd;
    people[key].productUsd[PREPAID_SEAT_LABEL] =
      (people[key].productUsd[PREPAID_SEAT_LABEL] || 0) + seat.seatUsd;
  }

  return seats.length;
}
