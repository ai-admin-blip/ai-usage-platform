/**
 * ===================================================================
 * 공유 계정 판정 (Q-1) — 여러 명이 한 계정을 쓰는 경우
 * ===================================================================
 *
 * ChatGPT Enterprise·Business는 명부에 **계정이메일 열**이 따로 있고, 사용량 탭의
 * `user_email`도 사내이메일이 아니라 그 계정이메일로 들어온다(`thesmcgpt19@…` 같은
 * 그룹계정). 그래서 사용량을 사람에게 되돌리려면 계정이메일 → 사람 역색인이 필요하다.
 *
 * **한 계정을 여러 명이 쓰면 되돌릴 수 없다.** 누가 얼마를 썼는지는 계정 단위 집계에
 * 들어 있지 않기 때문이다. 이때 아무에게나 전액을 붙이면 그 사람 사용액이 몇 배로
 * 부풀고 나머지는 0이 된다 — 한도·초과 판정이 통째로 틀린다.
 *
 * 그래서 Q-1대로 **`공용:<계정이메일>` 가상 사용자**로 모으고 개인에게 배분하지 않는다.
 * 배분하려면 "얼마씩 나눌지"를 정해야 하는데 그 근거가 데이터에 없다.
 */

/** 공유 계정 가상 사용자의 접두사. 사내이메일과 섞이지 않게 `:`을 쓴다. */
var SHARED_ACCOUNT_PREFIX = '공용:';

/** 공유 계정의 조직 축이 갈릴 때 쓰는 이름. */
var SHARED_ACCOUNT_ORG = '공용';

/**
 * 계정이메일 → 귀속 대상 색인을 만든다.
 *
 * 공유 여부를 **쓰는 사람 수로** 판정한다. 명부에서 같은 계정이메일을 적은 사람이
 * 둘 이상이면 공유 계정이다.
 * @param {Object} employees 사내이메일 → 명부 레코드
 * @param {Object} dictionary 본부 사전 (`repo_readDivisionDictionary()`)
 * @returns {Object<string, {email: string, isShared: boolean, company: string, division: string, department: string}>} 계정이메일별 귀속 대상
 */
function svc_buildAccountIndex(employees, dictionary) {
  var claims = {};
  var limits = {};
  var emails = Object.keys(employees);

  for (var i = 0; i < emails.length; i++) {
    var seats = employees[emails[i]].seats;
    for (var s = 0; s < seats.length; s++) {
      var accountEmail = lib_normalizeEmail(seats[s].accountEmail);
      // 자기 사내이메일이 그대로 계정이면 역색인할 것이 없다 (Claude가 그렇다).
      if (accountEmail === '' || accountEmail === emails[i]) continue;
      if (!claims[accountEmail]) claims[accountEmail] = [];
      claims[accountEmail].push(emails[i]);

      /*
        계정의 **한도는 쓰는 사람들의 합**이다. 한 명분을 그대로 붙이면
        3명이 쓰는 계정의 한도가 **3분의 1**로 잡혀 멀정한 계정이 초과로 보인다.
        빈 칸은 세어만 둔다 — 기본 한도로 메울지는 기본값을 아는 쪽이 정한다.
      */
      if (!limits[accountEmail]) limits[accountEmail] = { sumUsd: 0, unknown: 0 };
      var limit = seats[s].limit;
      if (limit.kind === 'amount') limits[accountEmail].sumUsd += limit.limitUsd;
      else if (limit.kind !== 'zero') limits[accountEmail].unknown++;
    }
  }

  var index = {};
  var accounts = Object.keys(claims);

  for (var a = 0; a < accounts.length; a++) {
    var owners = claims[accounts[a]];
    if (owners.length === 1) {
      var only = employees[owners[0]];
      var org = only.org;
      index[accounts[a]] = {
        email: owners[0],
        isShared: false,
        limit: limits[accounts[a]] || { sumUsd: 0, unknown: 0 },
        company: org.company,
        division: repo_resolveDivision(org, dictionary).division,
        department: lib_cleanText(org.department, '미지정'),
      };
      continue;
    }
    index[accounts[a]] = svc_describeSharedAccount_(accounts[a], owners, employees, dictionary);
    index[accounts[a]].limit = limits[accounts[a]] || { sumUsd: 0, unknown: 0 };
  }

  return index;
}

/**
 * 공유 계정의 가상 사용자 정보를 만든다.
 *
 * 조직 축은 **공유자가 전부 같은 본부면 그 본부**, 갈리면 `공용`이다 (Q-1).
 * 갈리는데 한 본부로 몰면 그 본부 사용액이 부풀고 다른 본부는 0으로 보인다.
 * @param {string} accountEmail 계정이메일
 * @param {string[]} owners 이 계정을 적은 사내이메일들
 * @param {Object} employees 명부 색인
 * @param {Object} dictionary 본부 사전
 * @returns {{email: string, isShared: boolean, company: string, division: string, department: string}} 가상 사용자 정보
 */
function svc_describeSharedAccount_(accountEmail, owners, employees, dictionary) {
  var company = '';
  var division = '';
  var department = '';
  var isSameOrg = true;

  for (var i = 0; i < owners.length; i++) {
    var org = employees[owners[i]].org;
    var ownerDivision = repo_resolveDivision(org, dictionary).division;
    var ownerDepartment = lib_cleanText(org.department, '미지정');

    if (i === 0) {
      company = org.company;
      division = ownerDivision;
      department = ownerDepartment;
      continue;
    }
    if (org.company !== company || ownerDivision !== division || ownerDepartment !== department) {
      isSameOrg = false;
      break;
    }
  }

  return {
    email: SHARED_ACCOUNT_PREFIX + accountEmail,
    isShared: true,
    // 몇 명이 쓰는지. 화면이 `공용 (3명)`으로 보여줘 `(명부 없음)`과 구분한다 —
    // 둘은 전혀 다른 상태인데 같은 칸에 찍히면 매칭이 깨진 줄 안다.
    ownerCount: owners.length,
    company: isSameOrg ? company : SHARED_ACCOUNT_ORG,
    division: isSameOrg ? division : SHARED_ACCOUNT_ORG,
    department: isSameOrg ? department : SHARED_ACCOUNT_ORG,
  };
}

/**
 * 사용량 행의 계정이메일을 귀속 대상으로 바꾼다.
 *
 * 색인에 없으면 계정이메일을 그대로 쓴다 — 명부에 없는 계정도 **버리지 않아야**
 * 합계가 조용히 줄지 않는다(진단에서 `미등록`으로 드러난다).
 * @param {string} accountEmail 사용량 탭의 `user_email`
 * @param {Object} accountIndex `svc_buildAccountIndex()` 결과
 * @returns {{email: string, isShared: boolean}} 귀속 대상
 */
function svc_resolveAccountOwner(accountEmail, accountIndex) {
  var found = accountIndex[accountEmail];
  if (found) return found;
  return { email: accountEmail, isShared: false };
}
