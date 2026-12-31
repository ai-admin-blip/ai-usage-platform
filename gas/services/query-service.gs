/**
 * ===================================================================
 * 조회 서비스 — 대시보드가 읽는 유일한 경로
 * ===================================================================
 * **사용량 탭을 직접 읽지 않는다.** 7,000행 이상을 요청마다 훑으면 6분 제한에 걸린다.
 * `_집계_월별`·`_집계_개인월별`만 읽는다 (CLAUDE.md 2절 제약 5).
 *
 * 비율 계산은 `src/lib/usage-metrics.ts`가 기준이며, 여기서는 **합계와 분모를 함께 돌려주고**
 * 비율 계산을 프론트에 맡긴다. 양쪽에서 비율을 따로 구하면 반올림이 어긋난다.
 */

/**
 * 주어진 축으로 사용액을 합산한다.
 * @param {Object[]} rows 집계 행
 * @param {string} field 그룹 축 필드명 (`division`·`model`·`product`·`subscriptionKey` 등)
 * @returns {Object[]} `{label, spendUsd, requests}` 배열 (금액 내림차순)
 */
function svc_groupSpend_(rows, field) {
  var buckets = {};
  for (var i = 0; i < rows.length; i++) {
    var label = rows[i][field] === '' ? '미상' : rows[i][field];
    if (!buckets[label]) buckets[label] = { label: label, spendUsd: 0, requests: 0 };
    buckets[label].spendUsd += rows[i].spendUsd;
    buckets[label].requests += rows[i].requests;
  }

  return Object.keys(buckets)
    .map(function (key) {
      return buckets[key];
    })
    .sort(function (a, b) {
      return b.spendUsd - a.spendUsd;
    });
}

/**
 * 대시보드 상단 요약을 돌려준다.
 *
 * 전월 금액을 함께 담는 이유: 증감률은 `comparePeriods`가 계산하는데, 전월이 0이면
 * `null`(신규)이어야 한다. 프론트가 그 판정을 하려면 **전월 금액 자체**가 필요하다.
 * @param {{month: string}} payload 조회 조건
 * @returns {Object} KPI 요약
 */
function svc_getUsageSummary(payload) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var filter = svc_buildGroupFilter_(groupKey);

  var rows = repo_readMonthlyRollup(svc_withMonth_(filter, month));
  var previous = svc_previousMonth_(month);
  var previousRows = repo_readMonthlyRollup(svc_withMonth_(filter, previous));

  var apiConfig = repo_readApiConfig();
  var totals = svc_sumRows_(rows);

  /*
    **보유 인원과 배정 좌석은 명부에서 센다** (2026-12-22).

    전에는 둘 다 `_집계_개인월별`의 행 수였는데, 그 탭에는 **후결제 구독의 좌석
    행이 없다** — 선결제만 좌석 행을 만든다. 그래서 Claude Enterprise는 「라이선스는
    있는데 그달 안 쓴 사람」이 통째로 빠져 명부 399명이 333명으로 보였다.
    배정 좌석은 또 달랐다: `API연동`의 `할당시트수`를 읽어 **어느 달을 골라도 같은
    값**이었다. 한 표에 세 가지 출처가 섞여 있었다.
    이제 셋 다 명부 월별 한 가지다 (`부여월` → 입사월 → 계약월, Q-29).
    ⚠️ 명부의 라이선스 칸은 매일 09:00에 API와 맞춰진다 (Q-42) — 그 동기화가
    멈추면 이 숫자도 함께 낡는다.
  */
  var rosterSeats = svc_readRosterSeats(month, svc_buildRollupContext_(), repo_readSummary());

  /*
    **당월은 API 실측, 과거 달은 명부다** (2026-12-28, Q-107).

    `API연동`의 `할당시트수`는 매일 08:50에 Claude API에서 받아 쓴다 — **멤버 +
    대기 중인 초대**이고(Q-38), 그게 콘솔이 보여주는 숫자다. 명부로 세면 아직
    초대를 수락하지 않은 사람과 명부에 없는 자회사 사용자가 빠져 **콘솔보다
    적게** 나온다(실측 400석 vs 명부 397석).

    잔여 좌석은 「지금 몇 명 더 초대할 수 있나」에 답하는 **조치용 숫자**라,
    콘솔과 다르면 빈 좌석이 없는데 초대를 보내 400 오류를 본다 (Q-39).
    그래서 당월만큼은 콘솔이 정답이다.

    그런데 그 칸은 **현재 값 하나**라 과거 달에 쓰면 10월을 골라도 12월 숫자가
    나온다 — Q-98이 명부로 옮긴 이유가 그것이다. 그래서 **당월에만** 쓴다.
    한 칸에 출처가 둘이므로 `seatSource`로 밝히고 화면이 적는다.
  */
  var currentMonth = lib_normalizeMonth(new Date()) || '';

  // 활성 사용자는 행마다 집계돼 있어 단순 합산하면 중복된다. 개인 집계 탭에서 센다.
  var people = repo_readPersonRollup(svc_withMonth_(filter, month));

  /*
    **좌석만 있고 안 쓴 사람은 활성 사용자가 아니다.** 카드가 "해당 월에 실제 사용 기록이
    있는 인원"이라고 말하는데, 선결제 좌석 요금이 개인 집계에 행을 만들면서(Q-21) 좌석
    보유자 전원이 섞여 들어가고 있었다.

    요청수를 제공하지 않는 구독(Q-25)은 **판정하지 않고 센다.** 그쪽은 요청수가 늘 0이라
    제외하면 전원이 빠져 인원이 0명이 된다 — "안 썼다"가 아니라 "알 수 없다"이다.
  */
  var activeEmails = {};
  var activeBySubscription = {};
  var offRosterEmails = {};
  for (var p = 0; p < people.length; p++) {
    if (svc_reportsRequests_(people[p].subscriptionKey) && people[p].requests === 0) continue;

    /*
      **활성 사용자 카드는 거르지 않는다.** 그 카드가 답하는 질문은 "그 달에 실제로
      쓴 사람이 몇 명인가"라, 명부에 없든 퇴사했든 쓴 것은 쓴 것이다 (Q-31).
    */
    activeEmails[people[p].email] = true;

    // 구독(=등급)별로도 센다. 좌석수가 등급별로 따로 관리되므로 사용 인원도 같은 축이어야
    // 도입률이 맞는다. 합쳐 세면 프리미엄 좌석을 스탠다드 사용자가 채운 것처럼 보인다.
    var subKey = people[p].subscriptionKey;

    /*
      **명부에 좌석이 없는 사람은 도입률의 분자에서 뺀다** (2026-12-28, Q-105).

      분모(배정 좌석)는 명부에서 오고 분자는 로우데이터에서 온다. 퇴사자와 명부에
      없는 자회사 도메인 사용자가 로우데이터에만 있어 **두 집합이 어긋났고**,
      Claude Enterprise가 배정 400석에 도입률 **102.3%**로 찍혔다. 비율은 분자가
      분모의 **부분집합**일 때만 뜻이 있다 (Q-65가 단위에서 세운 것과 같은 규칙).

      빼되 **숨기지 않는다** — `offRosterActiveCount`로 세어 화면이 「명부에 없는
      N명」이라고 적는다. 전에는 그 사실이 `102.3%`라는 숫자 안에 묻혀 있어,
      명부를 채우라는 신호였는데도 아무도 그렇게 읽지 못했다 (Q-98의 의도).

      ⚠️ **공유 계정은 대조하지 않는다.** 그쪽 로우데이터는 `공용:<계정>` 가상
      사용자라(Q-1·Q-30) 명부의 사내이메일과 **신원 공간이 다르다** — 대조하면
      전원이 명부 밖으로 몰려 ChatGPT Enterprise 도입률이 0%가 된다.
    */
    var sub = config_findSubscription(subKey);
    if (sub && !sub.isSharedAccount) {
      var holders = rosterSeats.holders[subKey] || {};
      if (!holders[people[p].email]) {
        offRosterEmails[people[p].email] = true;
        continue;
      }
    }

    if (!activeBySubscription[subKey]) activeBySubscription[subKey] = {};
    activeBySubscription[subKey][people[p].email] = true;
  }

  var seatTotal = 0;
  var seatAssignedTotal = 0;
  var subscriptions = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    // 탭이 선택돼 있으면 그 그룹의 구독만 좌석·한도에 반영한다.
    // 전체 좌석을 그대로 두면 탭마다 분모가 같아져 **도입률이 전부 틀린다.**
    if (groupKey !== '' && SUBSCRIPTIONS[i].groupKey !== groupKey) continue;

    var described = repo_describeSubscriptionSeatTotal(SUBSCRIPTIONS[i].key, apiConfig);

    // 그 달 그 구독의 좌석을 가졌던 인원(명부 기준). 설정·배정·보유가 함께 쓴다.
    var seatHolderCount = rosterSeats.counts[SUBSCRIPTIONS[i].key] || 0;

    /*
      과거 달에는 시트의 좌석수를 쓰지 않는다 — 그 칸은 **현재 값 하나**라
      11월 칸에 12월 숫자가 들어간다 (2026-12-28). 계약 수량인 구독만 예외다.
      판단 근거는 `svc_pickSeatTotal`에 적었다.
    */
    var pickedTotal = svc_pickSeatTotal(
      month,
      currentMonth,
      SUBSCRIPTIONS[i].seatTotalIsContract !== false,
      described.seatTotal,
      seatHolderCount,
    );
    var seats = pickedTotal.total;
    if (seats !== null) seatTotal += seats;

    /*
      당월이고 제공사 실측이 있으면 그쪽을 쓴다 (Q-107). 항목이 없는 구독
      (선결제 6종)은 `null`이라 그대로 명부로 센다 — API가 없어 명부가 유일한
      기록이다 (Q-95).
    */
    var picked = svc_pickSeatAssigned(
      month,
      currentMonth,
      repo_getSubscriptionSeatAssigned(SUBSCRIPTIONS[i].key, apiConfig),
      seatHolderCount,
    );

    /*
      도입률의 분모는 **배정된 좌석**이고, 그 값은 **명부가 유일한 기록**이다 (Q-26).

      `API연동`의 `할당시트수`를 더 이상 쓰지 않는다. 그 칸은 매일 API에서 받아
      쓰는 **현재 시점의 한 값**이라, 10월을 골라도 12월 숫자가 나왔다 — 월을
      바꿔도 안 움직이는 칸이 표 한가운데 있으면 나머지 숫자까지 못 믿게 된다.
      (그 칸은 계속 기록된다. 사람이 시트에서 API 실측과 명부를 대조할 수 있다.)

      명부로 세면 **그 구독을 쓰는데 명부에 없는 사람**은 배정에서 빠진다 —
      사용 인원이 배정 좌석보다 많아져 도입률이 100%를 넘는다. 0으로 접지 않는다
      (Q-57): 그건 고장이 아니라 **명부를 채우라는 신호**다.
    */
    var assigned = picked.assigned;
    seatAssignedTotal += assigned;

    subscriptions.push({
      key: SUBSCRIPTIONS[i].key,
      groupKey: SUBSCRIPTIONS[i].groupKey,
      label: SUBSCRIPTIONS[i].label,
      provider: SUBSCRIPTIONS[i].provider,
      company: SUBSCRIPTIONS[i].company,
      tier: SUBSCRIPTIONS[i].tier,
      billingMode: SUBSCRIPTIONS[i].billingMode,
      seatTotal: seats,
      // 배정 좌석 = 그 달 명부 좌석 수. 보유 인원과 **정의가 같아** 늘 같은 값이다
      // (한 좌석이 한 사람에게 붙는다). 공유 계정만 계정 단위로 접힌다 (Q-30).
      seatAssigned: assigned,
      // 좌석수를 못 찾은 이유. 화면이 `0석`과 `설정 없음`을 구분해 보여준다.
      seatReason: described.reason,
      // 설정 좌석의 출처. 과거 달의 선결제 구독은 명부라 **늘 100%**가 되는데,
      // 그 이유가 화면에 없으면 지표가 고장난 것으로 읽힌다.
      seatTotalSource: pickedTotal.source,
      activeUserCount: svc_countKeys_(activeBySubscription[SUBSCRIPTIONS[i].key] || {}),
      /*
        보유 인원 = 배정 좌석이다 (Q-98 — 한 좌석이 한 사람에게 붙는다).
        **두 칸을 갈라 두지 않는 이유**: 출처가 같은데 숫자가 다르면 어느 쪽이
        맞는지 화면에서 가릴 수 없다. 당월이면 둘 다 API 실측이다 (Q-107).
      */
      personCount: assigned,
      // 좌석 숫자의 출처. 화면이 「당월은 콘솔 실측」이라고 적을 수 있어야 한다.
      seatSource: picked.source,
      // 명부로 센 값. 실측과 다르면 **명부에 없는 좌석**이 있다는 뜻이다.
      rosterSeatCount: seatHolderCount,
      limitUsd: repo_getSubscriptionLimitUsd(SUBSCRIPTIONS[i].key, apiConfig),
    });
  }

  // 통화 토글과 **같은 경로**로 환율을 받는다. 요약이 따로 읽으면 두 숫자가 어긋난다.
  var exchangeRate = svc_resolveExchangeRate_(month, apiConfig);

  return {
    month: month,
    previousMonth: previous,
    groupKey: groupKey,
    // 탭 막대를 서버 레지스트리로 그린다. 프론트에 5개를 박아두면 구독이 늘 때 갈린다.
    groups: config_listGroups(),
    spendUsd: totals.spendUsd,
    previousSpendUsd: svc_sumRows_(previousRows).spendUsd,
    requests: totals.requests,
    // 요청수를 주지 않는 구독(Q-25)은 이 숫자가 유일한 사용 강도 지표다.
    tokens: totals.tokens,
    activeUserCount: svc_countKeys_(activeEmails),
    seatTotal: seatTotal,
    // KPI 도입률의 분모. 계약 좌석이 아니라 **배정된 좌석**이다 — 아직 아무에게도 주지
    // 않은 여유분을 분모에 넣으면 "배정받고 안 쓰는 사람"과 섞여 어느 쪽인지 알 수 없다.
    seatAssignedTotal: seatAssignedTotal,
    /*
      그 달 썼지만 **명부에 그 좌석이 없는** 사람 수 (Q-105). 도입률의 분자에서
      빠진 인원이다 — 퇴사자이거나 명부에 아직 없는 사람이다.
      숫자가 줄어든 이유를 화면이 말할 수 있어야 한다: 조용히 빼면 "왜 사용 인원이
      보유 인원보다 적지"로 읽히고, 조용히 더하면 도입률이 100%를 넘는다.
    */
    offRosterActiveCount: svc_countKeys_(offRosterEmails),
    overLimitCount: svc_countOverLimit_(people),
    exchangeRateKrwPerUsd: exchangeRate.rateKrwPerUsd,
    // 어느 달 환율인지 함께 준다. 편집기 진단 로그가 `(없음)`의 **이유**를 말할 수 있어야
    // 한다 — 수집이 빈 것과 탭을 보지도 않은 것은 사람이 할 조치가 다르다.
    exchangeRateSource: exchangeRate.source,
    subscriptions: subscriptions,
    /*
      Q-9: 실청구는 표시 전용이며 위 계산 어디에도 쓰이지 않는다.
      Q-44: **탭으로 걸러서** 준다. 전에는 탭과 무관하게 그 달 전체를 돌려줘, Claude
      Enterprise 탭에서도 ChatGPT 청구액까지 더해진 숫자가 나왔다.
      환율을 넘기는 이유: 시트에 원화만 적혀 있고 USD 칸은 비어 있다. 0으로 두면
      4천만 원이 청구된 달에 `$0`으로 찍힌다.
    */
    billing: repo_summarizeBillingFor(
      month,
      groupKey === '' ? null : config_keysForGroup(groupKey),
      exchangeRate.rateKrwPerUsd,
    ),
  };
}

/**
 * 그 구독이 요청수를 제공하는지.
 *
 * 등급을 가리지 못한 행은 **그룹 키**로 들어오므로 구독 키로 먼저 찾고, 없으면 그룹으로
 * 본다 (`config_groupDetailAxes`가 그룹 안의 구독을 OR로 합친다).
 * @param {string} subscriptionKey 구독 키 또는 그룹 키
 * @returns {boolean} 요청수를 제공하면 true
 */
function svc_reportsRequests_(subscriptionKey) {
  var sub = config_findSubscription(subscriptionKey);
  if (sub) return sub.detailAxes.requests;
  return config_groupDetailAxes(subscriptionKey).requests;
}

/**
 * 그룹 키를 조회 필터로 바꾼다.
 * @param {string} groupKey 그룹 키. 빈 문자열이면 전체
 * @returns {Object} 조회 필터
 */
function svc_buildGroupFilter_(groupKey) {
  if (!groupKey) return {};
  return { groupKeys: config_keysForGroup(groupKey) };
}

/**
 * 필터에 월을 얹은 **새 객체**를 돌려준다. 원본을 고치지 않아 재사용이 안전하다.
 * @param {Object} filter 기존 필터
 * @param {string} month `YYYY-MM`
 * @returns {Object} 월이 더해진 필터
 */
function svc_withMonth_(filter, month) {
  var merged = { month: month };
  if (filter.groupKeys) merged.groupKeys = filter.groupKeys;
  if (filter.division) merged.division = filter.division;
  return merged;
}

/**
 * 축 하나로 묶은 집계 응답을 만든다. 본부·모델·제품·구독이 모두 같은 처리를 한다.
 * @param {{month: string, groupKey?: string}} payload 조회 조건
 * @param {string} field 그룹 축 필드명
 * @returns {{month: string, groupKey: string, rows: Object[]}} 축별 집계
 * @throws {Error} 월 형식이 올바르지 않은 경우
 */
function svc_groupedResponse_(payload, field) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  // 월이 비면 필터가 걸리지 않아 **전체 기간이 합산**된다. 조용한 오답이라 막는다.
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var rows = repo_readMonthlyRollup(svc_withMonth_(svc_buildGroupFilter_(groupKey), month));

  return { month: month, groupKey: groupKey, rows: svc_groupSpend_(rows, field) };
}

/**
 * 행들의 금액·요청수를 합산한다.
 * @param {Object[]} rows 집계 행
 * @returns {{spendUsd: number, requests: number}} 합계
 */
function svc_sumRows_(rows) {
  var spendUsd = 0;
  var requests = 0;
  var tokens = 0;
  for (var i = 0; i < rows.length; i++) {
    spendUsd += rows[i].spendUsd;
    requests += rows[i].requests;
    // 입력+출력을 더해 **총토큰**으로 준다. ChatGPT는 합계만 주어 입력 칸에 들어있고,
    // Claude는 둘로 나뉘어 있다. 더하면 양쪽 모두 맞는 숫자가 된다.
    tokens += rows[i].promptTokens + rows[i].completionTokens;
  }
  return { spendUsd: spendUsd, requests: requests, tokens: tokens };
}

/**
 * 직전 달을 돌려준다.
 *
 * ⚠️ `src/lib/usage-metrics.ts`의 `previousMonth()`와 같은 규칙이다.
 * `Date`를 쓰지 않는 이유도 같다 — 시간대 때문에 1월에서 11월이 나올 수 있다.
 * @param {string} month `YYYY-MM`
 * @returns {string} 직전 달 `YYYY-MM`
 */
function svc_previousMonth_(month) {
  var year = parseInt(month.substring(0, 4), 10);
  var monthNumber = parseInt(month.substring(5, 7), 10);
  if (!(year > 0) || !(monthNumber >= 1 && monthNumber <= 12)) return '';

  if (monthNumber === 1) return year - 1 + '-12';
  return year + '-' + lib_pad2(monthNumber - 1);
}

/**
 * 한도를 초과한 인원 수를 센다.
 * @param {Object[]} people 개인 집계 행
 * @returns {number} 초과 인원
 */
function svc_countOverLimit_(people) {
  var count = 0;
  for (var i = 0; i < people.length; i++) {
    var limitUsd = people[i].limitUsd;
    if (limitUsd === null) continue; // 무제한·미배정·등급 미상은 초과 판정 대상이 아니다
    if (limitUsd === 0 ? people[i].spendUsd > 0 : people[i].spendUsd > limitUsd) count++;
  }
  return count;
}

/**
 * 본부별 사용액을 돌려준다. (가로 바 차트)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 본부별 집계
 */
function svc_getSpendByDivision(payload) {
  return svc_groupedResponse_(payload, 'division');
}

/**
 * 구독별 사용액을 돌려준다. (구독 현황 미터)
 *
 * `label`에 구독키가 들어간다. 등급을 가리지 못한 사용량은 **그룹 키**(`claude-team` 등)로
 * 담기므로, 화면은 레지스트리에서 찾지 못한 키를 "등급 미상"으로 따로 보여줘야 한다.
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 구독별 집계
 */
function svc_getSpendBySubscription(payload) {
  var result = svc_groupedResponse_(payload, 'subscriptionKey');

  // 레지스트리에 없는 키(= 등급을 가리지 못한 그룹 키)에 읽을 수 있는 이름을 붙인다.
  // `claude-team` 같은 원문이 화면에 그대로 뜨면 총무팀이 무엇인지 알 수 없다.
  for (var i = 0; i < result.rows.length; i++) {
    if (config_findSubscription(result.rows[i].label) === null) {
      result.rows[i].groupLabel = config_groupLabel(result.rows[i].label) + ' (등급 미상)';
    }
  }
  return result;
}

/**
 * 모델별 사용액을 돌려준다. (비중 차트)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 모델별 집계
 */
function svc_getSpendByModel(payload) {
  return svc_groupedResponse_(payload, 'model');
}

/**
 * 제품별 사용액을 돌려준다. (Chat / Claude Code / Cowork 등)
 * @param {{month: string}} payload 조회 조건
 * @returns {{month: string, rows: Object[]}} 제품별 집계
 */
function svc_getSpendByProduct(payload) {
  return svc_groupedResponse_(payload, 'product');
}

/**
 * 월별 추이를 돌려준다. (라인 차트)
 *
 * 데이터가 없는 달도 0으로 채워 돌려주는 이유: 건너뛰면 가로축 간격이 불규칙해져
 * 추세가 실제보다 완만해 보인다 (`monthRange`와 같은 취지).
 * @param {{months?: number, groupKey?: string}} payload 조회할 개월 수(기본 6)와 구독 그룹
 * @returns {{groupKey: string, rows: Object[]}} 월별 합계
 */
function svc_getSpendTrend(payload) {
  // 구독 그룹을 받는 이유: 탭을 바꿨는데 추이만 전사 합계로 남으면, 위의 카드·차트와
  // **다른 범위의 숫자가 한 화면에** 놓인다. 어느 쪽이 그 탭의 값인지 알 수 없다.
  var groupKey = lib_cleanText(payload && payload.groupKey);
  var all = repo_readMonthlyRollup(svc_buildGroupFilter_(groupKey));
  var monthly = {};
  for (var i = 0; i < all.length; i++) {
    if (!monthly[all[i].month])
      monthly[all[i].month] = { month: all[i].month, spendUsd: 0, requests: 0 };
    monthly[all[i].month].spendUsd += all[i].spendUsd;
    monthly[all[i].month].requests += all[i].requests;
  }

  var months = Object.keys(monthly).sort();
  var limit = (payload && lib_parseNumber(payload.months)) || 6;
  var sliced = months.slice(Math.max(0, months.length - limit));

  return {
    groupKey: groupKey,
    rows: sliced.map(function (month) {
      return monthly[month];
    }),
  };
}

/**
 * 본부 → 부서 → 개인 드릴다운 표를 돌려준다.
 * @param {{month: string, division?: string}} payload 조회 조건
 * @returns {{month: string, division: string, people: Object[]}} 드릴다운 결과
 */
function svc_getDrilldown(payload) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var groupKey = lib_cleanText(payload && payload.groupKey);
  var filter = svc_buildGroupFilter_(groupKey);

  var division = lib_cleanText(payload && payload.division);
  var current = svc_withMonth_(filter, month);
  if (division !== '') current.division = division;

  var people = repo_readPersonRollup(current).sort(function (a, b) {
    return b.spendUsd - a.spendUsd;
  });

  // 전월 금액을 사람·구독 단위로 함께 돌려주는 이유: 증감률은 전월이 0이면 `null`(신규)이어야
  // 하는데, 프론트가 그 판정을 하려면 **전월 금액 자체**가 필요하다. 화면에서 다시 조회하면
  // 같은 탭을 두 번 읽게 된다.
  var previousMonth = svc_previousMonth_(month);
  var previousRows = repo_readPersonRollup(svc_withMonth_(filter, previousMonth));
  var previousSpend = {};
  for (var i = 0; i < previousRows.length; i++) {
    var key = previousRows[i].subscriptionKey + ROLLUP_KEY_SEPARATOR + previousRows[i].email;
    previousSpend[key] = (previousSpend[key] || 0) + previousRows[i].spendUsd;
  }

  /*
    퇴사자를 **조회 시점에** 가린다. 집계 탭에 열을 더하지 않는 이유:
    헤더를 바꾸면 `debug_upgradeHeaders()`가 본문을 비워 **전체 재집계가 따라붙는다**.
    퇴사 여부는 명부를 보면 언제든 다시 알 수 있는 값이라 굳혀 둘 이유가 없고,
    명부가 바뀌면 화면이 바로 따라간다.
  */
  var resignedLookup = svc_buildResignedLookup();
  /*
    **이메일만** 읽는다 (2026-12-09). 전에는 `repo_buildActiveEmployeeMap()`을 불렀는데,
    그것은 480행 각각에 대해 구독 8개의 좌석·한도·라이선스를 전부 조립한다.
    여기서 필요한 것은 "재직중인가" 하나뿐인데, 그 한 줄을 위해 명부 전체를
    조립하는 비용을 **사용량 분석을 열 때마다** 치르고 있었다.
  */
  var activeByEmail = repo_listActiveEmails();

  for (var p = 0; p < people.length; p++) {
    var personKey = people[p].subscriptionKey + ROLLUP_KEY_SEPARATOR + people[p].email;
    people[p].previousSpendUsd = previousSpend[personKey] || 0;
    people[p].isResigned = svc_isResignedEmail(resignedLookup, activeByEmail, people[p].email);
    /*
      명부에서 못 찾은 행. 화면이 가리고 개수만 말해준다.
      문자열 판정을 **서버에서** 하는 이유: 센티넬 문구를 프론트에 박아두면
      여기서 문구를 고칠 때 화면이 조용히 거르기를 멈춘다.
    */
    people[p].isUnmatched = people[p].name === UNKNOWN_PERSON_NAME;
    /*
      "좌석은 있는데 그 달에 안 썼다"를 **서버가 판정한다.** 선결제 구독은 좌석 요금이
      금액으로 들어가므로 요청수가 0인 행이 정상적으로 생긴다 (Q-21).

      요청수를 제공하지 않는 구독(ChatGPT Enterprise, Q-25)은 **판정하지 않는다.**
      그쪽은 요청수가 늘 0이라 `requests === 0`만 보면 전원이 미사용으로 찍힌다.
      이 판단에 레지스트리가 필요해 프론트가 아니라 여기서 정한다.
    */
    people[p].isUnused =
      svc_reportsRequests_(people[p].subscriptionKey) && people[p].requests === 0;
  }

  /*
    집계 탭에 `(명부 없음)`으로 **굳은** 행을 조회 시점에 되살린다 (Q-112).

    퇴사 여부는 조회할 때마다 명부를 다시 보는데(바로 위), **이름과 본부는 집계할 때
    박아 넣은 값**을 그대로 읽는다. 그래서 퇴사자 명부에 뒤늦게 추가된 사람은 과거
    달에서 영영 `(명부 없음)`으로 남고, 그 행은 **조건 없이 가려진다**(`isUnmatched`) —
    「퇴사자 포함」을 켜도 안 나오고 이름으로 검색해도 안 걸린다. 사람이 그 달을
    재집계해야만 풀리는데, 재집계가 필요하다는 것을 화면이 말해주지도 않았다.

    **본부·부서는 건드리지 않는다.** 그 둘은 합계를 가르는 축이라 `_집계_월별`과
    어긋나면 같은 본부 금액이 화면마다 달라진다 (Q-105 — 비율은 두 숫자가 같은
    모집단에서 나올 때만 뜻이 있다). 이름은 합계를 가르지 않는 **식별 라벨**이라
    조회 시점에 풀어도 어느 합계도 움직이지 않는다.

    대신 `needsRollup`으로 **드러낸다.** 이름만 조용히 채우면 본부가 왜 `미지정`인지
    알 수 없어, 명부를 채웠는데도 안 붙는다고 읽힌다.

    명부를 **미매칭 행이 있을 때만** 읽는다. 없으면 두 탭을 파싱할 이유가 없다.
    (탭 자체는 `io_readAll` 캐시가 한 실행 안에서 한 번만 읽는다 — §9.8)
  */
  var unmatched = [];
  for (var u = 0; u < people.length; u++) {
    if (people[u].isUnmatched) unmatched.push(people[u]);
  }
  if (unmatched.length > 0) {
    var identity = svc_buildIdentityMatcher();
    for (var m = 0; m < unmatched.length; m++) {
      var found = svc_matchPerson_(identity, unmatched[m].email).employee;
      if (!found) continue;
      unmatched[m].name = found.name;
      unmatched[m].position = found.position;
      unmatched[m].isUnmatched = false;
      unmatched[m].needsRollup = true;
    }
  }

  return {
    month: month,
    previousMonth: previousMonth,
    groupKey: groupKey,
    division: division,
    groups: config_listGroups(),
    people: people,
  };
}

/**
 * 본인 사용량만 돌려준다. (임직원 포털)
 *
 * 대상 이메일을 세션에서 강제하는 이유: 요청이 보낸 식별자를 믿으면 타인 데이터가 나간다.
 * 관리자만 다른 사람을 지정할 수 있다 (`auth_resolveTargetEmail`).
 *
 * ⚠️ 실청구 금액은 담지 않는다. 관리자 전용이다 (Q-9).
 * @param {{month: string, email?: string}} payload 조회 조건
 * @param {Object} session 현재 세션
 * @returns {Object} 본인 사용량
 */
function svc_getMyUsage(payload, session) {
  var email = auth_resolveTargetEmail(session, payload && payload.email);
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  var rows = repo_readPersonRollup({ month: month, email: email });
  var spendUsd = 0;
  for (var i = 0; i < rows.length; i++) spendUsd += rows[i].spendUsd;

  /*
    전월 금액을 **구독 단위로** 함께 돌려준다. 사용량 분석이 같은 일을 하는 이유와
    같다 (`svc_getDrilldown`): 증감률은 전월이 0이면 `null`(신규)이어야 하는데,
    프론트가 그 판정을 하려면 **전월 금액 자체**가 필요하다. 화면에서 다시 조회하면
    같은 탭을 두 번 읽는다 — 시트 비용은 읽는 행이 아니라 **호출 횟수**에 붙는다 (Q-93).

    `|| 0`으로 접는 이유: 전월에 그 구독 행이 없으면 "안 썼다"가 맞다. 좌석을
    안 가졌던 달도 쓴 금액은 $0이고, `comparePeriods`가 그때 `신규`로 표시한다 —
    여기서 `null`로 두면 화면이 "모른다"와 "신규"를 가르지 못한다.
  */
  var previousRows = repo_readPersonRollup({ month: svc_previousMonth_(month), email: email });
  var previousSpend = {};
  for (var q = 0; q < previousRows.length; q++) {
    previousSpend[previousRows[q].subscriptionKey] =
      (previousSpend[previousRows[q].subscriptionKey] || 0) + previousRows[q].spendUsd;
  }
  for (var r = 0; r < rows.length; r++) {
    rows[r].previousSpendUsd = previousSpend[rows[r].subscriptionKey] || 0;
    /*
      표시 이름을 **서버가 준다.** 전에는 화면이 `claude-ent` 같은 키를 그대로
      찍고 있었다. 프론트에 이름표를 박으면 구독이 늘 때 갈리고(§9.8), 사용량
      분석처럼 그룹 목록을 따로 조회하게 하면 임직원 화면이 관리자 조회를
      부르게 된다. 레지스트리 조회라 시트를 읽지 않는다.
      등급을 가리지 못한 행은 **그룹 키**로 들어오는데 `config_subscriptionLabel`이
      그 경우도 받아 그룹 이름을 준다.
    */
    rows[r].label = config_subscriptionLabel(rows[r].subscriptionKey);
  }

  return {
    month: month,
    email: email,
    spendUsd: spendUsd,
    headline: svc_myUsageHeadline_(rows),
    subscriptions: rows,
  };
}

/**
 * KPI 타일(`이번 달 사용액`·`남은 한도`)이 반영할 구독만 골라 합친다.
 *
 * **왜 전 구독 합계를 쓰지 않는가**: 사용액과 한도의 구독 집합이 서로 달랐다.
 * 한도는 좌석 요금인 구독을 이미 비우는데(Q-58) 사용액은 전부 더해서,
 * 선결제 좌석 요금($125)이 사용액에만 섞였다. Claude Enterprise 한도 $50인
 * 사람이 Team 좌석도 가지고 있으면 `$50 - ($50 + $125)`가 되어
 * **남은 한도가 -$125**로 찍힌다. 뺄셈의 분자와 분모는 같은 집합이어야 한다.
 *
 * 고르는 기준이 `hasCustomLimit`인 이유: 타일이 답하는 질문이 "내 한도를 얼마나
 * 썼나"라서, **사람마다 한도가 다른 구독**만 그 질문에 답할 수 있다. 선결제 좌석
 * 요금은 많이 써도 적게 써도 같은 금액이라 사용률이 늘 100%가 된다.
 * 구독 키를 여기 박지 않고 레지스트리에 묻는다 — 플랜이 바뀌면 한 줄만 고친다.
 *
 * `hasRows: false`를 따로 두는 이유: 그 달 그 구독 행이 없는 것과 **$0을 쓴 것**은
 * 다르다. 좌석이 없는 사람에게 `$0 / 한도 $50`을 보여주면 받은 적 없는 한도를
 * 가진 줄 안다. `null`은 0이 아니다 (CLAUDE.md §9.8).
 *
 * 구독별 내역 표는 **전 구독을 그대로** 보여준다 — 선결제 좌석도 본인 것이라
 * 화면에서 지울 이유가 없다. 숨기는 게 아니라 타일의 분모를 맞추는 것이다.
 * @param {Object[]} rows 그 사람의 그 달 개인 집계 행 전부
 * @returns {{label: string, subscriptionKeys: string[], hasRows: boolean, spendUsd: number, limitUsd: (number|null), isUnlimited: boolean}} 타일에 쓸 값
 */
function svc_myUsageHeadline_(rows) {
  var keys = config_customLimitSubscriptionKeys();
  var labels = [];
  for (var k = 0; k < keys.length; k++) labels.push(config_subscriptionLabel(keys[k]));

  var headline = {
    label: labels.join(' · '),
    subscriptionKeys: keys,
    hasRows: false,
    spendUsd: 0,
    limitUsd: null,
    isUnlimited: false,
  };

  for (var i = 0; i < rows.length; i++) {
    if (!config_hasCustomLimit(rows[i].subscriptionKey)) continue;

    headline.hasRows = true;
    headline.spendUsd += rows[i].spendUsd;

    /*
      무제한이 하나라도 있으면 **무제한으로 본다.** 숫자 한도와 더해 버리면
      무제한이 그 숫자만큼으로 줄어, 한도를 다 쓴 것처럼 보인다 (Q-70).
    */
    if (rows[i].isUnlimited) {
      headline.isUnlimited = true;
      continue;
    }
    // `null`은 "한도 0"이 아니라 **모른다**이다. 0으로 접으면 전원이 초과로 보인다.
    if (rows[i].limitUsd === null) continue;
    headline.limitUsd = (headline.limitUsd === null ? 0 : headline.limitUsd) + rows[i].limitUsd;
  }

  if (headline.isUnlimited) headline.limitUsd = null;
  return headline;
}

/**
 * 원화 환산에 쓸 환율을 **한 군데서** 결정한다.
 *
 * 호출자가 둘(통화 토글 action · KPI 요약)인데 각자 환율을 읽고 있던 것을 합쳤다.
 * 전에는 요약이 `API연동` 탭의 수기 셀만 봐서, `_환율` 탭에 그 달 환율이 있어도
 * 진단 로그에는 `(없음)`으로 찍혔다 — **화면은 멀쩡한데 로그만 실패로 보이는**
 * 거짓 신호였다. 침묵하는 실패만큼이나 거짓 실패도 사람을 헛돌게 한다.
 *
 * 1순위가 `_환율` 탭인 이유 (Q-18): 달마다 한 값을 고정해야 같은 달 합계가 조회 시점마다
 * 달라지지 않는다. 수기 `실시간환율`은 시점이 불분명해 과거 달을 오늘 환율로 환산하게 된다.
 * @param {string} month `YYYY-MM`. 빈 문자열이면 월별 조회를 건너뛴다
 * @param {Object} [apiConfig] 이미 읽어둔 `API연동` 설정. 폴백에서만 쓰므로 생략 가능
 * @returns {{rateKrwPerUsd: (number|null), source: string, appliedMonth: string, isMonthly: boolean}} 환율 정보
 */
function svc_resolveExchangeRate_(month, apiConfig) {
  // 1순위: `_환율` 탭의 그 달 환율. 없으면 직전 달로 거슬러 올라간다.
  if (month !== '') {
    var found = repo_findExchangeRateForMonth(month);
    if (found.rateKrwPerUsd !== null) {
      return {
        rateKrwPerUsd: found.rateKrwPerUsd,
        // 어느 달 환율을 썼는지 밝힌다. 조용히 다른 달 값을 쓰면 숫자를 믿을 수 없다.
        source: found.isExact
          ? found.appliedMonth + ' ' + (found.source || '월별 환율')
          : found.appliedMonth + ' 환율 적용 (해당 월 미수집)',
        appliedMonth: found.appliedMonth,
        isMonthly: true,
      };
    }
  }

  // 2순위: `API연동` 탭의 수기 실시간환율. 그 달 수집이 비었을 때의 폴백이다.
  var config = apiConfig || repo_readApiConfig();
  var fallback = repo_getExchangeRate(config);

  return {
    rateKrwPerUsd: fallback,
    source: fallback === null ? '없음' : 'API연동 탭 · 수기 입력',
    appliedMonth: '',
    // false면 "모든 달을 같은 환율로 환산 중"이라는 뜻이다. 프론트가 그 사실을 알린다.
    isMonthly: false,
  };
}

/**
 * 원화 환산에 쓸 환율을 돌려준다.
 *
 * 별도 action으로 둔 이유: 통화 토글이 **화면 전체 상단**에 있어 어느 페이지보다 먼저
 * 떠야 한다. KPI 조회(`usageSummary`)에 묻어 가면 대시보드를 열기 전에는 토글이
 * 동작하지 않고, 사용량 분석에서는 아예 환율을 받지 못한다.
 * @param {{month: string}} payload 조회 조건
 * @returns {{rateKrwPerUsd: (number|null), source: string, appliedMonth: string, isMonthly: boolean}} 환율 정보
 */
function svc_getExchangeRate(payload) {
  return svc_resolveExchangeRate_(lib_normalizeMonth(payload && payload.month) || '');
}
