/**
 * ===================================================================
 * 진단 함수 — 데이터 들여다보기
 * ===================================================================
 * `gas/debug.gs`와 같은 용도이며, 300줄 제한 때문에 나눈 것뿐이다.
 * 여기에는 **시트를 변경하지 않고 내용만 보여주는** 함수를 모은다.
 *
 * 실행 순서: debug_checkOrgMapping → debug_inspectMembers → debug_inspectUsage
 */

/**
 * ④ 본부 사전이 명부를 얼마나 덮고 있는지 점검한다. **시트를 변경하지 않는다.**
 * @returns {void}
 */
function debug_checkOrgMapping() {
  var result = svc_checkOrgMappingCoverage();

  Logger.log('=== 본부 사전 커버리지 ===');
  Logger.log(
    '재직자 ' +
      result.total +
      '명 중 ' +
      result.resolved +
      '명 분류 / 미지정 ' +
      result.unassigned +
      '명',
  );

  Logger.log('--- 본부별 인원 ---');
  var divisionNames = Object.keys(result.byDivision).sort(function (a, b) {
    return result.byDivision[b] - result.byDivision[a];
  });
  for (var i = 0; i < divisionNames.length; i++) {
    Logger.log('  ' + divisionNames[i] + ': ' + result.byDivision[divisionNames[i]] + '명');
  }

  Logger.log('--- 사전에 없는 값 (추가 필요) ---');
  if (result.unmapped.length === 0) {
    Logger.log('  없음 ✅');
  } else {
    for (var u = 0; u < result.unmapped.length; u++) {
      var item = result.unmapped[u];
      Logger.log(
        '  [' +
          (item.kind === 'division' ? '본부' : '부서') +
          '] ' +
          item.value +
          ' — ' +
          item.headcount +
          '명',
      );
    }
  }

  Logger.log('--- 사전에는 있으나 `시트_내보내기`에 없는 본부 ---');
  if (result.missingInExportMap.length === 0) {
    Logger.log('  없음 ✅');
  } else {
    for (var m = 0; m < result.missingInExportMap.length; m++) {
      Logger.log('  ⚠️ ' + result.missingInExportMap[m] + ' — 내보내기 대상 시트가 없습니다');
    }
  }

  Logger.log('--- 사전 중복(먼저 기재된 본부가 채택됨) ---');
  if (result.conflicts.length === 0) {
    Logger.log('  없음 ✅');
  } else {
    for (var c = 0; c < result.conflicts.length; c++) {
      var conflict = result.conflicts[c];
      Logger.log(
        '  ⚠️ ' +
          conflict.value +
          ' → 채택 [' +
          conflict.keptDivision +
          '] / 무시 [' +
          conflict.ignoredDivision +
          ']',
      );
    }
  }
}

/**
 * ④-1 본부 사전 내용을 그대로 보여준다.
 * @returns {void}
 */
function debug_inspectOrgMapping() {
  var rows = svc_listDivisionDictionary();

  Logger.log('=== 본부 사전 (' + rows.length + '개 본부) ===');
  for (var i = 0; i < rows.length; i++) {
    Logger.log('');
    Logger.log('[' + rows[i].division + ']  (' + rows[i].rowIndex + '행)');
    Logger.log(
      '  본부 별칭(' + rows[i].aliases.length + '): ' + (rows[i].aliases.join(' / ') || '없음'),
    );
    Logger.log(
      '  부서(' + rows[i].departments.length + '): ' + (rows[i].departments.join(' / ') || '없음'),
    );
  }
}

/**
 * ⑤ 명부를 읽어 요약을 보여준다. 파싱이 제대로 되는지 눈으로 확인하는 용도.
 * @returns {void}
 */
function debug_inspectMembers() {
  var active = repo_listActiveEmployees();
  var left = repo_listLeftEmployees();

  Logger.log('=== 명부 파싱 결과 ===');
  Logger.log('재직자: ' + active.length + '명 / 퇴사자: ' + left.length + '명');

  // 구독별 좌석 수 — 명부의 한도·라이선스 열이 실제로 채워져 있는지 확인한다 (Q-15)
  var seatCounts = {};
  for (var i = 0; i < active.length; i++) {
    var seats = active[i].seats;
    for (var j = 0; j < seats.length; j++) {
      seatCounts[seats[j].subscriptionKey] = (seatCounts[seats[j].subscriptionKey] || 0) + 1;
    }
  }

  Logger.log('--- 구독별 좌석 수 ---');
  for (var k = 0; k < SUBSCRIPTIONS.length; k++) {
    var key = SUBSCRIPTIONS[k].key;
    Logger.log('  ' + SUBSCRIPTIONS[k].label + ': ' + (seatCounts[key] || 0) + '석');
  }

  var conflicts = repo_findTierConflicts(active);
  Logger.log('--- 등급 중복(이중 계상 위험) ---');
  if (conflicts.length === 0) {
    Logger.log('  없음 ✅');
  } else {
    for (var c = 0; c < conflicts.length; c++) {
      Logger.log(
        '  ⚠️ ' +
          lib_maskEmail(conflicts[c].email) +
          ' → ' +
          conflicts[c].subscriptionKeys.join(', '),
      );
    }
  }

  // 첫 3명만 샘플로 출력 (개인정보가 로그에 길게 남지 않도록 제한)
  Logger.log('--- 샘플 3명 ---');
  for (var s = 0; s < Math.min(3, active.length); s++) {
    var person = active[s];
    Logger.log(
      '  ' +
        person.name +
        ' | ' +
        person.org.company +
        ' > ' +
        (person.org.businessUnit || '-') +
        ' > ' +
        (person.org.division || '-') +
        ' > ' +
        (person.org.department || '-') +
        ' | 좌석 ' +
        person.seats.length +
        '개',
    );
  }
}

/**
 * ⑥ 사용량 탭을 읽어 요약을 보여준다.
 * @returns {void}
 */
function debug_inspectUsage() {
  var months = repo_listUsageMonths();
  Logger.log('=== 사용량 탭 ===');
  Logger.log('수집된 월: ' + (months.join(', ') || '없음'));

  var sheets = config_listUsageSheets();
  for (var i = 0; i < sheets.length; i++) {
    try {
      var rows = repo_readUsageSheet(sheets[i]);
      var totalSpend = 0;
      var emails = {};
      for (var j = 0; j < rows.length; j++) {
        totalSpend += rows[j].spendUsd;
        emails[rows[j].accountEmail] = true;
      }
      Logger.log(
        '  ' +
          sheets[i] +
          ': ' +
          rows.length +
          '행 / 계정 ' +
          Object.keys(emails).length +
          '개 / $' +
          Math.round(totalSpend * 100) / 100,
      );
    } catch (error) {
      Logger.log('  ❌ ' + sheets[i] + ': ' + error.message);
    }
  }
}

/**
 * ⑦ `API연동` 탭의 실제 구조를 그대로 보여준다.
 *
 * 한도 항목을 못 찾을 때, **시트에 실제로 뭐라고 적혀 있는지** 확인하는 용도.
 * 항목명을 대괄호로 감싸 출력하므로 앞뒤 공백도 눈에 보인다.
 * @returns {void}
 */
function debug_inspectApiConfig() {
  var config = repo_readApiConfig();
  var groupNames = Object.keys(config);

  Logger.log('=== API연동 탭 실제 구조 ===');
  Logger.log('그룹 ' + groupNames.length + '개');

  for (var i = 0; i < groupNames.length; i++) {
    var groupName = groupNames[i];
    var items = Object.keys(config[groupName]);
    Logger.log('');
    Logger.log('[그룹] [' + groupName + ']  — 항목 ' + items.length + '개');

    for (var j = 0; j < items.length; j++) {
      var raw = config[groupName][items[j]];
      // API 키는 값을 찍지 않는다. 등록 여부만 표시한다.
      var isSecret = items[j].indexOf('API키') > -1 || items[j].indexOf('APIkey') > -1;
      var shown = isSecret ? (lib_cleanText(raw) === '' ? '(미등록)' : '(등록됨)') : raw;
      Logger.log('   [' + items[j] + '] = ' + shown);
    }
  }

  Logger.log('');
  Logger.log('--- 환율 점검 ---');
  var rates = repo_describeExchangeRates(config);
  for (var r = 0; r < rates.valid.length; r++) {
    Logger.log('  ✅ ' + rates.valid[r].group + ' = ' + rates.valid[r].rate);
  }
  for (var b = 0; b < rates.invalid.length; b++) {
    Logger.log(
      '  ⚠️ ' +
        rates.invalid[b].group +
        ' = ' +
        rates.invalid[b].rate +
        ' ← 범위를 벗어남(오입력 의심)',
    );
  }
  Logger.log('  적용 환율(중앙값): ' + repo_getExchangeRate(config));

  Logger.log('');
  Logger.log('--- 레지스트리가 찾는 항목과 대조 ---');
  for (var k = 0; k < SUBSCRIPTIONS.length; k++) {
    var sub = SUBSCRIPTIONS[k];
    var found = repo_describeSubscriptionLimit(sub.key, config);
    Logger.log(
      (found.found ? '✅' : '❌') +
        ' ' +
        sub.label +
        ' → 그룹 [' +
        sub.configGroup +
        '] / 항목 [' +
        sub.limitItem +
        ']' +
        (found.found ? ' = ' + found.value : '  ⟵ ' + found.reason),
    );
  }
}

/**
 * 사용량 탭의 **열 구조와 값 분포**를 찍는다. **편집기에서 직접 부른다.**
 *
 * 왜 필요한가 (2026-12-07): ChatGPT 탭이 OpenAI 내보내기 그대로라 `Credits`·`Tokens`·
 * `Lines of code` 같은 열이 들어 있는데, **헤더 이름만으로는 무엇인지 알 수 없다.**
 * 특히 `ChatGPT_비즈니스`에는 `Tokens`가 **두 번** 나와 어느 쪽이 입력인지 모른다.
 * 추측해서 이으면 단위가 다른 숫자가 토큰·금액 칸에 들어간다 (CLAUDE.md §7).
 *
 * 그래서 값의 **크기와 채움률**을 보여준다. 입력 토큰은 보통 출력보다 두세 자릿수 크고,
 * 크레딧과 달러는 자릿수가 다르다 — 숫자를 보면 사람이 가릴 수 있다.
 *
 * 이메일이 든 칸은 마스킹한다 (§5.7 — 실행 로그에 명부가 남는다).
 * @param {string} [sheetName] 탭 이름. 생략하면 ChatGPT 두 탭을 본다
 * @returns {void}
 */
function debug_inspectUsageColumns(sheetName) {
  var targets = sheetName ? [sheetName] : ['ChatGPT_엔터프라이즈', 'ChatGPT_비즈니스'];

  for (var t = 0; t < targets.length; t++) {
    Logger.log('=== ' + targets[t] + ' ===');
    try {
      debug_describeColumns_(targets[t]);
    } catch (error) {
      Logger.log('❌ ' + error.message);
    }
    Logger.log('');
  }

  Logger.log('— 끝 —');
  Logger.log('❌가 있으면 헤더와 값이 어긋나 있는 것입니다 — 그 열 이름을 고쳐야 합니다.');
}

/**
 * 탭 하나의 열별 통계를 찍는다.
 * @param {string} sheetName 탭 이름
 * @returns {void}
 * @throws {Error} 탭이 없는 경우
 */
function debug_describeColumns_(sheetName) {
  var values = io_readAll(sheetName);
  if (values.length < 2) {
    Logger.log('(헤더만 있거나 비어 있습니다 — ' + values.length + '행)');
    return;
  }

  var header = values[0];
  Logger.log('본문 ' + (values.length - 1) + '행 · 열 ' + header.length + '개');

  for (var col = 0; col < header.length; col++) {
    var name = lib_cleanText(header[col]);
    if (name === '') continue;

    var filled = 0;
    var min = null;
    var max = null;
    var numeric = 0;
    var samples = [];

    for (var row = 1; row < values.length; row++) {
      var raw = io_cell(values[row], col);
      if (raw === '' || raw === null) continue;
      filled++;

      var text = String(raw);
      // 이메일은 도메인만 남긴다. 값의 **모양**만 알면 되고 누구인지는 필요 없다.
      if (text.indexOf('@') > -1) text = '***' + text.substring(text.indexOf('@'));
      if (samples.length < 3) samples.push(text);

      var parsed = Number(String(raw).replace(/,/g, '').trim());
      if (!isNaN(parsed) && String(raw).trim() !== '') {
        numeric++;
        if (min === null || parsed < min) min = parsed;
        if (max === null || parsed > max) max = parsed;
      }
    }

    var range = numeric > 0 ? ' · ' + min + ' ~ ' + max : ' · (숫자 아님)';

    /*
      **이름과 값의 종류가 맞는지 판정한다** (2026-12-07).
      `Tokens` 칸에 `USD`가 들어 있는 사고를 이미 겉었다 — 통화 열에 헤더가 없어
      그 뒤 이름이 한 칸씩 밀렸기 때문이다. 사람이 숫자를 눈으로 비교하지 않아도
      코드가 먼저 말해주어야 한다.
    */
    var verdict = debug_headerVerdict_(name, numeric, filled);

    // 열 번호를 함께 찍는다 — 같은 이름이 두 번 나오면 이름으로는 못 가린다.
    Logger.log('  [' + (col + 1) + '] ' + name + ' — 채움 ' + filled + '행' + range);
    Logger.log('      예시: ' + samples.join(' | '));
    // 판정은 **그 열 뒤에** 찍는다. 앞에 찍으면 앞 열의 결과처럼 보여
    // 어느 열이 틀렸는지를 잘못 읽는다 (2026-12-07 실제로 그렇게 보였다).
    if (verdict !== '') Logger.log('      ' + verdict);
  }
}

/** 숫자여야 하는 헤더. 값이 문자열이면 열이 밀린 것이다. */
var NUMERIC_USAGE_HEADERS = [
  'Credits',
  'Estimated costs',
  'Tokens',
  'Lines of code',
  'total_requests',
  'total_prompt_tokens',
  'total_completion_tokens',
  'total_net_spend_usd',
];

/** 문자열이어야 하는 헤더. 값이 숫자면 열이 밀린 것이다. */
var TEXT_USAGE_HEADERS = ['Email', 'user_email', 'Currency', 'product', 'model'];

/**
 * 헤더 이름과 값의 종류가 맞는지 한 줄로 판정한다.
 *
 * `월`을 보지 않는 이유: 날짜 셀로도 문자열로도 들어오고 둘 다 정상이다.
 * @param {string} name 헤더 이름
 * @param {number} numeric 숫자로 읽힌 셀 수
 * @param {number} filled 비어 있지 않은 셀 수
 * @returns {string} 판정 문구. 볼 것이 없으면 빈 문자열
 */
function debug_headerVerdict_(name, numeric, filled) {
  if (filled === 0) return '';
  // `월`은 날짜 셀로도 문자열로도 들어오고 둘 다 정상이다. 빈줄로 두면
  // "판정을 빠뜨렸나"로 보이므로 따지지 않는다는 것을 명시한다.
  if (name === '월') return '· 날짜 칸이라 종류를 따지지 않습니다.';

  if (NUMERIC_USAGE_HEADERS.indexOf(name) > -1 && numeric === 0) {
    return '❌ 숫자여야 하는데 전부 문자열입니다 — 열이 밀렸습니다.';
  }
  if (TEXT_USAGE_HEADERS.indexOf(name) > -1 && numeric === filled) {
    return '❌ 문자열이어야 하는데 전부 숫자입니다 — 열이 밀렸습니다.';
  }
  if (NUMERIC_USAGE_HEADERS.indexOf(name) > -1 || TEXT_USAGE_HEADERS.indexOf(name) > -1) {
    return '✅ 이름과 값의 종류가 맞습니다.';
  }
  return '';
}
