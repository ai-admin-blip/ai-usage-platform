/**
 * ===================================================================
 * 본부 내보내기 — `시트_내보내기`에 등록된 본부별 시트로 사용 현황을 쓴다
 * ===================================================================
 *
 * **대상은 이 스프레드시트가 아니다.** `시트_내보내기` B열에 적힌 **다른**
 * 스프레드시트(본부장이 보는 시트)를 열어 그 달 탭을 만들거나 덮어쓴다.
 *
 * 기존 GAS(`legacy/code.gs.txt`의 `exportAllDivisionReports`)가 같은 일을 했고,
 * **보고서의 모양과 계산식만** 이식했다 (CLAUDE.md §7 — 구조는 가져오지 않는다).
 * 본부장들이 이미 그 모양으로 받아 보던 보고서라 열을 바꾸면 읽는 쪽이 헷갈린다.
 *
 * 바꾼 것 셋:
 *  1) 시트를 직접 읽지 않고 **드릴다운 조회를 그대로 쓴다.** 숫자를 두 번 계산하면
 *     화면과 파일이 어긋나고, 어긋난 줄도 모른다 (Q-73과 같은 이유).
 *  2) **미리보기 → 확인 → 실행**으로 나눴다. 같은 이름 탭을 덮어쓰는 작업이라
 *     확인 없이 돌리면 안 된다 (§5.4).
 *  3) 한 본부가 실패해도 **멈추지 않는다.** 시트 권한이 없거나 URL이 바뀐 본부가
 *     하나 있다고 나머지 14곳이 빠지면, 그 달 보고가 통째로 날아간다 (Q-48·Q-40).
 *
 * ⚠️ **사내 이메일을 담지 않는다.** 본부장 시트는 우리가 접근을 통제하지 못하는
 * 곳이라, 이름·직급까지만 쓴다 (§5.7). legacy도 그랬다.
 */

/** 감사 로그 액션 이름. 화면 필터가 이 문자열로 걸린다. */
var DIVISION_EXPORT_ACTION = 'exportDivisions';

/**
 * `검토 필요` 기준선. `src/lib/usage-metrics.ts`의 `LIMIT_REVIEW_THRESHOLD`와 **같은 값**이다.
 *
 * GAS에 다시 적는 이유: 두 런타임이 모듈을 공유하지 못한다 (§4.2 — 중복 구현은
 * 계산식 출처를 주석으로 상호 참조한다). **기준은 TS 쪽이다** — 그쪽을 고치면
 * 여기도 고친다. 어긋나면 화면에서 `검토 필요`로 걸린 사람이 보고서에서는
 * 강조되지 않아, 받는 쪽과 보는 쪽이 서로 다른 명단을 들게 된다.
 */
var EXPORT_LIMIT_REVIEW_THRESHOLD = 0.8;

/**
 * 요약 줄 머리글. legacy와 같은 순서다.
 *
 * `도입률`의 분모가 **그 본부 명부 인원**인 이유: 본부장이 묻는 질문이
 * "우리 본부 몇 명이 쓰나"이기 때문이다. 대시보드의 도입률은 분모가
 * **배정 좌석**이라(Q-26) 다른 숫자다 — 같은 이름이지만 묻는 질문이 다르다.
 * 그래서 보고서 머리글에 `명부인원` 칸을 나란히 둬 분모가 보이게 한다.
 */
var DIVISION_EXPORT_SUMMARY_HEADER = [
  '본부',
  '명부인원',
  '활성사용자',
  '도입률(%)',
  '사용금액',
  '비중(%)',
  '1인평균',
  '한도대비(%)',
];

/** 개인 명세 머리글. 제품 5열은 `src/lib/person-filter.ts`의 열 정의와 **같은 순서**다. */
var DIVISION_EXPORT_DETAIL_HEADER = [
  '본부',
  '부서',
  '이름',
  '직급',
  '사용금액',
  'Chat%',
  'Cowork%',
  'Code%',
  'Design%',
  '기타%',
  '한도대비%',
];

/** 제품 비중 열의 집계 키. 머리글 순서와 1:1로 대응한다. */
var DIVISION_EXPORT_PRODUCT_KEYS = ['Chat', 'Cowork', 'ClaudeCode', 'ClaudeDesign', 'Other'];

/**
 * 내보낼 보고서를 **쓰지 않고** 만들어 본다. 미리보기 전용이다.
 *
 * 화면이 누르기 전에 「몇 개 본부 · 몇 행 · 어느 탭을 덮어쓰는지」를 보여주기 위한
 * 것이다. 실행과 **같은 함수로 재료를 만든다** — 따로 만들면 미리보기가 보여준 것과
 * 실제로 쓰이는 것이 달라지는데, 그건 확인 단계가 있으나 마나 하게 만든다.
 * @param {{month: string}} payload 조회 조건
 * @returns {Object} 미리보기 결과
 */
function svc_previewDivisionExport(payload) {
  var plan = svc_buildDivisionExportPlan_(payload);

  return {
    month: plan.month,
    tabName: plan.tabName,
    subscriptionLabel: plan.subscriptionLabel,
    totalSpendUsd: plan.totalSpendUsd,
    excludedResigned: plan.excludedResigned,
    excludedUnmatched: plan.excludedUnmatched,
    missingTargets: plan.missingTargets,
    /*
      구독 그룹 **목록도 함께** 준다. 화면이 5개를 박아두면 구독이 늘 때 갈리고,
      빠뜨린 화면은 그 금액을 조용히 안 보여준다 (§9.8 — 탭은 서버 레지스트리로 그린다).
    */
    groups: plan.groups.map(function (group) {
      return { groupKey: group.groupKey, label: group.label };
    }),
    divisions: plan.divisions.map(function (entry) {
      return {
        division: entry.division,
        hasUrl: entry.url !== '',
        rowCount: entry.persons.length,
        spendUsd: entry.summary.spendUsd,
        headcount: entry.summary.headcount,
        activeCount: entry.summary.activeCount,
        // `groups`와 **같은 순서**다. 이름을 키로 쓰지 않는 이유는 열 순서가 곧
        // 시트에 쓰이는 순서라, 두 곳이 어긋나면 금액이 다른 구독 칸에 들어간다.
        spendByGroup: entry.spendByGroup,
      };
    }),
  };
}

/**
 * 본부별 시트에 실제로 쓴다. **되돌릴 수 없는 쓰기다.**
 *
 * `confirm` 없이 부르면 **아무것도 쓰지 않고 미리보기만** 돌려준다 (§5.4).
 * 기존 GAS는 체크박스 한 번에 조직 멤버가 삭제됐다 — 같은 실수를 되풀이하지 않는다.
 * @param {{month: string, confirm: boolean, budgetMs?: number}} payload 실행 조건
 * @param {Object} session 현재 세션 (감사 로그의 행위자)
 * @param {string} [requestId] 추적용 요청 ID
 * @returns {Object} 본부별 결과
 */
function svc_exportDivisions(payload, session, requestId) {
  if (!payload || payload.confirm !== true) {
    var preview = svc_previewDivisionExport(payload);
    preview.applied = false;
    preview.reason = '확인되지 않아 아무것도 쓰지 않았습니다.';
    return preview;
  }

  var plan = svc_buildDivisionExportPlan_(payload);
  var limitMs = lib_parseNumber(payload.budgetMs) > 0 ? lib_parseNumber(payload.budgetMs) : 240000;
  var startedAt = new Date().getTime();

  var results = [];
  var remaining = [];
  var auditEntries = [];

  for (var i = 0; i < plan.divisions.length; i++) {
    /*
      시트 하나를 여는 데 수 초가 걸린다. 15개를 연달아 열면 6분 제한에 걸릴 수
      있는데, **중간에 죽으면 어디까지 썼는지 알 수 없다.** 남은 본부를 돌려주면
      호출 측이 그대로 다시 불러 이어서 할 수 있다 (`svc_rebuildRollupsForMonths`와 같은 방식).
    */
    var elapsedMs = new Date().getTime() - startedAt;
    if (i > 0 && elapsedMs + (elapsedMs / i) * 1.5 > limitMs) {
      for (var r = i; r < plan.divisions.length; r++) remaining.push(plan.divisions[r].division);
      break;
    }

    var entry = plan.divisions[i];
    var outcome = svc_writeDivisionReport_(entry, plan);
    results.push(outcome);

    auditEntries.push({
      actor: (session && session.email) || '',
      action: DIVISION_EXPORT_ACTION,
      result: outcome.error === '' ? AUDIT_RESULT.SUCCESS : AUDIT_RESULT.FAILURE,
      subscriptionKey: plan.subscriptionKeys.join(','),
      // 사람이 아니라 **본부 시트**가 대상이다. 이메일은 담지 않는다 (§5.7).
      targetEmail: '',
      before: entry.division + ' · ' + plan.tabName,
      after: outcome.error === '' ? outcome.rowCount + '행 기록' : '',
      errorMessage: outcome.error,
    });
  }

  /*
    감사 로그를 **나중에** 남긴다. 라이선스 해제(Q-40)와 달리 되돌릴 수 있는 쓰기라,
    "했다"고 먼저 적어두고 실패하는 쪽이 더 나쁘다 (Q-47과 같은 판단).
    로그가 실패해도 쓰기 결과는 그대로 돌려준다 — 그러지 않으면 시트에는 들어갔는데
    화면은 실패로 보여 같은 작업을 다시 돌리게 된다.
  */
  var auditError = '';
  try {
    repo_appendAuditBatch(auditEntries, requestId || 'division-export');
  } catch (e) {
    auditError = String(e && e.message ? e.message : e);
  }

  return {
    applied: true,
    month: plan.month,
    tabName: plan.tabName,
    subscriptionLabel: plan.subscriptionLabel,
    results: results,
    remaining: remaining,
    missingTargets: plan.missingTargets,
    excludedResigned: plan.excludedResigned,
    excludedUnmatched: plan.excludedUnmatched,
    auditError: auditError,
    elapsedMs: new Date().getTime() - startedAt,
  };
}

/**
 * 내보낼 내용을 본부별로 조립한다. **아무것도 쓰지 않는다.**
 *
 * 미리보기와 실행이 **이 함수 하나를** 쓴다. 둘이 따로 만들면 미리보기가 보여준
 * 숫자와 실제로 쓰이는 숫자가 달라지고, 확인 단계의 뜻이 사라진다.
 * @param {{month: string}} payload 조회 조건
 * @returns {Object} 내보내기 계획
 */
function svc_buildDivisionExportPlan_(payload) {
  var month = lib_normalizeMonth(payload && payload.month) || '';
  if (month === '') throw new Error('월은 YYYY-MM 형식이어야 합니다.');

  /*
    **맞춤한도를 쓰는 구독만** 담는다 (지금은 Claude Enterprise 하나).
    선결제 구독을 섞으면 본부장이 보는 `사용금액`에 안 쓴 좌석 요금이 들어가고,
    `한도대비%`는 전원이 정확히 100%가 된다 (Q-58). 구독 키를 여기 박지 않고
    레지스트리에 묻는 이유는 플랜이 바뀔 때 고칠 곳을 한 군데로 두기 위해서다.
  */
  var keys = config_customLimitSubscriptionKeys();
  var labels = [];
  for (var k = 0; k < keys.length; k++) labels.push(config_subscriptionLabel(keys[k]));

  // 화면과 **같은 조회**를 쓴다. 숫자를 두 번 계산하면 어긋난 줄도 모른 채 어긋난다.
  var drilldown = svc_getDrilldown({ month: month, groupKey: keys[0] });

  var people = [];
  var excludedResigned = 0;
  var excludedUnmatched = 0;
  for (var i = 0; i < drilldown.people.length; i++) {
    var person = drilldown.people[i];
    // 화면이 가리는 행은 파일에서도 뺀다 (Q-60·Q-62). 몇 행이 왜 빠졌는지는 세어서 돌려준다.
    if (person.isResigned) {
      excludedResigned += 1;
      continue;
    }
    if (person.isUnmatched) {
      excludedUnmatched += 1;
      continue;
    }
    people.push(person);
  }

  var totalSpendUsd = 0;
  for (var t = 0; t < people.length; t++) totalSpendUsd += people[t].spendUsd;

  /*
    본부 사전을 한 번만 읽어 **명부 인원과 금액이 같은 축**을 쓰게 한다.
    집계 탭의 본부명은 이미 사전을 거친 값이고, 명부는 원문이다 — 사전 없이
    맞대면 모든 본부가 0명이 된다 (`svc_divisionHeadcount_` 주석 참고).
  */
  var headcount = svc_divisionHeadcount_(repo_readDivisionDictionary());
  var spendByGroup = svc_divisionSpendByGroup_(month);
  var groups = config_listGroups();
  var targets = repo_listExportTargets();

  var divisions = [];
  var missingTargets = [];
  var covered = {};

  for (var d = 0; d < targets.length; d++) {
    var division = targets[d].division;
    covered[division] = true;

    var members = [];
    for (var m = 0; m < people.length; m++) {
      if (people[m].division === division) members.push(people[m]);
    }
    members.sort(function (a, b) {
      return b.spendUsd - a.spendUsd;
    });

    /*
      구독 그룹 금액은 **없는 그룹도 0으로 채운다.** 열을 그룹 수에 맞춰 고정해야
      본부끼리 나란히 읽히고, 시트의 머리글과 값의 칸 수가 어긋나지 않는다.
      `0`이 "안 썼다"는 뜻으로 맞다 — 집계에 행이 없다는 것은 그 달 금액이 없다는
      말이지 "모른다"가 아니다 (그 구독 자체를 못 읽었다면 Q-48이 따로 말해준다).
    */
    var byGroup = [];
    for (var g = 0; g < groups.length; g++) {
      byGroup.push((spendByGroup[division] || {})[groups[g].groupKey] || 0);
    }

    divisions.push({
      division: division,
      url: targets[d].url,
      persons: members,
      spendByGroup: byGroup,
      summary: svc_divisionSummary_(division, members, headcount[division] || 0, totalSpendUsd),
    });
  }

  /*
    `시트_내보내기`에 **없는 본부**를 센다. 그 본부 인원은 어느 시트로도 나가지
    않는데, 말하지 않으면 **조용히 누락된다** (CLAUDE.md §9.4가 이미 지적한 상태다).
  */
  var missingSeen = {};
  for (var u = 0; u < people.length; u++) {
    var own = people[u].division;
    if (own === '' || covered[own] || missingSeen[own]) continue;
    missingSeen[own] = true;
    missingTargets.push(own);
  }

  return {
    month: month,
    tabName: svc_divisionExportTabName_(month),
    groups: groups,
    subscriptionKeys: keys,
    subscriptionLabel: labels.join(' · '),
    totalSpendUsd: totalSpendUsd,
    excludedResigned: excludedResigned,
    excludedUnmatched: excludedUnmatched,
    missingTargets: missingTargets,
    divisions: divisions,
  };
}

/**
 * 탭 이름을 만든다. legacy와 같은 표기(`클로드_11월 사용현황`)다.
 *
 * 월에서 **결정적으로** 만드는 이유: 사람이 적으면 오타 난 이름이 새 탭으로 생겨
 * 원본이 비어 보인다 (§10.5가 경계하는 바로 그 사고다). 같은 달을 다시 내보내면
 * 반드시 같은 탭을 덮어쓴다.
 * @param {string} month `YYYY-MM`
 * @returns {string} 탭 이름
 */
function svc_divisionExportTabName_(month) {
  var monthNumber = parseInt(month.slice(5, 7), 10);
  return '클로드_' + monthNumber + '월 사용현황';
}

/**
 * 본부별 재직 인원을 센다. 도입률의 분모다.
 *
 * 집계가 아니라 **명부**에서 세는 이유: 사용 기록이 없는 사람도 분모에 들어가야
 * "본부의 몇 %가 쓰나"가 된다. 집계에서 세면 분자와 분모가 같아져 늘 100%다.
 *
 * ⚠️ **두 가지가 틀려 있었다** (2026-12-22). 전체 본부가 `0명`으로 나오고 도입률이
 * `-`가 되던 원인이다:
 *  1) 명부 레코드는 조직 정보를 `org` **안에** 담는다(`repo_buildMemberRecord_`).
 *     `employees[i].division`은 **언제나 `undefined`**라 480명이 전부 걸러졌다.
 *  2) 설령 읽었어도 그것은 명부 원문(`본부` 열)이다. 집계와 `시트_내보내기`가 쓰는
 *     이름은 `_조직_본부매핑`을 거친 **공식 본부명**이라, 둘을 맞댈 수 없다.
 *     사전을 거치지 않으면 분자(집계)와 분모(명부)가 **서로 다른 축**이 된다.
 *
 * 그래서 집계와 **같은 함수**로 본부를 푼다 (`repo_resolveDivision`). 한 가지를
 * 두 군데서 가르면 한쪽을 반드시 빠뜨린다 (Q-67).
 * @param {Object} dictionary `repo_readDivisionDictionary()` 결과
 * @returns {Object<string, number>} 본부 → 인원수
 */
function svc_divisionHeadcount_(dictionary) {
  var employees = repo_listActiveEmployees();
  var counts = {};
  for (var i = 0; i < employees.length; i++) {
    var resolved = repo_resolveDivision(employees[i].org, dictionary);
    // 미지정은 센다. 0으로 접으면 "본부가 없는 사람"이 조용히 사라진다 (§9.8).
    var division = lib_cleanText(resolved.division);
    if (division === '') continue;
    counts[division] = (counts[division] || 0) + 1;
  }
  return counts;
}

/**
 * 본부 × 구독 그룹 금액을 센다. 본부장이 「우리 본부가 어디에 얼마를 쓰나」를 묻는다.
 *
 * 개인 명세가 아니라 **`_집계_월별`**을 읽는 이유: 드릴다운은 구독 그룹마다 한 번씩
 * 불러야 해 5배가 되고 응답이 215KB라 캐시에도 안 들어간다 (Q-94). 월별 집계는
 * 이미 본부×구독 단위라 **한 번 읽으면 끝난다** — 시트 비용은 읽는 행이 아니라
 * 호출 횟수에 붙는다 (Q-93).
 *
 * 개인 명세에는 섞지 않는다: 선결제 좌석 요금은 많이 써도 적게 써도 같은 금액이라
 * 개인 행에 더하면 `한도대비%`가 전원 100%가 된다 (Q-58·Q-81).
 * @param {string} month `YYYY-MM`
 * @returns {Object<string, Object<string, number>>} 본부 → 그룹키 → 금액
 */
function svc_divisionSpendByGroup_(month) {
  var rows = repo_readMonthlyRollup({ month: month });
  var byDivision = {};
  for (var i = 0; i < rows.length; i++) {
    var division = lib_cleanText(rows[i].division);
    if (division === '') continue;
    /*
      등급까지 쪼갠 키와 그룹 키가 **같은 탭에 섞여** 들어온다 (등급을 가리지 못한
      행은 그룹 키로 적힌다). 접지 않으면 Claude Team이 프리미엄·스탠다드·그룹
      세 칸으로 갈려 어느 것도 그 구독의 총액이 아니게 된다.
    */
    var groupKey = config_groupKeyOf(rows[i].subscriptionKey);
    if (!byDivision[division]) byDivision[division] = {};
    byDivision[division][groupKey] = (byDivision[division][groupKey] || 0) + rows[i].spendUsd;
  }
  return byDivision;
}

/**
 * 한 본부의 요약 한 줄을 만든다.
 *
 * `null`을 0으로 접지 않는다 — 분모가 0인 본부(명부 인원 0명)에서 도입률을 0%로
 * 찍으면 "아무도 안 쓴다"로 읽히지만 실제로는 **셀 수 없는** 것이다 (§9.8).
 * @param {string} division 본부명
 * @param {Object[]} persons 그 본부의 개인 행
 * @param {number} headcount 그 본부 명부 인원
 * @param {number} totalSpendUsd 전사 합계 (비중의 분모)
 * @returns {Object} 요약 값
 */
function svc_divisionSummary_(division, persons, headcount, totalSpendUsd) {
  var spendUsd = 0;
  var activeCount = 0;
  var limitTotalUsd = 0;
  var limitKnownSpendUsd = 0;

  for (var i = 0; i < persons.length; i++) {
    spendUsd += persons[i].spendUsd;
    // "쓴 사람"은 요청이 있는 사람이다. 좌석만 있는 사람을 세면 도입률이 부풀른다 (Q-31).
    if (persons[i].requests > 0) activeCount += 1;

    /*
      한도 대비율의 분모는 **한도를 아는 사람의 한도 합**이다. 모르는 사람을
      0으로 끼워 넣으면 분모가 작아져 비율이 부풀고, 무제한인 사람을 넣으면
      본부 전체가 0%에 수렴한다 (Q-43·Q-70).
    */
    if (persons[i].isUnlimited) continue;
    if (persons[i].limitUsd === null || persons[i].limitUsd <= 0) continue;
    limitTotalUsd += persons[i].limitUsd;
    limitKnownSpendUsd += persons[i].spendUsd;
  }

  return {
    division: division,
    headcount: headcount,
    activeCount: activeCount,
    adoptionRate: headcount > 0 ? activeCount / headcount : null,
    spendUsd: spendUsd,
    share: totalSpendUsd > 0 ? spendUsd / totalSpendUsd : null,
    avgPerUserUsd: activeCount > 0 ? spendUsd / activeCount : null,
    limitRatio: limitTotalUsd > 0 ? limitKnownSpendUsd / limitTotalUsd : null,
  };
}

/**
 * 한 본부의 보고서를 만들어 그 본부 시트에 쓴다.
 *
 * **던지지 않는다.** 한 본부가 실패해도 나머지가 계속되어야 하기 때문이다 — 시트
 * 권한이 없거나 URL이 바뀐 본부 하나 때문에 그 달 보고가 통째로 날아가면 안 된다
 * (Q-48·Q-40과 같은 판단). 실패는 `error`에 담아 올리고 감사 로그에도 남는다.
 * @param {Object} entry `svc_buildDivisionExportPlan_`이 만든 본부 항목
 * @param {Object} plan 전체 계획 (제목·탭 이름에 쓴다)
 * @returns {{division: string, rowCount: number, sheetUrl: string, error: string}} 결과
 */
function svc_writeDivisionReport_(entry, plan) {
  var outcome = { division: entry.division, rowCount: 0, sheetUrl: '', error: '' };

  if (entry.url === '') {
    // URL이 비었으면 **조용히 건너뛰지 않는다.** 그 본부는 영영 보고를 못 받는다.
    outcome.error = '`시트_내보내기`에 대상 시트 URL이 비어 있습니다.';
    return outcome;
  }

  var summary = entry.summary;
  var report = {
    title:
      plan.tabName +
      ' · ' +
      entry.division +
      ' · ' +
      plan.subscriptionLabel +
      ' · 생성 ' +
      Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'),
    summaryHeader: DIVISION_EXPORT_SUMMARY_HEADER,
    summaryRow: [
      entry.division,
      summary.headcount,
      summary.activeCount,
      svc_exportPercent_(summary.adoptionRate),
      svc_exportMoney_(summary.spendUsd),
      svc_exportPercent_(summary.share),
      svc_exportMoney_(summary.avgPerUserUsd),
      svc_exportPercent_(summary.limitRatio),
    ],
    /*
      구독별 금액 블록. 요약 한 줄과 개인 명세 **사이**에 들어간다.

      개인 명세에 열로 더하지 않는 이유: 선결제 좌석 요금은 많이 써도 적게 써도
      같은 금액이라, 개인 행에 섞으면 그 사람이 얼마나 썼는지를 가린다 (Q-58).
      본부 단위로는 "어디에 얼마가 나가나"가 뜻이 있어 요약 쪽에 둔다.
    */
    groupHeader: svc_exportGroupHeader_(plan.groups),
    groupRow: svc_exportGroupRow_(entry.spendByGroup),
    detailHeader: DIVISION_EXPORT_DETAIL_HEADER,
    detailRows: [],
    highlights: [],
  };

  for (var i = 0; i < entry.persons.length; i++) {
    var person = entry.persons[i];
    var shares = svc_exportProductShares_(person);
    var ratio = svc_exportLimitRatio_(person);

    /*
      이름·직급까지만 담는다. **사내 이메일을 넣지 않는다** — 본부장 시트는 우리가
      공유 범위를 통제하지 못하는 곳이다 (§5.7). 본부 안에서는 이름으로 충분하다.
    */
    var row = [
      person.division,
      person.department,
      person.name,
      person.position === '' ? '-' : person.position,
      svc_exportMoney_(person.spendUsd),
    ];
    for (var s = 0; s < shares.length; s++) row.push(shares[s]);
    row.push(svc_exportPercent_(ratio));

    report.detailRows.push(row);
    report.highlights.push(svc_exportRowColors_(ratio, DIVISION_EXPORT_DETAIL_HEADER.length));
  }

  try {
    var written = repo_writeDivisionReport(entry.url, plan.tabName, report);
    outcome.rowCount = written.rowCount;
    outcome.sheetUrl = written.sheetUrl;
  } catch (e) {
    var message = String(e && e.message ? e.message : e);
    /*
      권한 문제를 **그렇게 말한다.** 배포가 "실행: 나"라 웹앱 소유자에게 편집
      권한이 없으면 열리지 않는데, 문구가 "실패했습니다"뿐이면 코드를 고치려 든다.
    */
    outcome.error =
      message.indexOf('permission') >= 0 || message.indexOf('권한') >= 0
        ? '대상 시트를 열 권한이 없습니다. 웹앱 소유자 계정을 편집자로 추가해주세요. (' +
          message +
          ')'
        : message;
  }

  return outcome;
}

/**
 * 구독별 금액 블록의 머리글. 첫 칸은 줄 이름이다.
 * @param {Object[]} groups `config_listGroups()` 결과
 * @returns {string[]} 머리글
 */
function svc_exportGroupHeader_(groups) {
  var header = ['구독별 금액'];
  for (var i = 0; i < groups.length; i++) header.push(groups[i].label);
  return header;
}

/**
 * 구독별 금액 블록의 값 한 줄. 머리글과 **같은 순서**다.
 * @param {number[]} spendByGroup 그룹 순서대로의 금액
 * @returns {Array} 값 한 줄
 */
function svc_exportGroupRow_(spendByGroup) {
  var row = ['사용금액(USD)'];
  var amounts = spendByGroup || [];
  for (var i = 0; i < amounts.length; i++) row.push(svc_exportMoney_(amounts[i]));
  return row;
}

/**
 * 제품 비중 5칸을 만든다. 열 순서는 `DIVISION_EXPORT_PRODUCT_KEYS`와 같다.
 *
 * 금액 비중이 전부 0이면 **요청수로 잰다** — `src/lib/person-filter.ts`의
 * `calculateProductShares`와 같은 규칙이다 (Q-63). 두 곳에 있는 계산이므로
 * 한쪽을 고치면 다른 쪽도 고쳐야 한다 (§4.3 — 기준은 TS 쪽이다).
 * @param {Object} person 개인 집계 행
 * @returns {string[]} 비중 문자열 5개. 분모가 0이면 `-`
 */
function svc_exportProductShares_(person) {
  var products = person.products || {};
  var requests = person.productRequests || {};

  var spendTotal = 0;
  for (var i = 0; i < DIVISION_EXPORT_PRODUCT_KEYS.length; i++) {
    spendTotal += products[DIVISION_EXPORT_PRODUCT_KEYS[i]] || 0;
  }

  var basis = spendTotal > 0 ? products : requests;
  var total = 0;
  for (var j = 0; j < DIVISION_EXPORT_PRODUCT_KEYS.length; j++) {
    total += basis[DIVISION_EXPORT_PRODUCT_KEYS[j]] || 0;
  }

  var out = [];
  for (var k = 0; k < DIVISION_EXPORT_PRODUCT_KEYS.length; k++) {
    // 분모가 0이면 `0%`가 아니라 `-`다. 0%는 "안 썼다"이고 여기서는 **모른다**이다 (§9.8).
    out.push(
      total > 0
        ? Math.round(((basis[DIVISION_EXPORT_PRODUCT_KEYS[k]] || 0) / total) * 100) + '%'
        : '-',
    );
  }
  return out;
}

/**
 * 한 사람의 한도 대비율. 모르면 `null`이다.
 *
 * 무제한과 미배정을 **둘 다 `null`로** 두는 이유: 둘 다 "비율을 만들 수 없다"이다.
 * 0으로 접으면 무제한인 사람이 초과로 보인다 (Q-70·Q-43).
 * @param {Object} person 개인 집계 행
 * @returns {number|null} 비율
 */
function svc_exportLimitRatio_(person) {
  if (person.isUnlimited) return null;
  if (person.limitUsd === null || person.limitUsd <= 0) return null;
  return person.spendUsd / person.limitUsd;
}

/**
 * 한도 대비율에 따라 행 배경색을 만든다.
 *
 * **금액 칸 하나만** 칠한다. 행 전체를 칠하면 이름·부서까지 붉어져 표가 읽히지
 * 않고, 경고가 배경이 되어 정작 급한 행이 눈에 안 띈다 (Q-41과 같은 판단).
 * 기준선 80%는 `검토 필요`와 같은 값이다 (Q-43).
 * @param {number|null} ratio 한도 대비율
 * @param {number} width 열 개수
 * @returns {(string|null)[]} 배경색 배열. 색을 안 칠할 칸은 null
 */
function svc_exportRowColors_(ratio, width) {
  var colors = [];
  for (var i = 0; i < width; i++) colors.push(null);
  if (ratio === null) return colors;

  // 초과(100%)와 검토(80%)를 **다른 색으로** 둔다. 같게 칠하면 급한 쪽을 못 고른다.
  if (ratio >= 1) colors[width - 1] = '#f8d7da';
  else if (ratio >= EXPORT_LIMIT_REVIEW_THRESHOLD) colors[width - 1] = '#fdf3e6';
  return colors;
}

/**
 * 금액을 보고서 표기로 바꾼다. **USD 고정이다.**
 *
 * 통화 토글을 타지 않는 이유: 환율이 바뀐 뒤 같은 달을 다시 내보내면 숫자가 달라져
 * **청구액이 바뀐 것처럼** 읽힌다 (Q-73·Q-18과 같은 판단).
 * @param {number|null} usd 금액
 * @returns {string} 표기
 */
function svc_exportMoney_(usd) {
  if (usd === null) return '-';
  return '$' + usd.toFixed(2);
}

/**
 * 비율을 보고서 표기로 바꾼다. `null`은 `-`다 — 0%와 구분된다 (§9.8).
 * @param {number|null} ratio 비율 (0~1)
 * @returns {string} 표기
 */
function svc_exportPercent_(ratio) {
  if (ratio === null) return '-';
  return (ratio * 100).toFixed(1) + '%';
}
