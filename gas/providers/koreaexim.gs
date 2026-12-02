/**
 * ===================================================================
 * 환율 제공사 어댑터 — 한국수출입은행 Open API
 * ===================================================================
 * **왜 하나은행이 아닌가**: 하나은행은 공개 API를 제공하지 않는다. 고시환율 페이지를
 * 스크래핑하는 방법뿐인데, 그건 페이지 구조가 바뀌면 조용히 깨지고 CLAUDE.md 7절
 * ("외부 API 구조를 추측해서 구현하지 않는다")에도 어긋난다.
 * 한국수출입은행은 정부 기관이 운영하는 공식 Open API이고 **매매기준율**을 제공한다.
 *
 * **응답 구조 확인 완료 (2026-12-02)** — `debug_verifyExchangeApi()`로 실제 응답을 찍어
 * 아래 형태를 검증했다. USD 매매기준율 1,333.7 / 호스트 `oapi.koreaexim.go.kr`.
 *
 * ```json
 * [{"result":1,"cur_unit":"AED","ttb":"359.48","tts":"366.75","deal_bas_r":"363.12",
 *   "bkpr":"363","kftc_deal_bas_r":"363.12","cur_nm":"아랍에미리트 디르함"}, ...]
 * ```
 *
 * 공식 명세에서 확인된 사항
 *   - 인증키 발급: https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C
 *   - **일일 호출 한도 1,000회** — 우리는 월 1회 + 소급 수집이라 여유가 크다
 *   - **인증키는 2년마다 재동의가 필요하다.** 만료되면 조용히 실패하므로,
 *     트리거 실패가 `_감사로그`에 남는 것이 유일한 단서다 (운영 런북 항목)
 *   - 고시는 **일 단위**라 실시간 시세와 다르다. 월 기준값으로는 그게 맞다
 *
 * 검증된 응답 형태
 *   - 응답은 통화별 객체의 **배열**이다 (통화 수만큼 들어온다)
 *   - `result`가 처리 결과 코드다. **1이 성공**
 *   - `cur_unit`이 통화 코드(`USD`), `deal_bas_r`이 매매기준율
 *   - 금액은 `"1,333.70"`처럼 **쉼표가 들어갈 수 있는 문자열**이다
 *   - **주말·공휴일에는 데이터가 없다** (빈 배열)
 */

/**
 * 제공사 처리 결과 코드.
 *
 * `result`를 확인하는 이유: 인증 오류나 일일 한도 초과도 **같은 배열 형태**로 온다.
 * 그걸 "USD 항목 없음"으로만 보면 날짜 문제로 오인해 **10일을 거슬러 올라가며
 * 호출을 10번 낭비**한다. 코드를 보고 날짜 문제와 설정 문제를 가른다.
 *
 * 1만 실측으로 확인했고 나머지는 공개 자료 기준이라, 모르는 코드는 **설정 문제로
 * 분류**해 사람이 보게 한다 — 조용히 재시도하는 것보다 낫다.
 */
var KOREAEXIM_RESULT = {
  SUCCESS: 1,
  BAD_DATA_CODE: 2,
  BAD_AUTH_KEY: 3,
  DAILY_LIMIT_EXCEEDED: 4,
};

/**
 * 결과 코드를 사람이 읽을 사유로 바꾼다.
 * @param {number} code `result` 값
 * @returns {string} 사유 설명
 */
function provider_describeResultCode_(code) {
  if (code === KOREAEXIM_RESULT.BAD_DATA_CODE) return 'DATA 코드 오류 (AP01 확인 필요)';
  if (code === KOREAEXIM_RESULT.BAD_AUTH_KEY) {
    return '인증키 오류 — 키가 틀렸거나 **2년 재동의가 만료**됐을 수 있습니다';
  }
  if (code === KOREAEXIM_RESULT.DAILY_LIMIT_EXCEEDED) return '일일 호출 한도(1,000회) 초과';
  return '알 수 없는 결과 코드: ' + code;
}

/** 인증키를 담는 스크립트 속성 키. 시트 셀·코드에 두지 않는다 (CLAUDE.md 5절 1항). */
var KOREAEXIM_KEY_PROPERTY = 'KOREAEXIM_API_KEY';

/**
 * 호출할 호스트.
 *
 * `oapi` 하나만 두는 이유: 구 도메인(`www.koreaexim.go.kr`) **병행 가동이 2026-04-30에
 * 종료**됐다고 공식 명세가 공지했다. 폴백으로 남겨 두면 실패할 때마다 쓸모없는 호출이
 * 한 번 더 나가고, "둘 중 어느 쪽이 맞나"라는 질문을 코드에 남긴다.
 *
 * 배열로 둔 것은 제공사가 도메인을 또 옮길 때 줄만 늘리면 되게 하기 위함이다.
 */
var KOREAEXIM_HOSTS = ['https://oapi.koreaexim.go.kr'];

/** 환율 종류 코드. `AP01`이 환율, `AP02`가 대출금리다. */
var KOREAEXIM_DATA_CODE = 'AP01';

/**
 * 인증키를 읽는다. 없으면 **호출하지 않고 멈춘다.**
 *
 * 키 없이 호출하면 제공사가 빈 응답이나 오류 코드를 돌려주는데, 그게 "주말이라 없음"과
 * 구분되지 않아 원인을 찾기 어렵다. 여기서 먼저 끊는다.
 * @returns {string} 인증키
 * @throws {Error} 스크립트 속성에 키가 없는 경우
 */
function provider_requireExchangeKey_() {
  var key = PropertiesService.getScriptProperties().getProperty(KOREAEXIM_KEY_PROPERTY);
  if (!key) {
    throw new Error(
      '스크립트 속성 `' +
        KOREAEXIM_KEY_PROPERTY +
        '`가 없습니다. 한국수출입은행 Open API 인증키를 등록하세요.',
    );
  }
  return key;
}

/**
 * `Date`를 `YYYYMMDD`로 바꾼다. (API의 `searchdate` 형식)
 * @param {Date} date 대상 날짜
 * @returns {string} `YYYYMMDD`
 */
function provider_toSearchDate_(date) {
  return Utilities.formatDate(date, 'Asia/Seoul', 'yyyyMMdd');
}

/**
 * 하루치 환율을 조회한다.
 *
 * 응답을 느슨하게 파싱하는 이유: 구조가 미검증이라 필드가 하나만 달라도 전체가 죽으면
 * 원인을 알 수 없다. 배열이 아니거나 USD 항목이 없으면 **실패 사유를 담아 돌려주고**
 * 호출 측이 다른 날짜로 다시 시도하게 한다.
 * @param {Date} date 조회할 날짜
 * @returns {{ok: boolean, rateKrwPerUsd: (number|null), reason: string, host: string, rawSample: string}} 조회 결과
 * @throws {Error} 인증키가 없는 경우
 */
function provider_fetchExchangeRateOn(date) {
  var key = provider_requireExchangeKey_();
  var searchDate = provider_toSearchDate_(date);
  var lastReason = '';

  for (var h = 0; h < KOREAEXIM_HOSTS.length; h++) {
    var url =
      KOREAEXIM_HOSTS[h] +
      '/site/program/financial/exchangeJSON?authkey=' +
      encodeURIComponent(key) +
      '&searchdate=' +
      searchDate +
      '&data=' +
      KOREAEXIM_DATA_CODE;

    var response;
    try {
      // `muteHttpExceptions`로 4xx·5xx도 본문을 읽는다. 제공사가 오류를 본문에 담는 경우가 있다.
      response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    } catch (error) {
      lastReason = '요청 실패: ' + (error && error.message);
      continue;
    }

    var text = response.getContentText();
    var parsed = provider_parseExchangeResponse_(text);
    if (parsed.ok) {
      return {
        ok: true,
        rateKrwPerUsd: parsed.rateKrwPerUsd,
        reason: '',
        host: KOREAEXIM_HOSTS[h],
        rawSample: text.substring(0, 300),
      };
    }

    lastReason = parsed.reason;
    // 응답은 왔는데 USD가 없으면 **날짜 문제**이므로 다른 호스트를 시도해도 같다.
    if (parsed.isDateIssue) {
      return {
        ok: false,
        rateKrwPerUsd: null,
        reason: parsed.reason,
        host: KOREAEXIM_HOSTS[h],
        rawSample: text.substring(0, 300),
      };
    }
  }

  return { ok: false, rateKrwPerUsd: null, reason: lastReason, host: '', rawSample: '' };
}

/**
 * 응답 본문에서 USD 매매기준율을 뽑는다.
 *
 * `isDateIssue`를 구분하는 이유: "빈 배열(주말·공휴일)"과 "구조가 다름(연동 오류)"은
 * 대응이 다르다. 전자는 날짜를 거슬러 다시 조회하면 되고, 후자는 사람이 봐야 한다.
 * @param {string} text 응답 본문
 * @returns {{ok: boolean, rateKrwPerUsd: (number|null), reason: string, isDateIssue: boolean}} 파싱 결과
 */
function provider_parseExchangeResponse_(text) {
  var parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      rateKrwPerUsd: null,
      reason: 'JSON이 아닌 응답 (키 오류 또는 차단일 수 있음)',
      isDateIssue: false,
    };
  }

  if (!parsed || typeof parsed.length !== 'number') {
    return { ok: false, rateKrwPerUsd: null, reason: '배열이 아닌 응답', isDateIssue: false };
  }
  if (parsed.length === 0) {
    return {
      ok: false,
      rateKrwPerUsd: null,
      reason: '해당 날짜에 고시 환율이 없음 (주말·공휴일)',
      isDateIssue: true,
    };
  }

  // 오류 응답도 배열로 온다. 첫 항목의 `result`로 먼저 가른다.
  var firstResult = parsed[0] && parsed[0].result;
  if (typeof firstResult === 'number' && firstResult !== KOREAEXIM_RESULT.SUCCESS) {
    return {
      ok: false,
      rateKrwPerUsd: null,
      reason: provider_describeResultCode_(firstResult),
      // 날짜를 바꿔도 같은 결과다. 거슬러 올라가지 않고 즉시 멈춘다.
      isDateIssue: false,
    };
  }

  for (var i = 0; i < parsed.length; i++) {
    var entry = parsed[i];
    if (!entry || typeof entry.cur_unit !== 'string') continue;
    // `USD`로 시작하는지로 비교한다. 일부 통화는 `JPY(100)`처럼 단위가 붙어 온다.
    if (entry.cur_unit.indexOf('USD') !== 0) continue;

    var rate = lib_parseNumber(entry.deal_bas_r);
    if (!(rate > 0)) {
      return {
        ok: false,
        rateKrwPerUsd: null,
        reason: 'USD 항목의 deal_bas_r을 숫자로 읽지 못함: ' + entry.deal_bas_r,
        isDateIssue: false,
      };
    }
    return { ok: true, rateKrwPerUsd: rate, reason: '', isDateIssue: false };
  }

  return {
    ok: false,
    rateKrwPerUsd: null,
    reason: '응답에 USD 항목이 없음 (' + parsed.length + '건 수신)',
    isDateIssue: true,
  };
}

/**
 * 기준일부터 거슬러 올라가며 **고시가 있는 가장 가까운 날**의 환율을 찾는다.
 *
 * 왜 거슬러 올라가는가: 매달 1일에 수집하는데 1일이 주말이나 공휴일이면 고시가 없다.
 * 그 경우 직전 영업일 환율이 그 달의 기준으로 타당하다. 미래로 가지 않는 이유는,
 * 과거 달을 소급 수집할 때 **그 달에 없던 환율을 쓰게 되기** 때문이다.
 * @param {Date} fromDate 기준일 (보통 해당 월 1일)
 * @param {number} [maxBackDays] 최대 역산 일수. 기본 10일 (연휴를 덮는다)
 * @returns {{ok: boolean, rateKrwPerUsd: (number|null), quotedDate: string, reason: string, host: string, attempts: number}} 조회 결과
 * @throws {Error} 인증키가 없는 경우
 */
function provider_findNearestExchangeRate(fromDate, maxBackDays) {
  var limit = maxBackDays > 0 ? maxBackDays : 10;
  var cursor = new Date(fromDate.getTime());
  var lastReason = '';

  for (var attempt = 1; attempt <= limit; attempt++) {
    var result = provider_fetchExchangeRateOn(cursor);
    if (result.ok) {
      return {
        ok: true,
        rateKrwPerUsd: result.rateKrwPerUsd,
        quotedDate: provider_toSearchDate_(cursor),
        reason: '',
        host: result.host,
        attempts: attempt,
      };
    }

    lastReason = result.reason;
    cursor = new Date(cursor.getTime() - 86400000);
  }

  return {
    ok: false,
    rateKrwPerUsd: null,
    quotedDate: '',
    reason: limit + '일을 거슬러도 고시를 찾지 못함 — 마지막 사유: ' + lastReason,
    host: '',
    attempts: limit,
  };
}
