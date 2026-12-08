/**
 * ===================================================================
 * 개인별 월 사전 집계 — `_집계_개인월별`
 * ===================================================================
 * 월별 집계(`rollup-service.gs`)와 떼어 둔 이유: 두 탭은 **축이 다르다.**
 * 월별은 조직 × 제품 × 모델이고 개인별은 사람 × 구독이다. 한 파일에 두었더니
 * 500줄 제한에 닿았고(CLAUDE.md 4.1), 한쪽을 고칠 때 다른 쪽 루프를 읽어야 했다.
 *
 * 집계 컨텍스트(`svc_buildRollupContext_`)와 월 교체(`svc_replaceMonthRows_`)는
 * 두 집계가 함께 쓰므로 `rollup-service.gs`에 남겨 두었다.
 */

/** 한도가 `무제한`일 때 집계 탭에 적는 값. 숫자 칸이지만 뜻을 지키려고 문자열로 둔다. */
var ROLLUP_UNLIMITED_LIMIT = '무제한';

/** 명부에서 못 찾은 사람의 이름. 화면이 이 값으로 행을 가린다. */
var UNKNOWN_PERSON_NAME = '(명부 없음)';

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
  // 컨텍스트가 이미 읽어둔 것을 쓴다. 따로 읽으면 같은 탭을 두 번 읽는다.
  var apiConfig = context.apiConfig;
  var people = {};
  var unreadableSheets = [];

  var sheets = config_listUsageSheets();
  for (var s = 0; s < sheets.length; s++) {
    /*
      읽지 못한 탭은 건너뛰되 **보고서에 담는다** (Q-48).
      전에는 `continue`만 하고 아무 기록도 남기지 않았다 — "월별 보고서가
      찍으니 중복"이라고 보았는데, 그러면 **개인 집계에서만 빠진 탭**을
      분간할 수 없다. 사용자가 보는 증상은 "로우데이터는 있는데 사용량
      분석이 비었다"인데, 그 이유가 어디에도 안 남는다.
    */
    var rows;
    try {
      rows = repo_readUsageSheet(sheets[s], targetMonth);
    } catch (error) {
      unreadableSheets.push({ sheetName: sheets[s], reason: error.message });
      continue;
    }

    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var identity = svc_identifyUsageRow_(row, sheets[s], context);
      var ownerEmail = svc_resolveAccountOwner(row.accountEmail, context.accountIndex).email;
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
          productRequests: {},
        };
      }
      /*
        선결제는 사용량의 금액을 비용으로 쓰지 않는다 (월별 집계와 같은 규칙).
        단 그 금액이 **개인 사용 수준**을 뜻하는 구독은 예외다 — ChatGPT
        Enterprise는 사람마다 크레딧 한도($77)가 있고 내보내기 금액이 그 소진량이다.
        좌석 요금을 보여주면 전원이 같은 숫자라 **누가 한도를 썼는지 보이지 않는다.**
        비용(대시보드)은 그대로 좌석 요금이다 (Q-24).
      */
      var personSpendUsd =
        svc_isPrepaidKey(identity.subscriptionKey) &&
        !config_usageSpendIsPersonal(identity.subscriptionKey)
          ? 0
          : row.spendUsd;
      people[key].spendUsd += personSpendUsd;
      people[key].requests += row.requests;

      // 제품별로 쪼개 담는다. 합산해버리면 1인당 제품 비중을 복원할 수 없다.
      var product = row.product;
      people[key].productUsd[product] = (people[key].productUsd[product] || 0) + personSpendUsd;
      /*
        요청수도 제품별로 담는다. 선결제는 위 금액이 항상 0이라 (Q-20)
        금액만 둘 사용량 분석의 제품 비중 칸이 **그 4개 탭에서 통째로 비었다.**
        요청수로 재면 제품 편중은 그대로 읽힌다 (Q-22가 차트에 쓴 규칙).
      */
      people[key].productRequests[product] =
        (people[key].productRequests[product] || 0) + row.requests;
    }
  }

  /*
    좌석 요금 행을 더하되, 사용금액을 로우데이터에서 읽는 구독은 **빼다.**
    둘 다 더하면 한 사람의 행에 사용액과 좌석 요금이 겹쳐 두 번 세진다.
  */
  var prepaidPerson = svc_buildPrepaidSeats(targetMonth, context, repo_readSummary());
  var personalSeats = [];
  for (var ps = 0; ps < prepaidPerson.seats.length; ps++) {
    if (config_usageSpendIsPersonal(prepaidPerson.seats[ps].subscriptionKey)) continue;
    personalSeats.push(prepaidPerson.seats[ps]);
  }
  var prepaidSeatCount = svc_addPrepaidSeatPeople(people, personalSeats);

  var now = new Date();
  var rows2 = [];
  var personKeys = Object.keys(people);
  var overLimitCount = 0;

  for (var p = 0; p < personKeys.length; p++) {
    var person = people[personKeys[p]];
    /*
      본부·이름을 같은 규칙으로 찾는다 — 월별 집계와 다른 규칙을 쓰면
      대시보드에서는 본부가 붙은 사람이 사용량 분석에서만 `(명부 없음)`으로 뜨는
      엇갈린 상태가 된다.
    */
    var employee = svc_matchPerson_(context.matcher, person.email).employee;
    /*
      한도 칸을 비우는 기준은 "선결제인가"가 아니라
      **그 숫자가 좌석 요금인가**다 (2026-12-07 수정).
      Claude Team·ChatGPT Business는 명부의 숫자가 좌석 요금($125·$25)이라
      한도 칸에 넣으면 사용액 = 한도가 돼 **전원이 정확히 100%**로 찍힌다.
      반면 ChatGPT Enterprise는 사람마다 설정한도가 따로 있어(명부 블록),
      비워 두면 화면에서 **설정된 값이 없는 것처럼** 보인다.
      결제 방식과 한도의 유무는 같은 질문이 아니라 레지스트리가 따로 말해야 한다.
    */
    var limitUsd = config_limitIsSeatPrice(person.subscriptionKey)
      ? null
      : svc_resolvePersonLimitUsd_(employee, person.subscriptionKey, apiConfig);

    /*
      공유 계정 행의 한도는 **계정 하나 몫**이다 (Q-30 — 단위가 사람이 아니라 계정).
      명부에는 같은 계정을 쓰는 사람마다 한도가 적혀 있어, 그대로 더하면
      **한 계정의 한도가 몇 배로** 부풀른다.
    */
    var sharedLimit = svc_sharedAccountLimitUsd_(person, context, apiConfig);
    if (sharedLimit !== null) limitUsd = sharedLimit;

    /*
      명부에 `무제한`으로 적힌 사람은 **그렇다고 적어 둘다** (Q-4).
      전에는 무제한도 `null`로 접혀 화면에 `미상`으로 떠서,
      **"한도를 안 정했다"와 "한도가 없다"가 같아 보였다** — 둘은 할 일이 다르다.
      숫자 칸에 문자열을 넣지만 읽는 쪽이 그걸 알고 해석한다 (`repo_readPersonRollup`).
    */
    if (svc_isUnlimitedSeat_(employee, person.subscriptionKey)) limitUsd = ROLLUP_UNLIMITED_LIMIT;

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
      svc_personDisplayName_(person, employee, context),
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
      person.productRequests['Chat'] || 0,
      person.productRequests['Claude Code'] || 0,
      person.productRequests['Claude Design'] || 0,
      person.productRequests['Cowork'] || 0,
      person.productRequests['기타'] || 0,
      now,
    ]);
  }

  svc_replaceMonthRows_(SHEET_NAMES.ROLLUP_PERSON, targetMonth, rows2);
  return {
    month: targetMonth,
    rowCount: rows2.length,
    overLimitCount: overLimitCount,
    prepaidSeatCount: prepaidSeatCount,
    // 비어 있어야 정상이다. 여기 뭔가 담기면 그 탭은 **개인 집계에서 통째로 빠진 것**이다.
    unreadableSheets: unreadableSheets,
  };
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
  /*
    `API연동`의 항목이 **좌석 비용**이면 폴백하지 않는다. ChatGPT Enterprise가
    그렇다 — 시트당 $33은 좌석 요금이고 개인 설정한도($77)와 다른 값이다.
    폴백하면 화면에 $33이 설정한도로 찍혀 **실제 설정값인 줄 알게 된다.**
  */
  if (config_apiLimitItemIsSeatPrice(subscriptionKey)) return null;

  // 그룹 키(등급 미해결)는 레지스트리에 없어 `config_findSubscription`이 null을 돌려주고,
  // 그 경우 이 함수도 null이 된다. 등급을 모르면 프리미엄·스탠다드 중 어느 한도인지 알 수 없으므로
  // **임의로 한쪽을 고르지 않고 비워 두는 것**이 맞다.
  return repo_getSubscriptionLimitUsd(subscriptionKey, apiConfig);
}

/**
 * 집계 행에 적을 이름을 정한다.
 *
 * 공유 계정을 `(명부 없음)`으로 두지 않는 이유: 그건 **매칭이 깨진 게 아니라
 * 의도한 결과**다 (Q-1). 한 계정을 여럿이 쓰면 누가 얼마를 썼는지가 데이터에
 * 없어 사람에게 배분하지 않는다. 둘을 같은 칸에 찍으면 관리자는 명부가 틀렸다고
 * 보고 **고칠 수 없는 것을 고치려 한다.**
 * @param {Object} person 집계 중인 사람
 * @param {Object|null} employee 명부에서 찾은 레코드
 * @param {Object} context 집계 컨텍스트
 * @returns {string} 표시할 이름
 */
function svc_personDisplayName_(person, employee, context) {
  if (employee) return employee.name;

  /*
    미할당 좌석 행은 사람이 아니라 **아무에게도 안 준 좌석의 요금**이다.
    이름을 주지 않으면 `(명부 없음)`으로 읽혀 화면이 걸러내고(Q-62),
    그러면 **돈은 나가는데 화면에는 없는** 좌석이 다시 생긴다 — 이걸 드러내려고
    만든 행이다. 몇 석인지는 좌석을 만들 때 이미 이름에 박아 둔다.
  */
  if (person.email.indexOf(UNASSIGNED_SEAT_PREFIX) === 0) {
    return person.name || UNASSIGNED_SEAT_ORG;
  }

  if (person.email.indexOf(SHARED_ACCOUNT_PREFIX) === 0) {
    var account = person.email.substring(SHARED_ACCOUNT_PREFIX.length);
    var entry = context.accountIndex[account];
    var count = entry && entry.ownerCount ? entry.ownerCount : 0;
    // 계정 아이디를 함께 두어 어느 계정인지 구분된다 — 공유 계정이 48개다.
    var local = account.indexOf('@') > 0 ? account.substring(0, account.indexOf('@')) : account;
    return count > 0 ? '공용 ' + local + ' (' + count + '명)' : '공용 ' + local;
  }

  return UNKNOWN_PERSON_NAME;
}

/**
 * 공유 계정 행의 한도를 **쓰는 사람들의 합**으로 계산한다.
 *
 * 공유 계정이 아니거나 합을 지어낼 수 없으면 `null`을 돌려 **원래 값을 그대로 둔다.**
 * 모를 때 0으로 접지 않는다 — 한도 0은 "한 푸어도 못 쓴다"라는 뜻이다 (Q-4).
 * @param {Object} person 집계 중인 사람
 * @param {Object} context 집계 컨텍스트
 * @param {Object} apiConfig `API연동` 설정
 * @returns {number|null} 합산된 한도. 대상이 아니면 null
 */
function svc_sharedAccountLimitUsd_(person, context, apiConfig) {
  if (person.email.indexOf(SHARED_ACCOUNT_PREFIX) !== 0) return null;

  var account = person.email.substring(SHARED_ACCOUNT_PREFIX.length);
  var entry = context.accountIndex[account];
  if (!entry || !entry.limit) return null;

  /*
    명부에 적힌 값이 **하나로 같으면** 그게 계정의 한도다.
    여럿이 같은 $77을 적어 둔 것은 계정 한도를 각자 옮겨 적은 것이지
    사람마다 따로 받은 것이 아니다.
  */
  var values = Object.keys(entry.limit.values || {});
  if (values.length === 1) return Number(values[0]);

  /*
    값이 없거나 서로 다르면 구독의 시트당 한도로 돌아간다.
    서로 다를 때 한쪽을 고르지 않는 이유: 어느 것이 계정 한도인지 데이터가
    말해주지 않는다. 기본값조차 모르면 `null`로 두고 화면이 `미상`으로 보여준다.
  */
  return repo_getSubscriptionLimitUsd(person.subscriptionKey, apiConfig);
}

/**
 * 그 사람의 그 구독 좌석이 **무제한**으로 적혀 있는지 본다.
 *
 * `svc_resolvePersonLimitUsd_`가 무제한을 `null`로 돌려주기 때문에 따로 묻는다.
 * 그 함수는 "얼마인가"를 답하는 자리라 무제한에 줄 숫자가 없는 것이 맞고,
 * "무제한인가"는 **다른 질문**이다. 한 함수에 두 질문을 섞으면 호출처마다
 * `null`의 뜻을 다시 추측하게 된다.
 * @param {Object|null} employee 명부 레코드
 * @param {string} subscriptionKey 구독 키
 * @returns {boolean} 무제한이면 true
 */
function svc_isUnlimitedSeat_(employee, subscriptionKey) {
  if (!employee) return false;

  for (var i = 0; i < employee.seats.length; i++) {
    if (employee.seats[i].subscriptionKey !== subscriptionKey) continue;
    return employee.seats[i].limit.kind === 'unlimited';
  }
  return false;
}
