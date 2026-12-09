/**
 * ===================================================================
 * 월별 환율 저장소 — `_환율`
 * ===================================================================
 * **월별로 저장하는 이유**: 11월 사용액을 오늘 환율로 환산하면 틀린다. 각 달의 금액은
 * **그 달의 환율**로 바꿔야 한다. 매달 1일에 한 번 받아 고정해 두면, 나중에 다시 조회해도
 * 같은 숫자가 나와 보고서가 흔들리지 않는다.
 *
 * 코드가 쓰는 탭이지만 사람이 손으로 고칠 수도 있다(제공사 장애 시 수기 입력).
 * 그래서 **덮어쓰기는 해당 월 한 행만** 한다.
 */

/** `_환율` 탭의 헤더 이름. */
var EXCHANGE_HEADERS = {
  MONTH: '적용월',
  CURRENCY: '통화',
  RATE: '매매기준율',
  QUOTED_DATE: '고시일자',
  SOURCE: '출처',
  FETCHED_AT: '수집시각',
};

/** 이 시스템이 다루는 통화. 지금은 USD 하나뿐이지만 열로 남겨 둔다. */
var EXCHANGE_CURRENCY_USD = 'USD';

/**
 * `_환율` 탭 전체를 읽는다.
 *
 * 탭이 없거나 비어도 **예외를 던지지 않는** 이유: 환율 수집 전에는 비어 있는 것이 정상이다.
 * 여기서 던지면 환율이 없다는 이유로 대시보드 전체가 열리지 않는다.
 * @returns {Object[]} `{month, currency, rateKrwPerUsd, quotedDate, source, fetchedAt}` 배열
 */
function repo_readExchangeRates() {
  var values;
  try {
    values = io_readAll(SHEET_NAMES.EXCHANGE_RATE);
  } catch (error) {
    Logger.log('환율 탭을 읽지 못했습니다: ' + (error && error.message));
    return [];
  }
  if (values.length < 2) return [];

  var index = io_buildHeaderIndex(values[0]);
  if (index[EXCHANGE_HEADERS.MONTH] === undefined) return [];

  var rows = [];
  for (var row = 1; row < values.length; row++) {
    var current = values[row];
    var month = lib_normalizeMonth(io_cell(current, index[EXCHANGE_HEADERS.MONTH])) || '';
    if (month === '') continue;

    var rate = lib_parseNumber(io_cell(current, index[EXCHANGE_HEADERS.RATE]));
    rows.push({
      month: month,
      currency: lib_cleanText(io_cell(current, index[EXCHANGE_HEADERS.CURRENCY]), 'USD'),
      // 범위를 벗어난 값은 담지 않는다. 환율 칸에 50이 들어가 있던 사례가 있다.
      rateKrwPerUsd: rate >= EXCHANGE_RATE_MIN && rate <= EXCHANGE_RATE_MAX ? rate : null,
      quotedDate: lib_cleanText(io_cell(current, index[EXCHANGE_HEADERS.QUOTED_DATE])),
      source: lib_cleanText(io_cell(current, index[EXCHANGE_HEADERS.SOURCE])),
      fetchedAt: repo_parseTimestamp_(io_cell(current, index[EXCHANGE_HEADERS.FETCHED_AT])),
    });
  }
  return rows;
}

/**
 * 특정 월의 환율을 찾는다. **없으면 직전 달로 거슬러 올라간다.**
 *
 * 거슬러 올라가는 이유: 수집이 한 번 실패한 달에 화면이 통째로 `—`가 되면 쓸 수 없다.
 * 대신 **어느 달의 환율을 썼는지**(`appliedMonth`) 함께 돌려줘, 화면이 그 사실을 밝힌다.
 * 조용히 다른 달 환율을 쓰면 숫자를 믿을 수 없게 된다.
 * @param {string} month `YYYY-MM`
 * @param {Object[]} [rows] 이미 읽어둔 환율 목록
 * @returns {{rateKrwPerUsd: (number|null), appliedMonth: string, source: string, isExact: boolean}} 조회 결과
 */
function repo_findExchangeRateForMonth(month, rows) {
  var all = rows || repo_readExchangeRates();

  var usable = [];
  for (var i = 0; i < all.length; i++) {
    if (all[i].currency !== EXCHANGE_CURRENCY_USD) continue;
    if (all[i].rateKrwPerUsd === null) continue;
    // 요청한 달보다 **미래** 환율은 쓰지 않는다. 그 달에 없던 값으로 환산하게 된다.
    if (all[i].month > month) continue;
    usable.push(all[i]);
  }

  if (usable.length === 0) {
    return { rateKrwPerUsd: null, appliedMonth: '', source: '', isExact: false };
  }

  usable.sort(function (a, b) {
    return a.month < b.month ? 1 : a.month > b.month ? -1 : 0;
  });

  var best = usable[0];
  return {
    rateKrwPerUsd: best.rateKrwPerUsd,
    appliedMonth: best.month,
    source: best.source,
    isExact: best.month === month,
  };
}

/**
 * 한 달의 환율을 기록한다. 같은 달·통화 행이 있으면 **그 행만** 갱신한다.
 *
 * 탭 전체를 다시 쓰지 않는 이유: 사람이 수기로 넣은 과거 행을 날리지 않기 위함이다
 * (제공사 장애 시 손으로 채울 수 있어야 한다).
 * @param {{month: string, rateKrwPerUsd: number, quotedDate: string, source: string}} entry 기록할 값
 * @returns {{action: string, rowNumber: number}} `inserted` 또는 `updated`
 * @throws {Error} 탭이 없거나 헤더가 없는 경우
 */
function repo_putExchangeRate(entry) {
  var sheet = ss_getSheet(SHEET_NAMES.EXCHANGE_RATE);
  if (sheet.getLastRow() === 0) {
    throw new Error(
      SHEET_NAMES.EXCHANGE_RATE + ' 탭에 헤더가 없습니다. `setupAutoSheets`를 먼저 실행하세요.',
    );
  }

  var width = Math.max(sheet.getLastColumn(), 1);
  var values = sheet.getDataRange().getValues();
  var index = io_buildHeaderIndex(values[0]);

  var row = [];
  for (var c = 0; c < width; c++) row.push('');
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.MONTH, entry.month);
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.CURRENCY, EXCHANGE_CURRENCY_USD);
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.RATE, entry.rateKrwPerUsd);
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.QUOTED_DATE, entry.quotedDate);
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.SOURCE, entry.source);
  repo_setIfPresent_(row, index, EXCHANGE_HEADERS.FETCHED_AT, new Date());

  for (var r = 1; r < values.length; r++) {
    var rowMonth = lib_normalizeMonth(io_cell(values[r], index[EXCHANGE_HEADERS.MONTH])) || '';
    var rowCurrency = lib_cleanText(io_cell(values[r], index[EXCHANGE_HEADERS.CURRENCY]), 'USD');
    if (rowMonth === entry.month && rowCurrency === EXCHANGE_CURRENCY_USD) {
      sheet.getRange(r + 1, 1, 1, width).setValues([row]);
      io_forgetCache();
      return { action: 'updated', rowNumber: r + 1 };
    }
  }

  var target = sheet.getLastRow() + 1;
  sheet.getRange(target, 1, 1, width).setValues([row]);
  io_forgetCache();
  return { action: 'inserted', rowNumber: target };
}
