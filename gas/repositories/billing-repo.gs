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
 * 실청구 내역을 구독키별 합계로 모은다.
 *
 * 같은 구독·같은 달이 여러 행으로 나뉠 수 있어(추가 청구·조정) 합산한다.
 * @param {string} month `YYYY-MM`
 * @returns {{bySubscription: Object, totalUsd: number, totalKrw: number, hasData: boolean}} 집계 결과
 */
function repo_summarizeBilling(month) {
  var entries = repo_readBilling(month);
  var bySubscription = {};
  var totalUsd = 0;
  var totalKrw = 0;

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (!bySubscription[entry.subscriptionKey]) {
      bySubscription[entry.subscriptionKey] = { billedUsd: 0, billedKrw: 0, notes: [] };
    }
    bySubscription[entry.subscriptionKey].billedUsd += entry.billedUsd;
    bySubscription[entry.subscriptionKey].billedKrw += entry.billedKrw;
    if (entry.note !== '') bySubscription[entry.subscriptionKey].notes.push(entry.note);

    totalUsd += entry.billedUsd;
    totalKrw += entry.billedKrw;
  }

  return {
    bySubscription: bySubscription,
    totalUsd: totalUsd,
    totalKrw: totalKrw,
    hasData: entries.length > 0,
  };
}
