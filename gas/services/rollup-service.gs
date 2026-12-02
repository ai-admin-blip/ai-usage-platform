/**
 * ===================================================================
 * 집계 엔진 — 사전 집계 탭 생성
 * ===================================================================
 * **왜 사전 집계가 필요한가**
 * 사용량 탭이 7,000행을 넘는다. 조회 요청마다 전체를 훑으면 6분 실행 제한에 걸리고,
 * 대시보드가 위젯마다 집계를 돌리면 같은 작업을 여러 번 반복한다.
 * 그래서 트리거가 하루 한 번 `_집계_월별`·`_집계_개인월별`을 만들고,
 * 조회는 **그 탭만 읽는다** (CLAUDE.md 2절 제약 5).
 *
 * **계산 정의의 출처**
 * 한도 대비율·비중·증감은 `src/lib/usage-metrics.ts`가 기준이다.
 * 여기서는 합계와 그룹핑만 하고, 비율 계산은 조회 시점에 맞춘다.
 * 사전 집계 탭에 비율을 박아두면 한도를 바꿨을 때 옛 비율이 남는다.
 */

/** 집계 결과를 쌓는 키 구분자. 조직명에 등장하지 않는 문자를 쓴다. */
var ROLLUP_KEY_SEPARATOR = '\u0001';

/**
 * 월별 사전 집계를 만들어 `_집계_월별`에 기록한다.
 *
 * 그룹 축: `월 · 구독키 · 소속법인 · 본부 · 부서 · 제품 · 모델`
 * 본부는 사전(`_조직_본부매핑`)으로 결정한다. 명부의 `본부` 열이 대부분 `-`라
 * 그대로 쓰면 거의 전부 미지정이 된다 (`docs/05-org-mapping.md`).
 * @param {string} month `YYYY-MM`
 * @returns {Object} 집계 요약 (기록 행 수, 미해결 등급 금액, 미등록 이메일 등)
 * @throws {Error} 월 형식이 올바르지 않거나 탭이 없는 경우
 */
function svc_buildMonthlyRollup(month) {
  // `lib_normalizeMonth`는 해석 실패 시 null을 돌려준다. ''로 접어 비교를 통일한다.
  var targetMonth = lib_normalizeMonth(month) || '';
  if (targetMonth === '') throw new Error('월은 YYYY-MM 형식이어야 합니다: ' + month);

  var context = svc_buildRollupContext_();
  var buckets = {};
  var report = {
    month: targetMonth,
    usageRowCount: 0,
    unknownEmails: {},
    unresolvedTierUsd: 0,
    activeUserCount: 0,
  };
  var activeUsers = {};

  var sheets = config_listUsageSheets();
  for (var s = 0; s < sheets.length; s++) {
    var rows = repo_readUsageSheet(sheets[s], targetMonth);

    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      report.usageRowCount++;

      var identity = svc_identifyUsageRow_(row, sheets[s], context);
      if (identity.isUnknown) report.unknownEmails[row.accountEmail] = true;
      if (!identity.resolved) report.unresolvedTierUsd += row.spendUsd;

      activeUsers[identity.subscriptionKey + ROLLUP_KEY_SEPARATOR + row.accountEmail] = true;

      var key = [
        targetMonth,
        identity.subscriptionKey,
        identity.company,
        identity.division,
        identity.department,
        row.product,
        row.model,
      ].join(ROLLUP_KEY_SEPARATOR);

      if (!buckets[key]) {
        buckets[key] = {
          requests: 0,
          promptTokens: 0,
          completionTokens: 0,
          spendUsd: 0,
          users: {},
        };
      }
      var bucket = buckets[key];
      bucket.requests += row.requests;
      bucket.promptTokens += row.promptTokens;
      bucket.completionTokens += row.completionTokens;
      bucket.spendUsd += row.spendUsd;
      bucket.users[row.accountEmail] = true;
    }
  }

  report.activeUserCount = svc_countKeys_(activeUsers);
  report.unknownEmails = Object.keys(report.unknownEmails);
  report.rowCount = svc_writeMonthlyRollup_(targetMonth, buckets);
  return report;
}

/**
 * 집계에 필요한 참조 데이터를 한 번에 준비한다.
 *
 * 명부와 사전을 루프 안에서 반복해 읽지 않기 위함이다. 7,000행을 돌면서 매번 읽으면
 * 시트 호출만으로 실행 제한에 걸린다 (CLAUDE.md 2절 제약 6).
 * @returns {{employees: Object, dictionary: Object, accountOwners: Object}} 참조 데이터
 */
function svc_buildRollupContext_() {
  var employees = repo_buildActiveEmployeeMap();
  var dictionary = repo_readDivisionDictionary();

  // ChatGPT 공용 계정(Q-1): 계정이메일로 들어온 사용량을 사내이메일로 되돌릴 수 없다.
  // 좌석의 `accountEmail`을 역색인해 두고, 못 찾으면 `공용:<계정>` 가상 사용자로 집계한다.
  var accountOwners = {};
  var emails = Object.keys(employees);
  for (var i = 0; i < emails.length; i++) {
    var seats = employees[emails[i]].seats;
    for (var s = 0; s < seats.length; s++) {
      var accountEmail = lib_normalizeEmail(seats[s].accountEmail);
      if (accountEmail !== '' && accountEmail !== emails[i] && !accountOwners[accountEmail]) {
        accountOwners[accountEmail] = emails[i];
      }
    }
  }

  return { employees: employees, dictionary: dictionary, accountOwners: accountOwners };
}

/**
 * 사용량 행 하나의 조직·구독 정보를 판정한다.
 *
 * 명부에 없는 이메일을 버리지 않고 `미등록` 조직으로 집계하는 이유:
 * 버리면 **합계가 조용히 줄어든다.** 퇴사자나 명부 누락분이 있어도 총액은 맞아야 하고,
 * 그 금액이 얼마인지 진단으로 드러나야 한다.
 * @param {Object} row 사용량 행
 * @param {string} sheetName 사용량 탭 이름
 * @param {Object} context `svc_buildRollupContext_()` 결과
 * @returns {{subscriptionKey: string, resolved: boolean, company: string, division: string, department: string, isUnknown: boolean}} 판정 결과
 */
function svc_identifyUsageRow_(row, sheetName, context) {
  var ownerEmail = context.accountOwners[row.accountEmail] || row.accountEmail;
  var employee = context.employees[ownerEmail];

  var seats = employee ? employee.seats : [];
  var resolution = config_resolveSubscription(sheetName, seats);

  var org = employee
    ? employee.org
    : { company: '미등록', division: '', department: '', businessUnit: '' };
  var division = employee ? repo_resolveDivision(org, context.dictionary).division : '미등록';

  return {
    subscriptionKey: resolution === null ? sheetName : resolution.key,
    resolved: resolution === null ? false : resolution.resolved,
    company: org.company,
    division: division,
    department: lib_cleanText(org.department, '미지정'),
    isUnknown: !employee,
  };
}

/**
 * 집계 버킷을 `_집계_월별`에 기록한다. 해당 월의 기존 행만 교체한다.
 *
 * 탭 전체를 지우지 않고 **그 달만** 지우는 이유: 과거 월 집계를 보존해야 추이 차트가
 * 동작하고, 같은 달을 두 번 돌려도 행 수와 합계가 같아야 한다(멱등).
 * @param {string} month `YYYY-MM`
 * @param {Object} buckets 집계 버킷
 * @returns {number} 기록한 행 수
 */
function svc_writeMonthlyRollup_(month, buckets) {
  var now = new Date();
  var rows = [];
  var keys = Object.keys(buckets);

  for (var i = 0; i < keys.length; i++) {
    var parts = keys[i].split(ROLLUP_KEY_SEPARATOR);
    var bucket = buckets[keys[i]];
    rows.push([
      parts[0],
      parts[1],
      parts[2],
      parts[3],
      parts[4],
      parts[5],
      parts[6],
      bucket.requests,
      bucket.promptTokens,
      bucket.completionTokens,
      bucket.spendUsd,
      svc_countKeys_(bucket.users),
      now,
    ]);
  }

  svc_replaceMonthRows_(SHEET_NAMES.ROLLUP_MONTHLY, month, rows);
  return rows.length;
}

/**
 * 개인별 월 사전 집계를 만들어 `_집계_개인월별`에 기록한다.
 *
 * 한도 대비율을 여기서 함께 적는 이유: 개인 화면과 초과자 목록이 같은 숫자를 봐야 한다.
 * 다만 **한도가 바뀌면 이 값은 낡는다.** 그래서 조회 시점에도 `한도_USD`로 다시 계산할 수 있게
 * 한도 자체를 함께 기록한다.
 * @param {string} month `YYYY-MM`
 * @returns {Object} 집계 요약
 * @throws {Error} 월 형식이 올바르지 않거나 탭이 없는 경우
 */
function svc_buildPersonRollup(month) {
  // `lib_normalizeMonth`는 해석 실패 시 null을 돌려준다. ''로 접어 비교를 통일한다.
  var targetMonth = lib_normalizeMonth(month) || '';
  if (targetMonth === '') throw new Error('월은 YYYY-MM 형식이어야 합니다: ' + month);

  var context = svc_buildRollupContext_();
  var apiConfig = repo_readApiConfig();
  var people = {};

  var sheets = config_listUsageSheets();
  for (var s = 0; s < sheets.length; s++) {
    var rows = repo_readUsageSheet(sheets[s], targetMonth);

    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var identity = svc_identifyUsageRow_(row, sheets[s], context);
      var ownerEmail = context.accountOwners[row.accountEmail] || row.accountEmail;
      var key = identity.subscriptionKey + ROLLUP_KEY_SEPARATOR + ownerEmail;

      if (!people[key]) {
        people[key] = {
          subscriptionKey: identity.subscriptionKey,
          email: ownerEmail,
          company: identity.company,
          division: identity.division,
          department: identity.department,
          spendUsd: 0,
          requests: 0,
          productUsd: {},
        };
      }
      people[key].spendUsd += row.spendUsd;
      people[key].requests += row.requests;

      // 제품별로 쪼개 담는다. 합산해버리면 1인당 제품 비중을 복원할 수 없다.
      var product = row.product;
      people[key].productUsd[product] = (people[key].productUsd[product] || 0) + row.spendUsd;
    }
  }

  var now = new Date();
  var rows2 = [];
  var personKeys = Object.keys(people);
  var overLimitCount = 0;

  for (var p = 0; p < personKeys.length; p++) {
    var person = people[personKeys[p]];
    var employee = context.employees[person.email];
    var limitUsd = svc_resolvePersonLimitUsd_(employee, person.subscriptionKey, apiConfig);

    // 한도가 null(무제한·미배정·미상)이면 비율 칸을 비운다. 0을 쓰면 "한도를 다 쓴 것"처럼 보인다.
    var ratioPct = '';
    if (limitUsd !== null && limitUsd > 0) {
      ratioPct = person.spendUsd / limitUsd;
      if (ratioPct > 1) overLimitCount++;
    } else if (limitUsd === 0 && person.spendUsd > 0) {
      overLimitCount++;
    }

    rows2.push([
      targetMonth,
      person.subscriptionKey,
      person.email,
      employee ? employee.name : '(명부 없음)',
      employee ? employee.position : '-',
      person.company,
      person.division,
      person.department,
      person.spendUsd,
      limitUsd === null ? '' : limitUsd,
      ratioPct,
      person.requests,
      person.productUsd['Chat'] || 0,
      person.productUsd['Claude Code'] || 0,
      person.productUsd['Claude Design'] || 0,
      person.productUsd['Cowork'] || 0,
      person.productUsd['기타'] || 0,
      now,
    ]);
  }

  svc_replaceMonthRows_(SHEET_NAMES.ROLLUP_PERSON, targetMonth, rows2);
  return { month: targetMonth, rowCount: rows2.length, overLimitCount: overLimitCount };
}

/**
 * 개인 한도를 결정한다. 개인(명부) → 구독 기본(API연동) → null 순서다.
 *
 * 이 순서인 이유는 `docs/02-data-model.md` §5-1에 있다. 명부가 비어 있어도
 * 구독 기본 한도로 집계가 돌아가야 한다(현재 명부 한도는 전부 공백 — Q-15).
 * @param {Object|null} employee 명부 레코드
 * @param {string} subscriptionKey 구독 키 (그룹 키일 수 있다)
 * @param {Object} apiConfig `repo_readApiConfig()` 결과
 * @returns {number|null} 한도 (USD). 무제한·미배정·미상이면 null
 */
function svc_resolvePersonLimitUsd_(employee, subscriptionKey, apiConfig) {
  if (employee) {
    for (var i = 0; i < employee.seats.length; i++) {
      if (employee.seats[i].subscriptionKey !== subscriptionKey) continue;
      var limit = employee.seats[i].limit;
      if (limit.kind === 'amount') return limit.limitUsd;
      if (limit.kind === 'zero') return 0;
      if (limit.kind === 'unlimited') return null;
    }
  }
  // 그룹 키(등급 미해결)는 레지스트리에 없어 `config_findSubscription`이 null을 돌려주고,
  // 그 경우 이 함수도 null이 된다. 등급을 모르면 프리미엄·스탠다드 중 어느 한도인지 알 수 없으므로
  // **임의로 한쪽을 고르지 않고 비워 두는 것**이 맞다.
  return repo_getSubscriptionLimitUsd(subscriptionKey, apiConfig);
}

/**
 * 사전 집계 탭에서 특정 월의 행만 지우고 새 행을 덧붙인다.
 *
 * 전체를 `io_replaceBody`로 갈아엎지 않는 이유: 과거 월이 사라지면 추이 차트가 끊긴다.
 * @param {string} sheetName 탭 이름
 * @param {string} month `YYYY-MM`
 * @param {Array<Array<*>>} rows 기록할 행
 * @returns {void}
 * @throws {Error} 탭이 없는 경우
 */
function svc_replaceMonthRows_(sheetName, month, rows) {
  var sheet = ss_getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  if (lastRow === 0) {
    throw new Error(sheetName + ' 탭에 헤더가 없습니다. `setupAutoSheets`를 먼저 실행하세요.');
  }

  // 남길 행만 모아 본문을 한 번에 다시 쓴다. 행 삭제를 반복하면 호출 횟수가 행 수만큼 늘어난다.
  var kept = [];
  if (lastRow > 1) {
    var existing = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (var i = 0; i < existing.length; i++) {
      var rowMonth = lib_normalizeMonth(existing[i][0]) || '';
      if (rowMonth !== '' && rowMonth !== month) kept.push(existing[i]);
    }
    sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
  }

  var combined = kept.concat(rows);
  if (combined.length === 0) return;

  // 열 수를 맞춘다. 남긴 행과 새 행의 길이가 다르면 setValues가 거부한다.
  var width = Math.max(lastCol, rows.length > 0 ? rows[0].length : 0);
  for (var c = 0; c < combined.length; c++) {
    while (combined[c].length < width) combined[c].push('');
  }

  sheet.getRange(2, 1, combined.length, width).setValues(combined);
}

/**
 * 객체의 키 개수를 센다. (GAS 런타임에 `Object.keys().length`를 매번 쓰지 않기 위한 축약)
 * @param {Object} target 대상 객체
 * @returns {number} 키 개수
 */
function svc_countKeys_(target) {
  return Object.keys(target).length;
}

/**
 * 월별·개인별 집계를 함께 만든다. 트리거와 수동 재집계가 모두 이 함수를 쓴다.
 * @param {string} month `YYYY-MM`
 * @returns {Object} 두 집계의 요약
 */
function svc_rebuildRollups(month) {
  var monthly = svc_buildMonthlyRollup(month);
  var person = svc_buildPersonRollup(month);
  return { monthly: monthly, person: person };
}

/**
 * 여러 달의 사전 집계를 순서대로 만든다.
 *
 * **왜 시간 예산을 두는가**: GAS는 6분을 넘기면 실행을 **죽인다.** 그런데
 * `svc_replaceMonthRows_`는 해당 월 행을 지운 뒤 다시 쓰므로, 그 사이에 죽으면
 * 그 달의 집계가 사라진 상태로 남는다(재실행하면 복구되지만 그동안 화면이 빈다).
 * 그래서 **남은 시간으로 한 달을 끝낼 수 없으면 아예 시작하지 않고** 남은 달을 보고한다.
 *
 * 직전 달들의 실제 소요로 다음 달 소요를 추정하는 이유: 달마다 행 수가 달라
 * 고정값으로 잡으면 과하게 보수적이거나(남은 시간을 못 씀) 모자라다(죽는다).
 * @param {string[]} months `YYYY-MM` 배열 (오름차순 권장)
 * @param {number} [budgetMs] 쓸 수 있는 시간(밀리초). 기본 300000(5분) — 6분 제한에 1분 여유
 * @returns {{done: Object[], remaining: string[], elapsedMs: number}} 처리 결과
 */
function svc_rebuildRollupsForMonths(months, budgetMs) {
  var limitMs = budgetMs > 0 ? budgetMs : 300000;
  var startedAt = new Date().getTime();
  var done = [];
  var remaining = [];

  for (var i = 0; i < months.length; i++) {
    var elapsedMs = new Date().getTime() - startedAt;

    // 1.5배 여유를 두는 이유: 달마다 행 수가 달라 다음 달이 평균보다 오래 걸릴 수 있다.
    if (i > 0) {
      var estimatedMs = (elapsedMs / i) * 1.5;
      if (elapsedMs + estimatedMs > limitMs) {
        remaining = months.slice(i);
        break;
      }
    }

    var result = svc_rebuildRollups(months[i]);
    done.push({
      month: months[i],
      monthlyRows: result.monthly.rowCount,
      personRows: result.person.rowCount,
      activeUserCount: result.monthly.activeUserCount,
      overLimitCount: result.person.overLimitCount,
      unresolvedTierUsd: result.monthly.unresolvedTierUsd,
      unknownEmailCount: result.monthly.unknownEmails.length,
    });
  }

  return {
    done: done,
    remaining: remaining,
    elapsedMs: new Date().getTime() - startedAt,
  };
}

/**
 * 사용량 데이터가 있는 **모든 달**을 집계한다.
 *
 * 트리거와 "전체 재집계" 버튼이 함께 쓴다. 한 번에 끝나지 않으면 `remaining`에 남은 달이
 * 담기므로, 호출 측이 그대로 다시 호출하면 이어서 진행된다.
 * @param {number} [budgetMs] 쓸 수 있는 시간(밀리초)
 * @returns {{months: string[], done: Object[], remaining: string[], elapsedMs: number}} 처리 결과
 */
function svc_rebuildAllRollups(budgetMs) {
  var months = repo_listUsageMonths();
  months.sort();

  var result = svc_rebuildRollupsForMonths(months, budgetMs);
  return {
    months: months,
    done: result.done,
    remaining: result.remaining,
    elapsedMs: result.elapsedMs,
  };
}
