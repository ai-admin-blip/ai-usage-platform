/**
 * ===================================================================
 * 설정 저장소 — `API연동` / `시트_내보내기` / `요약`
 * ===================================================================
 */

/**
 * `API연동` 탭을 "그룹 → (항목 → 값)" 형태로 읽는다.
 *
 * 2단 헤더(1행 = 구독 그룹, 2행 = `항목`/`값`)에 **구독마다 2열씩** 배치된 구조라
 * 일반 표처럼 읽을 수 없다. 그룹별로 `항목` 열과 `값` 열 쌍을 찾아 세로로 훑는다.
 * @returns {Object<string, Object<string, *>>} 그룹 이름 → (항목 이름 → 값)
 */
function repo_readApiConfig() {
  var values = io_readAll(SHEET_NAMES.API_CONFIG);
  if (values.length < 3) return {};

  var grouped = io_buildGroupedHeaderIndex(values[0], values[1]);
  var config = {};

  Object.keys(grouped).forEach(function (groupName) {
    var itemCol = grouped[groupName]['항목'];
    var valueCol = grouped[groupName]['값'];
    if (itemCol === undefined || valueCol === undefined) return;

    var entries = {};
    for (var row = 2; row < values.length; row++) {
      var itemName = lib_cleanText(io_cell(values[row], itemCol));
      if (itemName === '') continue;
      entries[itemName] = io_cell(values[row], valueCol);
    }
    config[groupName] = entries;
  });

  return config;
}

/**
 * 설정 항목명을 비교 가능한 형태로 정규화한다.
 *
 * `API연동`의 항목명이 구독마다 제각각이고(Q-13), 공백·언더스코어·괄호 표기가 섞여 있어
 * 원문 비교로는 매칭에 실패한다. 예: `프리미엄 1인당한도_USD` / `프리미엄_1인당한도_USD` /
 * `프리미엄 1인당 한도 (USD)` 는 모두 같은 항목이다.
 * @param {*} raw 원본 항목명
 * @returns {string} 공백·언더스코어·괄호를 제거하고 소문자로 맞춘 키
 */
function lib_normalizeConfigKey(raw) {
  return lib_cleanText(raw)
    .replace(/[\s_()\[\]{}]/g, '')
    .toLowerCase();
}

/**
 * 설정 값 하나를 찾는다.
 *
 * 성공/실패 이유를 함께 돌려주는 이유: "그룹을 못 찾음"과 "항목을 못 찾음"은
 * 고쳐야 할 곳이 완전히 다른데, 같은 메시지로 뭉뚱그리면 원인 파악에 한 번 더 왕복이 생긴다.
 * @param {string} groupName `API연동` 1행의 그룹 헤더
 * @param {string} itemName 찾을 항목명
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {{found: boolean, value: *, reason: string, availableItems: string[]}} 조회 결과
 */
function repo_findConfigValue(groupName, itemName, apiConfig) {
  var config = apiConfig || repo_readApiConfig();
  var group = config[groupName];

  /*
    그룹 이름도 정규화해서 한 번 더 찾는다 (2026-12-04).
    왜: 전에는 원문 일치만 봤는데, 시트에 `Claude Team Premium _teammint`처럼 **공백 하나**가
    끼어 있으면 그대로 못 찾고 좌석수·한도가 조용히 null이 됐다. 항목명은 이미 정규화해
    비교하면서 그룹 이름만 원문으로 본 것이 앞뒤가 맞지 않았다.
    단어 자체가 다른 경우(`Claude Team` ↔ `Claude Team Premium`)는 이걸로도 못 찾는다.
    그때는 `reason`이 있는 그룹 목록을 알려주므로 레지스트리를 고치면 된다.
  */
  if (!group) {
    var wantedGroup = lib_normalizeConfigKey(groupName);
    var groupNames = Object.keys(config);
    for (var g = 0; g < groupNames.length; g++) {
      if (lib_normalizeConfigKey(groupNames[g]) === wantedGroup) {
        group = config[groupNames[g]];
        break;
      }
    }
  }

  if (!group) {
    return {
      found: false,
      value: null,
      reason: '그룹 없음: `' + groupName + '` (있는 그룹: ' + Object.keys(config).join(' / ') + ')',
      availableItems: [],
    };
  }

  var itemNames = Object.keys(group);

  // 1차: 원문 일치, 2차: 정규화 일치 (표기 차이를 흡수한다)
  if (group[itemName] !== undefined && lib_cleanText(group[itemName]) !== '') {
    return { found: true, value: group[itemName], reason: '', availableItems: itemNames };
  }

  var wanted = lib_normalizeConfigKey(itemName);
  for (var i = 0; i < itemNames.length; i++) {
    if (lib_normalizeConfigKey(itemNames[i]) === wanted) {
      var value = group[itemNames[i]];
      if (lib_cleanText(value) === '') {
        return {
          found: false,
          value: null,
          reason: '항목은 있으나 값이 비어 있음: `' + itemNames[i] + '`',
          availableItems: itemNames,
        };
      }
      return { found: true, value: value, reason: '', availableItems: itemNames };
    }
  }

  return {
    found: false,
    value: null,
    reason: '항목 없음: `' + itemName + '`',
    availableItems: itemNames,
  };
}

/**
 * 구독의 1인당 한도(USD)를 돌려준다.
 *
 * 레지스트리의 `configGroup`·`limitItem`을 쓰고 항목명은 정규화해 비교하므로,
 * `API연동`의 표기가 통일되지 않아도(Q-13) 동작한다.
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {Object} [apiConfig] 이미 읽어둔 설정. 생략하면 새로 읽는다
 * @returns {number|null} 한도 USD. 설정이 없으면 null
 */
function repo_getSubscriptionLimitUsd(subscriptionKey, apiConfig) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub) return null;

  var found = repo_findConfigValue(sub.configGroup, sub.limitItem, apiConfig);
  return found.found ? lib_parseNumber(found.value) : null;
}

/**
 * 구독의 한도 조회 결과를 이유와 함께 돌려준다. 구조 점검에서 쓴다.
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {{found: boolean, value: *, reason: string, availableItems: string[]}} 조회 결과
 */
function repo_describeSubscriptionLimit(subscriptionKey, apiConfig) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub) {
    return { found: false, value: null, reason: '알 수 없는 구독 키', availableItems: [] };
  }
  return repo_findConfigValue(sub.configGroup, sub.limitItem, apiConfig);
}

/** USD→KRW 환율로 납득 가능한 범위. 이 밖의 값은 오입력으로 본다. */
var EXCHANGE_RATE_MIN = 500;
/** 상동. 상한. */
var EXCHANGE_RATE_MAX = 5000;

/**
 * `API연동`에 적힌 환율 값들을 전부 모아 타당성과 함께 돌려준다.
 *
 * 왜 범위 검사를 하는가:
 * 실제로 `실시간환율` 칸에 `50`이 들어간 적이 있다(한도 값이 행으로 밀려 들어간 것으로 보임).
 * 그대로 쓰면 원화 환산이 26배 틀리는데, 숫자만 보고는 알아채기 어렵다.
 * 그래서 범위를 벗어난 값은 **쓰지 않고 따로 보고**한다.
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {{valid: Object[], invalid: Object[]}} 타당한 값과 범위를 벗어난 값
 */
function repo_describeExchangeRates(apiConfig) {
  var config = apiConfig || repo_readApiConfig();
  var groupNames = Object.keys(config);
  var valid = [];
  var invalid = [];

  for (var i = 0; i < groupNames.length; i++) {
    var raw = config[groupNames[i]]['실시간환율'];
    if (raw === undefined || lib_cleanText(raw) === '') continue;

    var rate = lib_parseNumber(raw);
    var entry = { group: groupNames[i], rate: rate };
    if (rate >= EXCHANGE_RATE_MIN && rate <= EXCHANGE_RATE_MAX) valid.push(entry);
    else invalid.push(entry);
  }

  return { valid: valid, invalid: invalid };
}

/**
 * 적용 환율(USD→KRW)을 돌려준다.
 *
 * 환율은 구독과 무관한 값인데 `API연동`에는 블록마다 중복으로 적혀 있다.
 * 타당한 값 중 **중앙값**을 쓴다. 한 칸이 잘못 입력돼도 결과가 휘둘리지 않게 하기 위함이다.
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {number|null} 환율. 타당한 값이 하나도 없으면 null
 */
function repo_getExchangeRate(apiConfig) {
  var rates = repo_describeExchangeRates(apiConfig).valid;
  if (rates.length === 0) return null;

  var sorted = rates
    .map(function (entry) {
      return entry.rate;
    })
    .sort(function (a, b) {
      return a - b;
    });

  var middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * 구독의 계약 좌석수를 돌려준다.
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {number|null} 좌석수. 설정이 없으면 null
 */
function repo_getSubscriptionSeatTotal(subscriptionKey, apiConfig) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub || !sub.seatTotalItem) return null;

  var found = repo_findConfigValue(sub.configGroup, sub.seatTotalItem, apiConfig);
  return found.found ? lib_parseNumber(found.value) : null;
}

/**
 * 좌석수 조회 결과를 **이유와 함께** 돌려준다.
 *
 * 왜 이유가 필요한가: `API연동`의 그룹 헤더는 정규화 없이 원문으로 찾는다. 시트에서
 * 이름을 한 글자 고치면 좌석수가 조용히 `null`이 되고, 화면에는 그냥 `0석`으로 보인다.
 * "설정을 못 찾았다"와 "좌석이 0석이다"는 전혀 다른 상황이므로 구분해서 알려야 한다.
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {{seatTotal: number|null, reason: string}} 좌석수와 못 찾은 이유
 */
function repo_describeSubscriptionSeatTotal(subscriptionKey, apiConfig) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub || !sub.seatTotalItem) {
    return { seatTotal: null, reason: '좌석수 항목이 정의되지 않은 구독' };
  }

  var found = repo_findConfigValue(sub.configGroup, sub.seatTotalItem, apiConfig);
  if (!found.found) return { seatTotal: null, reason: found.reason };
  return { seatTotal: lib_parseNumber(found.value), reason: '' };
}

/**
 * 구독의 **할당 좌석수**를 돌려준다 (실제로 사람에게 배정된 시트 수).
 *
 * 계약 좌석수와 나누는 이유: 도입률의 분모는 **배정된 좌석**이어야 한다.
 * Claude Enterprise는 420석을 계약했지만 실제 배정은 407석이고, 나머지 13석은
 * 아직 아무에게도 주지 않은 여유분이다. 계약 좌석으로 나누면 "배정받고도 안 쓰는
 * 사람"과 "아직 배정하지 않은 좌석"이 한 숫자에 섞여 어느 쪽 문제인지 알 수 없다.
 *
 * 등급별 구독(Claude Team 등)은 `API연동`에 할당 항목이 따로 없어 `null`이 된다.
 * 그 경우 호출부가 계약 좌석수로 되돌아간다.
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {Object} [apiConfig] 이미 읽어둔 설정
 * @returns {number|null} 할당 좌석수. 항목이 없거나 못 찾으면 null
 */
function repo_getSubscriptionSeatAssigned(subscriptionKey, apiConfig) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub || !sub.seatAssignedItem) return null;

  var found = repo_findConfigValue(sub.configGroup, sub.seatAssignedItem, apiConfig);
  return found.found ? lib_parseNumber(found.value) : null;
}

/**
 * `시트_내보내기` 탭에서 공식 본부 목록과 대상 시트 URL을 읽는다.
 *
 * 이 목록이 **본부 자동 매칭의 정답지**다 (`docs/05-org-mapping.md`).
 * @returns {Object[]} `{division, url}` 배열
 */
function repo_listExportTargets() {
  var values = io_readAll(SHEET_NAMES.EXPORT_MAP);
  if (values.length < 2) return [];

  var targets = [];
  for (var row = 1; row < values.length; row++) {
    var division = lib_cleanText(io_cell(values[row], 0));
    if (division === '') continue;
    targets.push({ division: division, url: lib_cleanText(io_cell(values[row], 1)) });
  }
  return targets;
}

/**
 * 공식 본부 이름만 배열로 돌려준다.
 * @returns {string[]} 본부명 배열
 */
function repo_listOfficialDivisions() {
  return repo_listExportTargets().map(function (target) {
    return target.division;
  });
}

/**
 * `요약` 탭을 읽는다.
 *
 * 구독이 열, 항목이 행인 전치 구조이고 `계약기간`·`사용자수`가 **등급 2개 열에 걸쳐 병합**되어
 * 있어 두 번째 열이 빈 값으로 읽힌다. 그래서 행마다 왼쪽 값을 승계시킨 뒤 읽는다.
 * @returns {Object<string, Object<string, *>>} 구독 표시명 → (항목 → 값)
 */
function repo_readSummary() {
  var values = io_readAll(SHEET_NAMES.SUMMARY);
  if (values.length < 2) return {};

  var labels = values[0];
  var summary = {};

  for (var row = 1; row < values.length; row++) {
    var filled = io_fillMergedRow(values[row]);
    var itemName = lib_cleanText(values[row][0]);
    if (itemName === '') continue;

    for (var col = 1; col < labels.length; col++) {
      var label = lib_cleanText(labels[col]);
      if (label === '') continue;
      if (!summary[label]) summary[label] = {};
      summary[label][itemName] = filled[col];
    }
  }
  return summary;
}

/**
 * `API연동` 탭의 한 항목 **값 칸**에 써 넣는다.
 *
 * 그룹·항목 이름으로 셀을 찾는 이유: 열 위치를 박아두면 시트에서 구독을 하나 끼워 넣는
 * 순간 **엉뚱한 구독의 값을 덮는다.** 읽을 때와 같은 방식으로 찾는다.
 *
 * 값 칸은 항목 칸의 **바로 오른쪽**이다 (`항목`/`값` 두 열이 한 쌍, `docs/04-sheet-spec.md` §9).
 * @param {string} subscriptionKey 구독 레지스트리 키
 * @param {string} itemName 항목명 (`할당시트수` 등)
 * @param {*} value 써 넣을 값
 * @returns {{row: number, column: number}} 쓴 셀 좌표
 * @throws {Error} 구독·그룹·항목을 찾지 못한 경우
 */
function repo_writeConfigValue(subscriptionKey, itemName, value) {
  var sub = config_findSubscription(subscriptionKey);
  if (!sub) throw new Error('레지스트리에 없는 구독입니다: ' + subscriptionKey);

  var sheet = ss_getSheet(SHEET_NAMES.API_CONFIG);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  if (lastRow < 3) throw new Error(SHEET_NAMES.API_CONFIG + ' 탭에 설정 행이 없습니다.');

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var groupRow = io_fillMergedRow(values[0]);
  var wantedGroup = lib_normalizeConfigKey(sub.configGroup);
  var wantedItem = lib_normalizeConfigKey(itemName);

  for (var col = 0; col < lastCol; col++) {
    if (lib_normalizeConfigKey(lib_cleanText(groupRow[col])) !== wantedGroup) continue;

    // 그 그룹의 열 쌍 안에서 항목명이 일치하는 행을 찾는다.
    for (var row = 2; row < lastRow; row++) {
      if (lib_normalizeConfigKey(lib_cleanText(values[row][col])) !== wantedItem) continue;
      // 시트 좌표는 1부터. 값 칸은 항목 칸의 오른쪽이다.
      sheet.getRange(row + 1, col + 2).setValue(value);
      io_forgetCache();
      return { row: row + 1, column: col + 2 };
    }
  }

  throw new Error('`' + sub.configGroup + '` 그룹에서 항목 `' + itemName + '`를 찾을 수 없습니다.');
}
