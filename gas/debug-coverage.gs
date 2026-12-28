/**
 * ===================================================================
 * 집계 커버리지 진단 — 로우데이터가 어디서 끊겼는지 찍는다
 * ===================================================================
 *
 * 왜 필요한가: "로우데이터는 있는데 사용량 분석이 비었다"는 증상은 원인이 여러 갈래다.
 * ① 탭을 못 읽었다 ② 그 달 행이 없다 ③ 집계는 됐는데 구독 키가 탭 필터와 안 맞는다
 * ④ 집계는 됐는데 금액이 0이다. 넷은 **해야 할 일이 전혀 다른데** 화면에서는 똑같이
 * "비어 있음"으로 보인다.
 *
 * 그래서 같은 달을 **세 지점에서** 세어 나란히 찍는다 —
 * 사용량 탭 / `_집계_월별` / `_집계_개인월별`. 어느 칸에서 숫자가 사라지는지가 답이다.
 *
 * 이 함수는 **아무것도 바꾸지 않는다.**
 */

/**
 * 사용량 탭 → 월별 집계 → 개인 집계로 이어지는 행 수를 찍는다.
 * @param {string} [month] `YYYY-MM`. 생략하면 직전 달
 * @returns {void}
 */
function debug_inspectRollupCoverage(month) {
  var target = lib_normalizeMonth(month) || svc_previousMonth_(lib_normalizeMonth(new Date()));
  Logger.log('=== 집계 커버리지 (v' + APP_VERSION + ') ===');
  Logger.log('대상 월: ' + target + ' · 아무것도 바꾸지 않습니다.');
  Logger.log('');

  var monthly = repo_readMonthlyRollup({ month: target });
  var person = repo_readPersonRollup({ month: target });

  var sheets = config_listUsageSheets();
  for (var s = 0; s < sheets.length; s++) {
    debug_printSheetCoverage_(sheets[s], target, monthly, person);
    Logger.log('');
  }

  debug_printTabCoverage_(person);
  Logger.log('');
  debug_printMonthCoverage_();
  Logger.log('— 끝 —');
}

/**
 * **탭별로 어느 달이 비는지** 찍는다.
 *
 * 한 달만 보면 못 찾는 것이 있다: 그 달은 멀정한데 **다른 달이 통째로 비어
 * 있는** 경우다. 화면에서는 월을 바꾸지 않는 한 드러나지 않아,
 * "월별로 집계가 안 된다"는 말의 정체가 여기일 수 있다.
 *
 * 사용량 탭의 월과 개인 집계의 월을 **나란히** 둔다 — 로우데이터가 없는
 * 달과 로우데이터는 있는데 집계가 안 된 달은 할 일이 전혀 다르다.
 * @returns {void}
 */
function debug_printMonthCoverage_() {
  Logger.log('■ 달별 커버리지 (로우 → 개인 집계)');

  var months = repo_listUsageMonths();
  if (months.length === 0) {
    Logger.log('  사용량 탭에 월이 하나도 없습니다.');
    return;
  }

  var groups = config_listGroups();
  var sheets = config_listUsageSheets();

  for (var g = 0; g < groups.length; g++) {
    var keys = {};
    var list = config_keysForGroup(groups[g].groupKey);
    for (var k = 0; k < list.length; k++) keys[list[k]] = true;

    var sheetName = config_usageSheetForGroup(groups[g].groupKey);
    var parts = [];

    for (var m = 0; m < months.length; m++) {
      var rawCount = 0;
      try {
        rawCount = repo_readUsageSheet(sheetName, months[m]).length;
      } catch (error) {
        rawCount = -1; // 못 읽음. 0과 구분한다 — 둘은 할 일이 다르다.
      }
      var rollupCount = debug_countByKey_(repo_readPersonRollup({ month: months[m] }), keys);
      parts.push(
        months[m].substring(5) + ':' + (rawCount < 0 ? 'X' : rawCount) + '→' + rollupCount,
      );
    }

    Logger.log('  ' + groups[g].label);
    Logger.log('     ' + parts.join('  '));
  }

  Logger.log('  (월:로우→개인 · `X`는 탭을 못 읽은 것)');
  if (sheets.length !== groups.length) {
    Logger.log('  ※ 구독 그룹 ' + groups.length + '개 / 사용량 탭 ' + sheets.length + '개');
  }
}

/**
 * 사용량 탭 하나의 커버리지를 찍는다.
 * @param {string} sheetName 사용량 탭 이름
 * @param {string} month `YYYY-MM`
 * @param {Object[]} monthly 월별 집계 행
 * @param {Object[]} person 개인 집계 행
 * @returns {void}
 */
function debug_printSheetCoverage_(sheetName, month, monthly, person) {
  Logger.log('■ ' + sheetName);

  var rows;
  try {
    rows = repo_readUsageSheet(sheetName, month);
  } catch (error) {
    // 여기서 끊기면 그 탭은 **두 집계 모두에서 통째로 빠진다.** 가장 먼저 봐야 할 줄이다.
    Logger.log('  ❌ 못 읽음 — ' + error.message);
    return;
  }

  var keys = {};
  var subs = config_findBySheet(sheetName);
  for (var i = 0; i < subs.length; i++) {
    keys[subs[i].key] = true;
    keys[subs[i].groupKey] = true;
  }
  // 등급을 가리지 못한 행은 탭 이름 그대로 기록될 수 있다. 그것도 이 탭의 몫이다.
  keys[sheetName] = true;

  Logger.log(
    '  로우 ' +
      rows.length +
      '행 → 월별 ' +
      debug_countByKey_(monthly, keys) +
      '행 · 개인 ' +
      debug_countByKey_(person, keys) +
      '행',
  );

  var spend = 0;
  var requests = 0;
  for (var r = 0; r < rows.length; r++) {
    spend += rows[r].spendUsd;
    requests += rows[r].requests;
  }
  Logger.log('  로우 합계: $' + spend.toFixed(2) + ' · 요청 ' + requests);
  debug_printRowShape_(rows);
  debug_printPersonKeys_(person, keys);

  if (rows.length > 0 && debug_countByKey_(person, keys) === 0) {
    Logger.log('  ⚠ 로우는 있는데 개인 집계가 0행입니다 — 재집계가 필요하거나 키가 안 맞습니다.');
  }
}

/**
 * 로우데이터의 **모양**을 찍는다 — 몇 명이 몇 행에 흩어져 있는지.
 *
 * 왜 행 수만으로는 부족한가 (2026-12-28): `로우 223행 → 개인 19행`만 보고는
 * **223행이 몇 사람의 것인지** 알 수 없다. 한 사람이 제품×모델 조합으로 223행을
 * 만든 것과, 20명이 나눠 쓴 것은 같은 숫자로 보이는데 **할 일이 정반대다** —
 * 앞은 제공사가 사람을 안 주는 것이고, 뒤는 집계가 사람을 잃은 것이다.
 *
 * 요청이 한 사람에게 쏠렸는지도 함께 찍는다. 활성 사용자가 1명으로 나올 때
 * "정말 한 명이 다 썼다"와 "나머지 행의 요청수가 비었다"를 가른다.
 *
 * 이메일은 가려서 찍는다 (§5.7) — 로그는 복사돼 어디로든 간다.
 * @param {Object[]} rows 사용량 행
 * @returns {void}
 */
function debug_printRowShape_(rows) {
  if (rows.length === 0) return;

  var emails = {};
  var withRequests = 0;
  var byEmail = {};
  var totalRequests = 0;

  for (var i = 0; i < rows.length; i++) {
    emails[rows[i].accountEmail] = true;
    if (rows[i].requests > 0) withRequests += 1;
    byEmail[rows[i].accountEmail] = (byEmail[rows[i].accountEmail] || 0) + rows[i].requests;
    totalRequests += rows[i].requests;
  }

  Logger.log(
    '  로우 모양: 이메일 ' +
      Object.keys(emails).length +
      '종 · 요청>0 인 행 ' +
      withRequests +
      '개 / ' +
      rows.length +
      '행',
  );

  if (totalRequests === 0) return;

  var topEmail = '';
  var topRequests = 0;
  var emailKeys = Object.keys(byEmail);
  for (var e = 0; e < emailKeys.length; e++) {
    if (byEmail[emailKeys[e]] > topRequests) {
      topRequests = byEmail[emailKeys[e]];
      topEmail = emailKeys[e];
    }
  }

  Logger.log(
    '     요청 상위 1명: ' +
      lib_maskEmail(topEmail) +
      ' ' +
      topRequests +
      '건 (' +
      Math.round((topRequests / totalRequests) * 1000) / 10 +
      '%)',
  );
}

/**
 * 개인 집계가 **어떤 구독 키로** 들어갔는지 찍는다.
 *
 * 왜 필요한가 (2026-12-28): 사용량 탭을 등급이 다른 구독이 공유하면
 * (`Claude_팀프리미엄` → 프리미엄·스탠다드) 명부 좌석으로 등급을 가린다. 못 가린
 * 행은 **그룹 키**로 기록되는데, 좌석 현황 표의 `사용 인원`은 구독 키로만 세므로
 * 그 행은 **어느 줄에도 안 잡힌다.** 합계는 맞고 줄만 비어 보인다.
 *
 * 키마다 `요청>0`인 행 수를 함께 센다 — 좌석 요금 행(요청 0, Q-21)과 실제 사용 행이
 * 같은 키에 섞여 있어, 행 수만으로는 "집계는 됐는데 아무도 안 썼다"를 분간할 수 없다.
 * @param {Object[]} person 개인 집계 행
 * @param {Object<string, boolean>} keys 이 탭에 속하는 구독 키 집합
 * @returns {void}
 */
function debug_printPersonKeys_(person, keys) {
  var counts = {};
  var active = {};

  for (var i = 0; i < person.length; i++) {
    var key = person[i].subscriptionKey;
    if (!keys[key]) continue;
    counts[key] = (counts[key] || 0) + 1;
    if (person[i].requests > 0) active[key] = (active[key] || 0) + 1;
  }

  var found = Object.keys(counts).sort();
  if (found.length === 0) return;

  var parts = [];
  for (var f = 0; f < found.length; f++) {
    parts.push(found[f] + ' ' + counts[found[f]] + '행(요청>0 ' + (active[found[f]] || 0) + ')');
  }
  Logger.log('  개인 집계 키: ' + parts.join(' · '));
}

/**
 * 집계 행 중 주어진 구독 키 집합에 속하는 행 수를 센다.
 * @param {Object[]} rows 집계 행
 * @param {Object<string, boolean>} keys 구독 키 집합
 * @returns {number} 행 수
 */
function debug_countByKey_(rows, keys) {
  var count = 0;
  for (var i = 0; i < rows.length; i++) {
    if (keys[rows[i].subscriptionKey]) count++;
  }
  return count;
}

/**
 * **화면 탭 기준으로** 몇 행이 보이는지 찍는다.
 *
 * 탭마다 따로 세는 이유: 집계 탭에 행이 있어도 `config_keysForGroup`이 그 구독 키를
 * 포함하지 않으면 화면에서는 빈 표가 된다. 집계가 안 된 것과 **걸러진 것**은 다르다.
 * @param {Object[]} person 개인 집계 행
 * @returns {void}
 */
function debug_printTabCoverage_(person) {
  Logger.log('■ 화면 탭에서 보이는 행 수');

  var groups = config_listGroups();
  for (var g = 0; g < groups.length; g++) {
    var keys = {};
    var list = config_keysForGroup(groups[g].groupKey);
    for (var k = 0; k < list.length; k++) keys[list[k]] = true;

    var count = debug_countByKey_(person, keys);
    var spend = 0;
    for (var i = 0; i < person.length; i++) {
      if (keys[person[i].subscriptionKey]) spend += person[i].spendUsd;
    }
    Logger.log('  ' + groups[g].label + ': ' + count + '행 · $' + spend.toFixed(2));
  }

  // 어느 탭에도 안 잡히는 키가 있으면 그 금액은 **전체 탭에만** 보인다.
  var orphan = {};
  for (var p = 0; p < person.length; p++) {
    var found = false;
    for (var gg = 0; gg < groups.length; gg++) {
      if (config_keysForGroup(groups[gg].groupKey).indexOf(person[p].subscriptionKey) > -1) {
        found = true;
        break;
      }
    }
    if (!found) orphan[person[p].subscriptionKey] = (orphan[person[p].subscriptionKey] || 0) + 1;
  }

  var orphanKeys = Object.keys(orphan);
  if (orphanKeys.length === 0) return;

  Logger.log('  ⚠ 어느 탭에도 속하지 않는 구독 키:');
  for (var o = 0; o < orphanKeys.length; o++) {
    Logger.log('     ' + orphanKeys[o] + ' — ' + orphan[orphanKeys[o]] + '행');
  }
}
