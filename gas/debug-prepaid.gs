/**
 * ===================================================================
 * 선결제 좌석 진단 — 편집기에서 사람이 직접 부른다
 * ===================================================================
 *
 * `debug-rollup.gs`에서 떼어낸 이유: 500줄 제한(CLAUDE.md §4.1)을 넘었고,
 * 좌석 계상은 집계 실행과 축이 다르다. 집계는 "언제 돌릴까", 좌석은 "얼마가 왜 잡히나"다.
 */

/**
 * 선결제 좌석 집계가 무엇을 잡았는지 보여준다. **편집기에서 직접 부른다.**
 *
 * 왜 필요한가: 계약 시작월을 `요약` 탭의 1행 표기로 찾는데, 그 표기가 레지스트리의
 * `memberGroup`과 한 글자라도 다르면 **그 구독이 통째로 빠진다.** 빠져도 화면에는
 * 그냥 "데이터 없음"으로 보여 시트가 어긋난 줄 모른다. 그래서 매칭 결과를 찍어 둔다.
 * @param {string} [month] 조회할 월 `YYYY-MM`. 생략하면 집계된 최신 달
 * @returns {void} 로그로만 출력한다
 */
function debug_inspectPrepaidSeats(month) {
  var months = repo_listRollupMonths(SHEET_NAMES.ROLLUP_PERSON);
  var targetMonth = lib_normalizeMonth(month) || (months.length ? months[months.length - 1] : '');
  if (targetMonth === '') {
    Logger.log('집계된 달이 없습니다. 먼저 집계를 돌리세요.');
    return;
  }

  var summary = repo_readSummary();
  Logger.log('■ `요약` 탭에서 읽은 열 이름: ' + Object.keys(summary).join(' / '));
  /*
    어느 달을 봤는지와 **왜 그 달인지**를 함께 찍는다.
    편집기의 실행 버튼은 **인자를 넘기지 못한다** — 드롭다운에서 고르면
    `month`가 비어 최신 집계 달로 떨어진다. 그걸 모르고 "11월을 봤다"고
    생각하면 다른 달의 숫자로 시트를 고치게 된다.
  */
  Logger.log(
    '■ 조회 월: ' +
      targetMonth +
      (lib_normalizeMonth(month) ? '' : ' (인자 없이 실행 → 최신 집계 달)'),
  );
  Logger.log('  전월을 보려면 `debug_inspectPrepaidSeatsPrevMonth()`를 고릅니다.');

  var prepaid = config_listPrepaidSubscriptions();
  for (var i = 0; i < prepaid.length; i++) {
    var found = svc_findContractStartMonth(prepaid[i], summary);
    Logger.log(
      '  - ' +
        prepaid[i].key +
        ' | 명부그룹 `' +
        prepaid[i].memberGroup +
        '` → 요약열 `' +
        (found.label || '(못 찾음)') +
        '` | 계약 시작월 ' +
        (found.month || '(못 읽음)'),
    );
  }

  var context = svc_buildRollupContext_();

  /*
    `부여월` 열을 **어느 구독에서 실제로 읽었는지** 찍는다 (Q-29).
    열이 없으면 계약월로 폴백하는데, 헤더에 오타가 있어도 똑같이 폴백한다.
    그러면 열을 넣고도 반영이 안 된 채 조용히 넘어가므로 사람이 확인할 수 있어야 한다.
  */
  var grantedSeen = {};
  var grantedEmails = Object.keys(context.employees);
  for (var g = 0; g < grantedEmails.length; g++) {
    var gSeats = context.employees[grantedEmails[g]].seats;
    for (var gs = 0; gs < gSeats.length; gs++) {
      if (!gSeats[gs].grantedMonth) continue;
      grantedSeen[gSeats[gs].subscriptionKey] = (grantedSeen[gSeats[gs].subscriptionKey] || 0) + 1;
    }
  }
  var grantedKeys = Object.keys(grantedSeen);
  if (grantedKeys.length === 0) {
    Logger.log('■ `부여월` 값을 읽은 좌석: 없음 (열이 없거나 헤더 이름이 다릅니다)');
  } else {
    Logger.log('■ `부여월` 값을 읽은 좌석:');
    for (var gk = 0; gk < grantedKeys.length; gk++) {
      Logger.log('  - ' + grantedKeys[gk] + ': ' + grantedSeen[grantedKeys[gk]] + '건');
    }
  }

  var result = svc_buildPrepaidSeats(targetMonth, context, summary);

  var byKey = {};
  var totalUsd = 0;
  var totalSeats = 0;
  for (var s = 0; s < result.seats.length; s++) {
    var seat = result.seats[s];
    if (!byKey[seat.subscriptionKey]) byKey[seat.subscriptionKey] = { count: 0, usd: 0 };
    // 미할당 행은 **여러 좌석을 담은 한 행**이다. 1로 세면 좌석수가 그만큼 모자란다.
    var seatCount = seat.seatCount || 1;
    byKey[seat.subscriptionKey].count += seatCount;
    byKey[seat.subscriptionKey].usd += seat.seatUsd;
    totalSeats += seatCount;
    totalUsd += seat.seatUsd;
  }

  /*
    합계도 **구독별 줄과 같은 규칙으로** 센다. 전에는 `result.seats.length`(행 수)를
    썼는데, 미할당은 여러 좌석이 한 행이라 바로 위 루프가 막아 둔 실수를 여기서
    다시 했다 — 구독별 줄을 더하면 112석인데 합계만 91석으로 찍혔다.
    한 화면에서 두 숫자가 어긋나면 **어느 쪽이 맞는지 알 수 없다.**
  */
  Logger.log('■ 계상된 좌석: ' + totalSeats + '석 / 합계 $' + totalUsd.toFixed(2));
  Logger.log('  (명부 기준 — 괄호 안은 `API연동` 계약 좌석수와의 차이)');

  // 계약과 대조해 찍는 이유: 선결제 집계는 **명부 기준**이라 명부가 비면 실제 청구액보다
  // 적게 잡힌다. 사람이 두 숫자를 눈으로 맞출 수 있어야 어느 쪽이 틀렸는지 안다.
  var keys = Object.keys(byKey);
  for (var k = 0; k < keys.length; k++) {
    var contracted = repo_getSubscriptionSeatTotal(keys[k], context.apiConfig);
    var gap = '좌석수 설정 없음';
    if (contracted !== null) {
      var diff = byKey[keys[k]].count - contracted;
      var sub_ = config_findSubscription(keys[k]);
      // 계약이 아닌 좌석수는 `참고`로 적는다 (Q-95).
      var word = sub_ && sub_.seatTotalIsContract === false ? '참고 ' : '계약 ';
      gap = word + contracted + '석' + (diff === 0 ? ', 일치' : ', 차이 ' + diff);
    }
    Logger.log(
      '  - ' +
        keys[k] +
        ': ' +
        byKey[keys[k]].count +
        '석 $' +
        byKey[keys[k]].usd.toFixed(2) +
        ' (' +
        gap +
        ')',
    );
    // **단가 분포를 함께 찍는다** — 금액만 보여주면 그게 맞는지를
    // 사람이 확인할 방법이 없다. `$125 × 26`처럼 나오면 손으로 고려 맞춤 수 있다.
    debug_printSeatPrices_(result.seats, keys[k]);
    debug_printSeatReasons_(result.seats, keys[k]);
  }

  debug_printGroupTotals_(result.seats);

  /*
    계약과 명부의 차이를 **항상 찍는다.** 차이가 0일 때도 찍는 이유는,
    안 보이면 "확인했는데 같았다"와 "확인하지 않았다"가 구분되지 않기 때문이다.
  */
  debug_printPriceOutliers_(result.seats, context.apiConfig);
  Logger.log('');

  if (result.unassigned && result.unassigned.length > 0) {
    Logger.log('■ 설정 좌석수 − 명부');
    for (var u = 0; u < result.unassigned.length; u++) {
      var row = result.unassigned[u];
      /*
        좌석수가 계약이 아닌 구독은 **참고**라고 밝힌다 (Q-95). `계약`이라고 적으면
        계상하지 않은 차이를 보고 "왜 금액에 안 들어갔나"를 다시 묻게 된다.
      */
      var label = row.counted === false ? '참고 ' : '계약 ';
      var tail;
      if (row.counted === false) {
        tail = row.diff === 0 ? ' · 일치' : ' (계상 안 함 — 좌석수가 계약이 아닙니다)';
      } else if (row.diff > 0) {
        tail = ' → $' + row.usd.toFixed(2) + ' 미할당으로 계상';
      } else if (row.diff < 0) {
        tail = ' ⚠ 명부가 계약보다 많습니다 — 둘 중 하나가 틀렸습니다';
      } else {
        tail = ' · 일치';
      }
      Logger.log(
        '  - ' +
          row.subscriptionKey +
          ': ' +
          label +
          row.contracted +
          '석 − 명부 ' +
          row.roster +
          '석 = ' +
          row.diff +
          '석' +
          tail,
      );
    }
    Logger.log('');
  }

  if (result.noContract.length > 0) {
    Logger.log('⚠️ 계약 시작월을 못 찾아 제외: ' + result.noContract.join(' / '));
    Logger.log('   → `요약` 탭 1행 표기와 레지스트리 `memberGroup`을 맞춰주세요.');
  }
  if (result.notStarted.length > 0) {
    Logger.log('· 아직 계약 전이라 제외: ' + result.notStarted.join(' / '));
  }
  if (result.notHeld.length > 0) {
    // 좌석을 가지기 전인 달에 계상하면 과거 달 금액이 부풀어 오른다 (Q-29).
    Logger.log('· 이 달에는 아직 좌석이 없어 제외: ' + result.notHeld.length + '건');
    Logger.log('   (계약월·입사월·부여월 중 가장 늦은 달 기준. 앞 10건만 표시)');
    for (var h = 0; h < Math.min(10, result.notHeld.length); h++) {
      Logger.log(
        '   · ' +
          result.notHeld[h].subscriptionKey +
          ' / ' +
          lib_maskEmail(result.notHeld[h].email) +
          ' → ' +
          result.notHeld[h].startMonth +
          '부터',
      );
    }
  }
  if (result.seatConflicts.length > 0) {
    // 한 그룹계정에 서로 다른 금액이 적힌 경우. 합치면 청구에 없는 금액이 된다.
    Logger.log('⚠️ 같은 공유 계정에 금액이 다르게 적힘: ' + result.seatConflicts.length + '건');
    for (var c = 0; c < Math.min(10, result.seatConflicts.length); c++) {
      Logger.log(
        '   · ' +
          result.seatConflicts[c].accountEmail +
          ' — 쓴 값 $' +
          result.seatConflicts[c].kept +
          ' / 다른 칸 $' +
          result.seatConflicts[c].found,
      );
    }
  }
  if (result.skipped.length > 0) {
    // 명부 `한도`가 비면 이제 `API연동` 기본 단가로 폴백하므로, 여기 남는 것은
    // `무제한`처럼 금액으로 읽을 수 없는 값이거나 기본 단가조차 없는 구독이다.
    Logger.log('⚠️ 좌석은 있으나 금액을 모름: ' + result.skipped.length + '건');
    Logger.log('   → 명부 한도가 `무제한`이거나 `API연동`에 기본 단가가 없는 경우입니다.');
    for (var x = 0; x < Math.min(10, result.skipped.length); x++) {
      Logger.log('   · ' + result.skipped[x].subscriptionKey + ' / ' + result.skipped[x].reason);
    }
  }
}

/**
 * 한 구독의 **좌석 단가 분포**를 찍는다.
 *
 * 왜 필요한가: 합계만 보면 그 숫자가 맞는지 확인할 길이 없다. 단가별 인원이 보이면
 * `$125 × 26 = $3,250`처럼 **손으로 곱해 맞춰볼 수 있다.** 등급이 섞인 구독에서
 * 어느 쪽이 몇 석인지도 그대로 드러난다.
 *
 * 명부 한도가 비면 `API연동` 기본 단가로 폴백하는데(§9.8), 그 폴백이 틀리면 금액이
 * 통째로 어긋난다. 단가가 보이면 그 자리를 바로 짚을 수 있다.
 * @param {Object[]} seats `svc_buildPrepaidSeats()`의 좌석 배열
 * @param {string} subscriptionKey 구독 키
 * @returns {void}
 */
function debug_printSeatPrices_(seats, subscriptionKey) {
  var byPrice = {};
  for (var i = 0; i < seats.length; i++) {
    if (seats[i].subscriptionKey !== subscriptionKey) continue;
    /*
      미할당 행은 **합계**를 담고 있어 단가가 아니다. 섞어 찍으면 `$475 x 1석` 같은
      있지도 않은 단가가 보이고, 그걸 명부 오기입으로 오해하게 된다.
      미할당은 바로 아래 `계약 − 명부` 절이 따로 보여준다.
    */
    if (seats[i].seatCount) continue;
    var price = Number(seats[i].seatUsd).toFixed(2);
    byPrice[price] = (byPrice[price] || 0) + 1;
  }

  var prices = Object.keys(byPrice).sort(function (a, b) {
    return Number(b) - Number(a);
  });
  var parts = [];
  for (var p = 0; p < prices.length; p++) {
    parts.push('$' + prices[p] + ' x ' + byPrice[prices[p]] + '석');
  }
  /*
    미할당 못을 **한 덧셈항으로** 붙인다. 빼고 찍으면 `3석 $75`인데
    단가는 `$25 x 2석`만 보여 손으로 고려도 합이 안 맞는다 — 검산하라고 만든 줄이
    검산을 막는 셋이 된다. 단가가 아니라는 것은 `미할당`이라고 적어 구분한다.
  */
  var unassignedUsd = 0;
  var unassignedCount = 0;
  for (var u = 0; u < seats.length; u++) {
    if (seats[u].subscriptionKey !== subscriptionKey || !seats[u].seatCount) continue;
    unassignedCount += seats[u].seatCount;
    unassignedUsd += seats[u].seatUsd;
  }
  if (unassignedCount > 0) {
    parts.push('미할당 ' + unassignedCount + '석 $' + unassignedUsd.toFixed(2));
  }

  Logger.log('      단가: ' + (parts.join(' + ') || '(없음)'));
}

/**
 * 기본 단가와 **다른** 좌석을 찾아 찍는다.
 *
 * 왜 필요한가: 명부의 한도 칸이 곧 좌석 요금인 구독에서는
 * 한 칸의 오기입이 그대로 돈이 된다. 스탠다드 자리에 `125`가 적혀 있으면
 * 그 한 명이 5배로 잡히는데, 합계만 보면 어느 칸인지 알 수 없다.
 * @param {Object[]} seats 좌석 배열
 * @param {Object} apiConfig `API연동` 설정
 * @returns {void}
 */
function debug_printPriceOutliers_(seats, apiConfig) {
  var outliers = [];
  for (var i = 0; i < seats.length; i++) {
    var seat = seats[i];
    if (seat.seatCount) continue; // 미할당 합계 행은 대상이 아니다
    if (!config_limitIsSeatPrice(seat.subscriptionKey)) continue;

    var base = repo_getSubscriptionLimitUsd(seat.subscriptionKey, apiConfig);
    if (base === null || Number(seat.seatUsd) === Number(base)) continue;
    outliers.push({ key: seat.subscriptionKey, usd: seat.seatUsd, base: base });
  }

  if (outliers.length === 0) return;

  Logger.log('⚠️ 기본 단가와 다른 좌석: ' + outliers.length + '건');
  Logger.log('   → 명부 한도 칸이 곧 요금인 구독입니다. 오기입이면 그만큼 돈으로 잡힙니다.');
  for (var o = 0; o < Math.min(outliers.length, 10); o++) {
    Logger.log(
      '   · ' +
        outliers[o].key +
        ': $' +
        Number(outliers[o].usd).toFixed(2) +
        ' (기본 $' +
        Number(outliers[o].base).toFixed(2) +
        ')',
    );
  }
}

/**
 * 좌석이 **왜 생겼는지**를 세어 찍는다.
 *
 * 왜 필요한가: 명부 좌석이 계약보다 많을 때 어느 칸 때문인지 알 수 없었다.
 * `repo_buildSeats_`는 **한도·라이선스·계정이메일 중 하나만 있어도** 좌석을 만든다.
 * 한도만 미리 채워 둔 행이 섞여 있으면 **쓰지도 않는 좌석에 돈이 붙는다.**
 * 라이선스 수가 계약 좌석과 같다면 그게 곧 답이다 — 한도만 있는 행이 초과분이다.
 * @param {Object[]} seats 좌석 배열
 * @param {string} subscriptionKey 구독 키
 * @returns {void}
 */
function debug_printSeatReasons_(seats, subscriptionKey) {
  var granted = 0;
  var limitOnly = 0;
  var accountOnly = 0;

  for (var i = 0; i < seats.length; i++) {
    var seat = seats[i];
    if (seat.subscriptionKey !== subscriptionKey || seat.seatCount) continue;

    if (seat.licenseState === 'granted') granted++;
    else if (seat.limitKind !== 'unassigned') limitOnly++;
    else accountOnly++;
  }

  Logger.log(
    '      근거: 라이선스 ' + granted + ' / 한도만 ' + limitOnly + ' / 계정이메일만 ' + accountOnly,
  );
}

/**
 * **화면 탭 기준**으로 좌석 요금을 합쳐 찍는다.
 *
 * 구독별로만 찍으면 사람이 손으로 더해 대시보드와 맞춰야 한다. 화면은 그룹 단위로
 * 보여주므로 같은 단위로 찍어야 "이 숫자가 저 숫자다"가 바로 보인다.
 * @param {Object[]} seats 좌석 배열
 * @returns {void}
 */
function debug_printGroupTotals_(seats) {
  var byGroup = {};
  for (var i = 0; i < seats.length; i++) {
    var sub = config_findSubscription(seats[i].subscriptionKey);
    var group = sub ? sub.groupKey : seats[i].subscriptionKey;
    if (!byGroup[group]) byGroup[group] = { count: 0, usd: 0 };
    byGroup[group].count += seats[i].seatCount || 1;
    byGroup[group].usd += seats[i].seatUsd;
  }

  Logger.log('');
  Logger.log('■ 화면 탭 기준 좌석 요금 (대시보드 `월 사용액`과 맞춰 보는 값)');
  var groups = Object.keys(byGroup);
  for (var g = 0; g < groups.length; g++) {
    Logger.log(
      '  - ' +
        config_groupLabel(groups[g]) +
        ': ' +
        byGroup[groups[g]].count +
        '석 $' +
        byGroup[groups[g]].usd.toFixed(2),
    );
  }
}

/**
 * **전월** 기준으로 좌석 진단을 돌린다.
 *
 * 왜 따로 두는가: Apps Script 편집기의 실행 버튼은 **인자를 넘길 수 없다.**
 * 드롭다운에서 `debug_inspectPrepaidSeats`를 고르면 월이 비어 최신 집계 달로 떨어지는데,
 * 사람은 자기가 적어 넣은 달을 본다고 믿는다 — 그 어긋남이 조용해서 더 나쁜다.
 * 달을 고르는 일이 짱으면 이렇게 **함수 이름으로** 고르게 하는 편이 확실하다.
 * @returns {void}
 */
function debug_inspectPrepaidSeatsPrevMonth() {
  debug_inspectPrepaidSeats(svc_previousMonth_(lib_normalizeMonth(new Date())));
}
