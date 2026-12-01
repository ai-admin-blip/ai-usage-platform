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
      Logger.log('  ⚠️ ' + conflicts[c].email + ' → ' + conflicts[c].subscriptionKeys.join(', '));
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
