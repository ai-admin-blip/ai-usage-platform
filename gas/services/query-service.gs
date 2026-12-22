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

  /*
    그 달 전체를 **한 번** 읽고 탭 필터는 메모리에서 건다.

    상단 KPI의 그룹별 금액 카드는 **탭과 무관하게** 그 달 전체를 보여줘야 한다
    (탭을 바꿨다고 팀플랜 비용이 사라지면 카드를 둔 뜻이 없다). 필터를 걸어
    읽으면 그 값을 알 수 없어 시트를 한 번 더 열어야 하는데, 비용은 읽는 행 수가
    아니라 **시트 호출 횟수**에 붙는다 (Q-93 — 호출당 약 280ms, 6만 셀을 읽어도 400ms).
    그래서 더 많이 읽고 덜 호출하는 쪽이 싸다.
  */
  var allRows = repo_readMonthlyRollup({ month: month });
  var rows = svc_filterRowsByGroup_(allRows, filter);
  var previous = svc_previousMonth_(month);
  var previousRows = repo_readMonthlyRollup(svc_withMonth_(filter, previous));

  var apiConfig = repo_readApiConfig();
  var totals = svc_sumRows_(rows);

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
  // 구독별 **보유 인원** — 썼든 안 썼든 그 달 그 좌석을 가졌던 사람이다.
  // 선결제는 안 써도 돈이 나가므로(Q-21) 이 수가 요금의 근거가 된다.
  var peopleBySubscription = {};
  for (var p = 0; p < people.length; p++) {
    var holderKey = people[p].subscriptionKey;
    if (!peopleBySubscription[holderKey]) peopleBySubscription[holderKey] = {};
    peopleBySubscription[holderKey][people[p].email] = true;

    if (svc_reportsRequests_(people[p].subscriptionKey) && people[p].requests === 0) continue;

    activeEmails[people[p].email] = true;

    // 구독(=등급)별로도 센다. 좌석수가 등급별로 따로 관리되므로 사용 인원도 같은 축이어야
    // 도입률이 맞는다. 합쳐 세면 프리미엄 좌석을 스탠다드 사용자가 채운 것처럼 보인다.
    var subKey = people[p].subscriptionKey;
    if (!activeBySubscription[subKey]) activeBySubscription[subKey] = {};
    activeBySubscription[subKey][people[p].email] = true;
  }

  var seatTotal = 0;
  var seatAssignedTotal = 0;
  /*
    도입률의 분자다. **고유 인원이 아니라 활성 좌석 수**여야 한다 (2026-12-08 수정).
    전에는 `activeUserCount`(고유 이메일)를 줬는데, 분모는 구독별 좌석을 더한 값이라
    **단위가 서로 다르다.** Claude Enterprise와 Team을 함께 쓰는 사람은 분자에 1,
    분모에 2로 잡혀 도입률이 항상 실제보다 낮게 나왔다.
  */
  var activeSeatCount = 0;
  var subscriptions = [];
  for (var i = 0; i < SUBSCRIPTIONS.length; i++) {
    // 탭이 선택돼 있으면 그 그룹의 구독만 좌석·한도에 반영한다.
    // 전체 좌석을 그대로 두면 탭마다 분모가 같아져 **도입률이 전부 틀린다.**
    if (groupKey !== '' && SUBSCRIPTIONS[i].groupKey !== groupKey) continue;

    var described = repo_describeSubscriptionSeatTotal(SUBSCRIPTIONS[i].key, apiConfig);
    var seats = described.seatTotal;
    if (seats !== null) seatTotal += seats;

    // 그 달 그 구독의 좌석을 가졌던 인원. 배정 좌석과 보유 인원이 함께 쓴다.
    var holders = svc_countKeys_(peopleBySubscription[SUBSCRIPTIONS[i].key] || {});

    /*
      도입률의 분모는 **배정된 좌석**이다 (Q-26).

      할당 좌석 항목이 **없는** 구독(등급별 선결제)은 전에 설정 좌석으로 되돌아갔다.
      그런데 그러면 **아직 아무에게도 주지 않은 좌석이 배정된 것처럼** 보여
      잔여석이 늘 0이 된다 — Q-26이 갈라 놓으려던 두 숫자가 다시 한 칸에 섞인다.
      (실측 2026-12-22: Claude Team 프리미엄이 설정 30석 / 명부 29명인데 배정도
      30석으로 찍혀 **잔여 1석이 화면에서 사라졌다.** 스탠다드가 맞아 보인 것은
      고쳐져서가 아니라 그 등급엔 차이가 없었기 때문이다.)

      그 구독들은 좌석을 **관리자가 콘솔에서 언제든 더하고**(Q-95) 제공사 API도
      없어서, **명부가 유일한 배정 기록**이다. 그래서 명부 좌석 수로 센다.
      그 결과 `보유 인원`과 같은 값이 되는데 그건 중복이 아니라 **정의가 같아서**다 —
      한 좌석이 한 사람에게 붙으므로 좌석을 가진 사람 수가 곧 배정 좌석 수다.
      Claude Enterprise는 둘이 다르다(API 배정 407석 / 사용 기록 333명).

      **항목이 있는데 값을 못 찾은 경우는 폴백을 그대로 둔다.** 그건 시트가
      어긋난 것이지 "명부가 기록"인 구독이 아니다 — 명부로 세면 동기화가 끊긴
      사이에 배정 좌석이 조용히 줄어든다.
    */
    var assigned = repo_getSubscriptionSeatAssigned(SUBSCRIPTIONS[i].key, apiConfig);
    if (assigned === null && !SUBSCRIPTIONS[i].seatAssignedItem) assigned = holders;
    seatAssignedTotal += assigned === null ? seats || 0 : assigned;

    subscriptions.push({
      key: SUBSCRIPTIONS[i].key,
      groupKey: SUBSCRIPTIONS[i].groupKey,
      label: SUBSCRIPTIONS[i].label,
      provider: SUBSCRIPTIONS[i].provider,
      company: SUBSCRIPTIONS[i].company,
      tier: SUBSCRIPTIONS[i].tier,
      billingMode: SUBSCRIPTIONS[i].billingMode,
      seatTotal: seats,
      // 할당 좌석수. 제공사 항목이 있으면 그 값, 없으면 명부 좌석 수다(위 주석).
      seatAssigned: assigned,
      // 좌석수를 못 찾은 이유. 화면이 `0석`과 `설정 없음`을 구분해 보여준다.
      seatReason: described.reason,
      activeUserCount: svc_countKeys_(activeBySubscription[SUBSCRIPTIONS[i].key] || {}),
      // 명부·로우데이터에 그 달 행이 있는 인원. 선결제 요금의 근거다.
      personCount: holders,
      limitUsd: repo_getSubscriptionLimitUsd(SUBSCRIPTIONS[i].key, apiConfig),
    });

    activeSeatCount += svc_countKeys_(activeBySubscription[SUBSCRIPTIONS[i].key] || {});
  }

  // 통화 토글과 **같은 경로**로 환율을 받는다. 요약이 따로 읽으면 두 숫자가 어긋난다.
  var exchangeRate = svc_resolveExchangeRate_(month, apiConfig);

  return {
    month: month,
    previousMonth: previous,
    groupKey: groupKey,
    // 탭 막대를 서버 레지스트리로 그린다. 프론트에 5개를 박아두면 구독이 늘 때 갈린다.
    // 그룹마다 그 달 금액을 함께 담는다 — 상단 카드가 쓴다.
    groups: svc_fillGroupSpend_(config_listGroups(), allRows),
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
    // 도입률은 **좌석 / 좌석**으로 잰다. `activeUserCount`(사람)로 나누면 단위가 어긋난다.
    activeSeatCount: activeSeatCount,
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
/**
 * 이미 읽은 집계 행에 **그룹 필터를 메모리에서** 건다.
 *
 * 판정 기준을 `repo_readMonthlyRollup`의 `groupKeys` 조건과 **똑같이** 맞춘다.
 * 등급을 가리지 못한 사용량은 집계 탭에 **그룹 키**로 들어가므로, 구독 키만
 * 비교하면 탭 합계가 전체 합계와 어긋난다 (§9.8).
 * @param {Object[]} rows 그 달 전체 집계 행
 * @param {{groupKeys?: string[]}} filter 그룹 필터 (`svc_buildGroupFilter_` 결과)
 * @returns {Object[]} 걸러진 행. 필터가 없으면 원본을 그대로 돌려준다
 */
function svc_filterRowsByGroup_(rows, filter) {
  if (!filter || !filter.groupKeys) return rows;
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    if (filter.groupKeys.indexOf(rows[i].subscriptionKey) > -1) out.push(rows[i]);
  }
  return out;
}

/**
 * 그룹 목록에 **그 달 금액**을 채운다 (상단 KPI 카드용).
 *
 * `config_keysForGroup`을 쓰는 이유: 탭 필터와 **같은 규칙**이어야 카드 금액과
 * 그 탭을 눌렀을 때의 금액이 같아진다. 다르게 세면 사용자가 둘을 비교하다
 * 집계가 틀렸다고 읽는다.
 * @param {Object[]} groups `config_listGroups()` 결과 (제자리에서 채운다)
 * @param {Object[]} allRows 그 달 **전체** 집계 행 (탭 필터 전)
 * @returns {Object[]} 금액이 채워진 같은 배열
 */
function svc_fillGroupSpend_(groups, allRows) {
  for (var g = 0; g < groups.length; g++) {
    var keys = config_keysForGroup(groups[g].groupKey);
    var sum = 0;
    for (var i = 0; i < allRows.length; i++) {
      if (keys.indexOf(allRows[i].subscriptionKey) > -1) sum += allRows[i].spendUsd;
    }
    groups[g].spendUsd = sum;
  }
  return groups;
}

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
