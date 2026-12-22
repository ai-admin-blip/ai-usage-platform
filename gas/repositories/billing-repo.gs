/**
 * ===================================================================
 * 실청구 저장소 — `_청구`
 * ===================================================================
 * Q-9 확정: **집계는 API 기준, 실청구는 수기 입력 + 표시 전용.**
 * 실청구 금액은 한도 대비율·본부 배분·비중 등 **어떤 계산에도 쓰지 않는다.**
 * 계산에 섞으면 수기 입력이 빠진 달에 지표가 통째로 흔들린다.
 *
 * ⚠️ 관리자 전용 정보다. 임직원 응답 페이로드에 절대 싣지 않는다 (CLAUDE.md 5절 3항).
 *    라우트에 `access`를 적지 않으면 기본이 관리자 전용이므로 그 기본값에 기댄다.
 *
 * 코드는 이 탭을 **읽기만 한다.** 사람이 적는 탭을 코드가 덮어쓰면 수기 데이터가 날아간다
 * (`svc_refreshOrgMapping`을 삭제한 것과 같은 이유).
 */

/** `_청구` 탭의 헤더 이름. */
var BILLING_HEADERS = {
  MONTH: '청구월',
  SUBSCRIPTION_KEY: '구독키',
  BILLED_USD: '청구금액_USD',
  BILLED_KRW: '청구금액_KRW',
  EXCHANGE_RATE: '적용환율',
  NOTE: '비고',
};

/**
 * `_청구` 탭을 읽어 월별 실청구 내역을 돌려준다.
 *
 * 탭이 없거나 비어 있어도 **예외를 던지지 않고 빈 배열**을 돌려주는 이유:
 * 실청구는 수기 입력이라 당월 입력 전에는 비어 있는 것이 정상이다.
 * 여기서 던지면 아직 입력하지 않은 달에 대시보드 전체가 열리지 않는다.
 * @param {string} [month] `YYYY-MM`. 생략하면 전체
 * @returns {Object[]} `{month, subscriptionKey, billedUsd, billedKrw, exchangeRate, note}` 배열
 */
function repo_readBilling(month) {
  var values;
  try {
    values = io_readAll(SHEET_NAMES.BILLING);
  } catch (error) {
    // 탭 자체가 없는 경우. 실청구 표시만 비는 것이 맞고, 집계는 계속 돌아야 한다.
    Logger.log('실청구 탭을 읽지 못했습니다: ' + (error && error.message));
    return [];
  }
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  if (index[BILLING_HEADERS.MONTH] === undefined) return [];

  var entries = [];
  for (var row = 1; row < values.length; row++) {
    var current = values[row];
    // 해석 실패는 null이다. ''로 접어야 아래 `=== ''` 비교가 동작한다.
    var rowMonth = lib_normalizeMonth(io_cell(current, index[BILLING_HEADERS.MONTH])) || '';
    if (rowMonth === '') continue;
    if (month && rowMonth !== month) continue;

    entries.push({
      month: rowMonth,
      subscriptionKey: lib_cleanText(io_cell(current, index[BILLING_HEADERS.SUBSCRIPTION_KEY])),
      billedUsd: lib_parseNumber(io_cell(current, index[BILLING_HEADERS.BILLED_USD])),
      billedKrw: lib_parseNumber(io_cell(current, index[BILLING_HEADERS.BILLED_KRW])),
      exchangeRate: lib_parseNumber(io_cell(current, index[BILLING_HEADERS.EXCHANGE_RATE])),
      note: lib_cleanText(io_cell(current, index[BILLING_HEADERS.NOTE])),
    });
  }
  return entries;
}

/**
 * 실청구를 **구독 그룹으로 걸러** 집계하고, 비어 있는 통화를 환율로 채운다.
 *
 * 왜 그룹 필터가 필요한가 (Q-44): 전에는 탭과 무관하게 그 달 **전체** 실청구를 돌려줬다.
 * Claude Enterprise 탭을 봐도 ChatGPT 청구액까지 더해진 숫자가 나와, 탭마다 분모가
 * 달라지는 다른 지표들과 앞뒤가 맞지 않았다.
 *
 * 왜 통화를 채워야 하는가: 실제 청구서가 **원화로 온다.** 시트에 `청구금액_KRW`만 적혀
 * 있고 USD 칸은 비어 있는데, 그걸 0으로 읽으면 화면에 `$0`으로 찍힌다 — 4천만 원이
 * 청구된 달에 "청구 없음"으로 보인다.
 *
 * 비어 있는 쪽은 그 달 환율로 **환산해서 채우되, 환산했다는 사실을 표시한다.**
 * 환율을 모르면 `null`로 둔다 (Q-18 — 모르는 달의 원화를 숫자로 찍지 않는다).
 * @param {string} month `YYYY-MM`
 * @param {string[]|null} subscriptionKeys 걸러낼 구독 키. null이면 전체
 * @param {number|null} rateKrwPerUsd 그 달 환율. 없으면 null
 * @returns {Object} 구독별·합계 실청구
 */
function repo_summarizeBillingFor(month, subscriptionKeys, rateKrwPerUsd) {
  var allowed = null;
  if (subscriptionKeys) {
    allowed = {};
    for (var k = 0; k < subscriptionKeys.length; k++) allowed[subscriptionKeys[k]] = true;
  }

  var entries = repo_readBilling(month);
  var byKey = {};
  var matched = 0;

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (allowed && !allowed[entry.subscriptionKey]) continue;
    matched++;

    if (!byKey[entry.subscriptionKey]) {
      byKey[entry.subscriptionKey] = { enteredUsd: 0, enteredKrw: 0, notes: [] };
    }
    byKey[entry.subscriptionKey].enteredUsd += entry.billedUsd;
    byKey[entry.subscriptionKey].enteredKrw += entry.billedKrw;
    if (entry.note !== '') byKey[entry.subscriptionKey].notes.push(entry.note);
  }

  var rows = [];
  var keys = Object.keys(byKey);
  var sumUsd = 0;
  var sumKrw = 0;
  /*
    합계는 **한 줄이라도 모르면 모른다** (Q-44).

    2026-12-22까지 코드가 그 반대로 돌았다 — `null`인 줄을 건너뛰고 아는 것만
    더해서, 한 구독의 금액이 비면 **나머지만 더한 값이 그 달 전체 청구액처럼**
    보였다. 주석은 규칙대로 적혀 있는데 아래 줄이 지키지 않던 자리다.

    합계를 못 내는 것이 **적게 보여주는 것보다 낫다**: 화면은 `—`로 바뀌어
    "모른다"를 말하지만, 일부만 더한 숫자는 **틀린 줄도 모르고 믿게** 된다.
    어느 줄이 비었는지는 `rows`에 그대로 있어 화면과 진단이 짚어준다.
  */
  var usdComplete = true;
  var krwComplete = true;

  for (var r = 0; r < keys.length; r++) {
    var row = repo_fillBillingCurrency_(keys[r], byKey[keys[r]], rateKrwPerUsd);
    rows.push(row);

    if (row.billedUsd === null) usdComplete = false;
    else sumUsd += row.billedUsd;
    if (row.billedKrw === null) krwComplete = false;
    else sumKrw += row.billedKrw;
  }

  return {
    rows: rows,
    // 줄이 하나도 없으면 합계도 `null`이다 — `$0`은 "청구가 0원"이라는 뜻이 된다.
    totalUsd: keys.length > 0 && usdComplete ? sumUsd : null,
    totalKrw: keys.length > 0 && krwComplete ? sumKrw : null,
    hasData: matched > 0,
  };
}

/**
 * 한 구독의 실청구에서 **비어 있는 통화를 환율로 채운다.**
 * @param {string} subscriptionKey 구독 키
 * @param {{enteredUsd: number, enteredKrw: number, notes: string[]}} entered 입력된 금액
 * @param {number|null} rateKrwPerUsd 그 달 환율
 * @returns {Object} 채워진 실청구 한 줄
 */
function repo_fillBillingCurrency_(subscriptionKey, entered, rateKrwPerUsd) {
  var hasUsd = entered.enteredUsd > 0;
  var hasKrw = entered.enteredKrw > 0;
  var canConvert = rateKrwPerUsd !== null && rateKrwPerUsd > 0;

  var billedUsd = hasUsd ? entered.enteredUsd : null;
  var billedKrw = hasKrw ? entered.enteredKrw : null;
  var isUsdDerived = false;
  var isKrwDerived = false;

  if (!hasUsd && hasKrw && canConvert) {
    billedUsd = entered.enteredKrw / rateKrwPerUsd;
    isUsdDerived = true;
  }
  if (!hasKrw && hasUsd && canConvert) {
    billedKrw = entered.enteredUsd * rateKrwPerUsd;
    isKrwDerived = true;
  }

  return {
    subscriptionKey: subscriptionKey,
    label: config_subscriptionLabel(subscriptionKey),
    billedUsd: billedUsd,
    billedKrw: billedKrw,
    // 환산한 값인지. 화면이 "환산"임을 밝혀야 청구서 금액과 혼동하지 않는다.
    isUsdDerived: isUsdDerived,
    isKrwDerived: isKrwDerived,
    note: entered.notes.join(' / '),
  };
}
