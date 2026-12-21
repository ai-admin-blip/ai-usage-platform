/**
 * ===================================================================
 * AI 사용량 관리 플랫폼 — GAS 백엔드 진입점
 * ===================================================================
 * 이 파일에는 **라우팅만** 둔다. 비즈니스 로직은 `services/`·`auth/`에 둔다 (CLAUDE.md 3절).
 *
 * 배포 설정 (Apps Script → 배포 → 새 배포 → 웹 앱)
 *   - 실행 계정: 나 (시트·외부 API 접근 권한이 필요하므로)
 *   - 액세스 권한: 모든 사용자
 *
 * ⚠️ "모든 사용자"로 배포되므로 URL을 아는 누구나 호출할 수 있다.
 *    따라서 **모든 action의 인증·권한을 이 파일에서 검증**한다. URL 비공개에 의존하지 않는다.
 */

/**
 * 배포 버전. 연결 확인(`ping`) 응답에 포함된다.
 *
 * ⚠️ **GAS 코드를 고칠 때마다 반드시 올린다.** 편집기에 붙여넣기만 하고 재배포하지 않으면
 * 웹앱은 옛 코드를 계속 돌리는데, 버전이 같으면 **겉에서 그 차이를 알 방법이 없다.**
 * 실제로 해시 알고리즘 식별자를 바꾼 뒤 재배포를 빠뜨려,
 * 편집기로 만든 계정이 웹앱에서는 "비밀번호 불일치"로 거부되는 일이 있었다.
 * `ping`의 version을 보고 배포본 세대를 확인할 수 있어야 한다.
 */
var APP_VERSION = '0.51.0';

/**
 * 인증이 필요 없는 action.
 *
 * 라우트가 `access`를 적지 않으면 **관리자 전용으로 간주**한다(아래 `resolveAccess_`).
 * 기본값을 가장 좁게 두는 이유: 새 action을 추가하면서 권한 선언을 깜빡해도
 * 조용히 공개되지 않게 하기 위함이다.
 */
var ACCESS_PUBLIC = 'PUBLIC';

/**
 * 프론트(GitHub Pages)에서 보내는 POST 요청을 처리한다.
 *
 * 요청 본문이 `text/plain`인 이유:
 * `application/json`이나 커스텀 헤더를 쓰면 브라우저가 CORS 프리플라이트(`OPTIONS`)를 보내는데
 * GAS 웹앱은 `OPTIONS`를 처리하지 못한다. 그래서 JSON을 문자열로 받아 여기서 파싱한다.
 * @param {GoogleAppsScript.Events.DoPost} e POST 이벤트
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 봉투 응답
 */
function doPost(e) {
  var requestId = Utilities.getUuid();

  try {
    var request = parseRequest_(e);
    if (!request.action) {
      return jsonError_('BAD_REQUEST', 'action이 지정되지 않았습니다.', requestId);
    }

    var route = ROUTES[request.action];
    if (!route) {
      return jsonError_('UNKNOWN_ACTION', '알 수 없는 action입니다: ' + request.action, requestId);
    }

    var session = authorize_(route, request.token);
    var payload = request.payload || {};
    // 권한을 **먼저** 본 뒤에 캐시를 본다. 순서를 바꾸면 통과하지 못할 요청이
    // 캐시에서 답을 받아 간다 (§5.3).
    var data = cache_aroundQuery_(request.action, route, payload, function () {
      return route.handler(payload, {
        session: session,
        token: request.token,
        requestId: requestId,
      });
    });
    return jsonOk_(data);
  } catch (error) {
    return handleError_(error, requestId);
  }
}

/**
 * 라우트의 요구 권한을 적용하고 세션을 돌려준다.
 *
 * 비밀번호 강제 변경을 여기서 막는 이유: 임시 비밀번호 상태로 조회 API를 쓸 수 있으면
 * "최초 로그인 시 변경 강제"(D-1)가 사실상 선택 사항이 된다.
 * @param {Object} route 라우트 정의
 * @param {string|null} token 세션 토큰
 * @returns {Object|null} 세션. 공개 라우트면 null
 * @throws {Error} 인증·권한·비밀번호 변경 요구 위반
 */
function authorize_(route, token) {
  var access = resolveAccess_(route);
  if (access === ACCESS_PUBLIC) return null;

  var session = auth_readSession(token);
  if (session === null) {
    /*
      임시 공개가 열려 있으면 **`guestReadable`을 적은 라우트만** 통과시킨다.
      기본은 막힘이다 — 라우트에 아무것도 안 적으면 열려 있어도 안 들어온다.
      그래서 라이선스 해지·계정 초기화·명부 삭제처럼 **되돌릴 수 없는 일**은
      열려 있는 동안에도 그대로 막힌다.
      세션은 `null`로 남긴다 — 핸들러가 "누가 했는지"를 지어내지 않게 하기 위해서다.
    */
    if (route.guestReadable === true && svc_isGuestAccessOpen()) return null;

    throw auth_error_(AUTH_ERRORS.UNAUTHORIZED, '로그인이 필요하거나 세션이 만료되었습니다.');
  }

  auth_requireRole(session, access);

  if (session.mustChangePassword && !route.allowPasswordChangePending) {
    throw auth_error_(
      AUTH_ERRORS.PASSWORD_CHANGE_REQUIRED,
      '최초 로그인입니다. 비밀번호를 먼저 변경하세요.',
    );
  }
  return session;
}

/**
 * 라우트의 접근 등급을 결정한다. 선언이 없으면 **관리자 전용**이다.
 * @param {Object} route 라우트 정의
 * @returns {string} `ACCESS_PUBLIC` 또는 `ROLES`의 값
 */
function resolveAccess_(route) {
  return route.access || ROLES.ADMIN;
}

/**
 * 오류를 응답으로 바꾼다.
 *
 * 코드가 붙은 오류(`auth_error_`)만 메시지를 그대로 내보낸다. 그 외에는
 * 내부 메시지에 시트 이름·행 번호 같은 구조 정보가 섞일 수 있어 숨기고 로그에만 남긴다.
 * @param {*} error 발생한 오류
 * @param {string} requestId 추적용 요청 ID
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 봉투 응답
 */
function handleError_(error, requestId) {
  if (error && error.code) {
    return jsonError_(error.code, error.message, requestId);
  }
  Logger.log('[' + requestId + '] ' + (error && error.stack ? error.stack : error));
  return jsonError_('INTERNAL_ERROR', '서버 처리 중 오류가 발생했습니다.', requestId);
}

/**
 * GET 요청 처리.
 *
 * 프론트는 GitHub Pages가 서빙하므로 GAS는 화면을 반환하지 않는다.
 * 배포 상태를 눈으로 확인할 용도로만 둔다.
 * @returns {GoogleAppsScript.Content.TextOutput} 상태 JSON
 */
function doGet() {
  return jsonOk_({ service: 'ai-usage-platform', version: APP_VERSION });
}

/**
 * 요청 본문을 파싱한다.
 * @param {GoogleAppsScript.Events.DoPost} e POST 이벤트
 * @returns {{action: string, token: string|null, payload: Object}} 파싱된 요청
 * @throws {Error} 본문이 JSON이 아닌 경우
 */
function parseRequest_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return { action: '', token: null, payload: {} };
  }
  var parsed = JSON.parse(e.postData.contents);
  return {
    action: String(parsed.action || ''),
    token: parsed.token ? String(parsed.token) : null,
    payload: parsed.payload || {},
  };
}

/**
 * action 이름 → 라우트 정의.
 *
 * 각 라우트는 `{access?, allowPasswordChangePending?, handler}` 형태다.
 * `access`를 생략하면 관리자 전용이며, 핸들러는 `(payload, context) => data`로 호출된다.
 * 던진 예외는 `doPost`가 일괄 처리한다.
 */
var ROUTES = {
  // ── 공개 ──────────────────────────────────────────────────────
  /** 연결 확인용. 민감한 정보를 담지 않는다. */
  ping: {
    access: ACCESS_PUBLIC,
    handler: function () {
      return {
        pong: true,
        serverTime: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'),
        version: APP_VERSION,
      };
    },
  },

  /** 로그인. 실패해도 사유를 구분해 알려주지 않는다. */
  login: {
    access: ACCESS_PUBLIC,
    handler: function (payload, context) {
      return svc_login(payload, context.requestId);
    },
  },

  // ── 로그인한 모든 사용자 ───────────────────────────────────────
  /** 로그아웃. 비밀번호 변경 대기 상태에서도 허용한다. */
  logout: {
    access: ROLES.EMPLOYEE,
    allowPasswordChangePending: true,
    handler: function (payload, context) {
      return svc_logout(context.session, context.token, context.requestId);
    },
  },

  /** 현재 로그인 사용자 정보. 새로고침 시 세션 복원에 쓴다. */
  me: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    access: ROLES.EMPLOYEE,
    allowPasswordChangePending: true,
    handler: function (payload, context) {
      return svc_me(context.session);
    },
  },

  /** 비밀번호 변경. 강제 변경 플로우의 유일한 출구다. */
  changePassword: {
    access: ROLES.EMPLOYEE,
    allowPasswordChangePending: true,
    handler: function (payload, context) {
      return svc_changePassword(context.session, payload, context.requestId);
    },
  },

  // ── 관리자 전용 (access 생략 = ADMIN) ─────────────────────────
  /** 시트 구조가 코드의 기대와 맞는지 점검한다. */
  verifySheets: {
    handler: function () {
      return { results: svc_verifySheetStructure() };
    },
  },

  /** 자동 생성 탭에 헤더를 기록한다. (멱등) */
  setupAutoSheets: {
    handler: function () {
      return svc_setupAutoSheets();
    },
  },

  /** 본부 사전이 명부를 얼마나 덮고 있는지 점검한다. */
  checkOrgMapping: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function () {
      return svc_checkOrgMappingCoverage();
    },
  },

  /** 본부 사전 전체를 돌려준다. (관리자 설정 화면용) */
  listOrgMapping: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function () {
      return { rows: svc_listDivisionDictionary() };
    },
  },

  /**
   * 본부 사전을 한 건 고친다. (조직 매핑 화면용)
   *
   * 네 동작을 **한 라우트로** 묶은 이유: 네 개를 따로 두면 감사 로그 기록과
   * 오류 처리가 네 군데로 갈라진다. `payload.action`으로 갈라 `svc_applyOrgMappingChange`가
   * 모두 같은 방식으로 기록한다.
   *
   * `removeDivision`은 **되돌릴 수 없다** — 별칭·부서가 함께 사라진다.
   * 화면이 확인 단계를 거친다 (§5.4).
   */
  applyOrgMapping: {
    handler: function (payload, context) {
      return svc_applyOrgMappingChange(payload, context.session, context.requestId);
    },
  },

  /** 계정 목록. 솔트·해시는 포함되지 않는다. */
  listAccounts: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function () {
      return svc_listAccounts();
    },
  },

  /** 계정 생성. 임시 비밀번호는 이 응답에만 1회 실린다. */
  createAccount: {
    handler: function (payload, context) {
      return svc_createAccount(payload, context.session, context.requestId);
    },
  },

  /** 비밀번호 초기화. 대상자의 기존 세션은 모두 끊긴다. */
  resetPassword: {
    handler: function (payload, context) {
      return svc_resetPassword(payload, context.session, context.requestId);
    },
  },

  /** 역할 변경. 대상자의 기존 세션은 모두 끊긴다. */
  setAccountRole: {
    handler: function (payload, context) {
      return svc_setAccountRole(payload, context.session, context.requestId);
    },
  },

  /** 로그인 실패로 잠긴 계정을 푼다. */
  unlockAccount: {
    handler: function (payload, context) {
      return svc_unlockAccount(payload, context.session, context.requestId);
    },
  },

  /** 명부 재직자 중 계정이 없는 사람에게 일괄 발급한다. (기본 100명씩) */
  provisionEmployeeAccounts: {
    handler: function (payload, context) {
      return svc_provisionEmployeeAccounts(payload, context.session, context.requestId);
    },
  },

  // ── 집계·조회 (스텝 6) ────────────────────────────────────────
  /** 대시보드 상단 KPI 요약. 실청구 금액이 포함되므로 관리자 전용이다 (Q-9). */
  usageSummary: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getUsageSummary(payload);
    },
  },

  /** 본부별 사용액. */
  spendByDivision: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getSpendByDivision(payload);
    },
  },

  /** 구독별 사용액. 등급 미해결분은 그룹 키로 담긴다. */
  spendBySubscription: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getSpendBySubscription(payload);
    },
  },

  /** 모델별 사용액. */
  spendByModel: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getSpendByModel(payload);
    },
  },

  /** 제품별 사용액. */
  spendByProduct: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getSpendByProduct(payload);
    },
  },

  /**
   * 원화 환산 환율. 통화 토글이 화면 상단에 있어 페이지보다 먼저 필요하다.
   *
   * 임직원도 호출할 수 있게 둔 이유: 임직원 포털에서도 본인 사용액을 원화로 볼 수 있어야
   * 하는데, 환율은 **민감 정보가 아니다**(공시 환율). 여기에 관리자 전용을 걸면
   * 임직원 화면에서 토글만 동작하지 않는다.
   */
  exchangeRate: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    access: ROLES.EMPLOYEE,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getExchangeRate(payload);
    },
  },

  /** 월별 환율 수집. 트리거와 수동 재수집이 함께 쓴다. */
  collectExchangeRate: {
    handler: function (payload) {
      return svc_collectMonthlyExchangeRate(payload && payload.month);
    },
  },

  /** 환율이 없는 과거 달을 소급 수집한다. */
  backfillExchangeRates: {
    handler: function (payload) {
      return svc_backfillExchangeRates(payload && lib_parseNumber(payload.limit));
    },
  },

  /** 월별 추이. */
  spendTrend: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getSpendTrend(payload);
    },
  },

  /**
   * 조회 여러 개를 **한 번의 실행으로** 처리한다.
   *
   * 왜 필요한가: 요청 하나하나가 비싸다.
   * ① `/exec`는 **302 리다이렉트**를 거쳤 왕복이 두 번이고,
   * ② GAS는 같은 사용자의 실행을 **줄 세우며**,
   * ③ 실행마다 14,000줄짜리 스크립트를 새로 띄운다.
   * 대시보드 한 화면이 6번을 그렇게 했다 — 캐시로는 줄 수 없고 **호출 수를**
   * 줄여야 한다. 묶으면 `io_readAll` 캐시까지 공유돼 `_집계_월별`을 한 번만 읽는다.
   *
   * **하나가 실패해도 나머지는 돌려준다** — 그게 원래 쪼개 둔 이유였으므로
   * 결과를 action별 봉투로 돌려 그 성질을 그대로 지킨다.
   *
   * **권한은 개별로 다시 본다.** 묶음에 넣었다고 검사를 건너뛰면,
   * 손님(임시 공개)이 관리자 조회를 여기 실어 보내는 **우회로가** 된다.
   * 쓰기 action은 `batchable`이 없어 통과하지 못한다 — 기본은 막힘이다.
   */
  batch: {
    access: ACCESS_PUBLIC,
    handler: function (payload, context) {
      return svc_runBatch(payload, context);
    },
  },

  /**
   * 임시 공개 상태. **공개 라우트다** — 로그인 화면이 이 값을 보고
   * 들여보낼지 정해야 하므로 토큰 없이도 읽힐 수 있어야 한다.
   * 남은 시간만 돌려주고 누가 열었는지는 담지 않는다 (§5.7).
   */
  guestAccess: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    access: ACCESS_PUBLIC,
    handler: function () {
      return svc_getGuestAccess();
    },
  },

  /** 임시 공개 열기·잠금. 관리자 전용이고 `confirm` 없이는 아무것도 하지 않는다. */
  setGuestAccess: {
    handler: function (payload, context) {
      return svc_setGuestAccess(payload, context);
    },
  },

  /** 본부 → 부서 → 개인 드릴다운. */
  drilldown: {
    /*
      **전사 공통 조회라 응답을 담는다** (Q-94). 사람마다 다른 값이 아니고
      쓰기가 없다. 시트에 쓰면 `io_forgetCache`가 바로 무효화하고, 그걸 놓쳐도
      10분이면 만료된다. `myUsage`처럼 세션을 보는 조회에는 **적지 않는다.**
    */
    cacheable: true,
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    // 임시 공개(설정 화면)가 열려 있을 때 로그인 없이도 읽힐 수 있다. 쓰기는 없다.
    guestReadable: true,
    handler: function (payload) {
      return svc_getDrilldown(payload);
    },
  },

  /**
   * 본부 내보내기 **미리보기**. 아무것도 쓰지 않는다.
   *
   * 실행과 같은 함수로 재료를 만든다 — 미리보기가 보여준 숫자와 실제로 쓰이는
   * 숫자가 다르면 확인 단계의 뜻이 사라진다.
   */
  previewDivisionExport: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function (payload) {
      return svc_previewDivisionExport(payload);
    },
  },

  /**
   * 🔴 본부별 시트에 실제로 쓴다. **다른 스프레드시트의 탭을 덮어쓴다.**
   *
   * `batchable`을 적지 않는다 — 묶음에는 조회만 들어간다 (Q-75).
   * `confirm` 없이 부르면 미리보기만 돌려주고 아무것도 쓰지 않는다 (§5.4).
   */
  exportDivisions: {
    handler: function (payload, context) {
      return svc_exportDivisions(payload, context.session, context.requestId);
    },
  },

  /** 사전 집계 재생성. 트리거와 수동 재동기화가 함께 쓴다. */
  rebuildRollups: {
    handler: function (payload) {
      return svc_rebuildRollups(payload && payload.month);
    },
  },

  /**
   * 한 달만 다시 집계한다. 화면의 "재집계" 버튼이 쓴다.
   *
   * 전체가 아니라 한 달인 이유: 12개월을 돌리면 4분이 걸려 사용자가 버튼을 누른 채로
   * 한참 기다린다. 선택한 달만 돌리면 20초 남짓이라 기다릴 만하다.
   * 과거 달 전체는 매일 도는 트리거가 맡는다.
   */
  refreshMonth: {
    handler: function (payload) {
      return svc_rebuildRollups(payload && payload.month);
    },
  },

  /** 집계가 빠진 달을 찾아 메운다. 수기로 채운 과거 데이터가 이걸로 올라온다. */
  repairRollups: {
    handler: function (payload) {
      return svc_repairRollups(payload && lib_parseNumber(payload.budgetMs));
    },
  },

  /** 두 집계 탭과 사용량 탭의 월이 어긋났는지 점검한다. */
  rollupGaps: {
    handler: function () {
      return svc_findRollupGaps();
    },
  },

  /**
   * 사용량이 있는 **모든 달**을 집계한다. 트리거와 "전체 재집계"가 쓴다.
   *
   * 6분 제한에 걸릴 것 같으면 남은 달을 `remaining`에 담아 돌려주므로,
   * 호출 측이 그대로 다시 호출하면 이어서 진행된다.
   */
  rebuildAllRollups: {
    handler: function (payload) {
      return svc_rebuildAllRollups(payload && lib_parseNumber(payload.budgetMs));
    },
  },

  /**
   * 본인 사용량. **임직원도 호출할 수 있는 유일한 조회 action이다.**
   * 대상 이메일은 서버가 세션으로 덮어쓰므로 타인 데이터가 나가지 않는다.
   */
  myUsage: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    access: ROLES.EMPLOYEE,
    handler: function (payload, context) {
      return svc_getMyUsage(payload, context.session);
    },
  },

  /** 최근 감사 로그. */
  recentAudit: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function (payload) {
      return { entries: repo_readRecentAudit(lib_parseNumber(payload && payload.limit) || 50) };
    },
  },

  /** 퇴사자가 재직자 명부에 남아 있는지 점검한다. 읽기 전용이다. */
  resignedInActive: {
    handler: function () {
      return svc_findResignedInActive();
    },
  },

  /**
   * 퇴사자의 행을 재직자 명부에서 지운다. **되돌릴 수 없다.**
   *
   * `payload.confirm`이 true가 아니면 **지우지 않고 대상만** 돌려준다 (§5.4 확인 단계).
   * 화면은 그 목록을 보여주고 사용자가 동의한 뒤에 `confirm`을 실어 다시 호출한다.
   */
  cleanupActiveRoster: {
    handler: function (payload, context) {
      return svc_removeResignedFromActive(payload, context.session, context.requestId);
    },
  },

  /**
   * Claude Enterprise 1인 한도를 API에서 읽어 명부에 반영한다.
   *
   * `payload.dryRun`이 true면 쓰지 않고 비교 결과만 돌려준다.
   */
  syncClaudeEntLimits: {
    handler: function (payload, context) {
      return svc_syncClaudeEntLimits(payload, context.session, context.requestId);
    },
  },

  /** 할당 좌석수(= 멤버 + 대기 초대)를 `API연동` 탭에 반영한다. */
  syncClaudeEntSeats: {
    handler: function (payload, context) {
      return svc_syncClaudeEntSeats(payload, context.session, context.requestId);
    },
  },

  /** 퇴사자 중 라이선스가 남은 사람. 읽기 전용이다. */
  resignedWithLicense: {
    handler: function () {
      return svc_findResignedWithLicense();
    },
  },

  /** 부여·해지 대상을 **한 스냅샷에서** 갈라 돌려준다. (라이선스 화면용) */
  licenseCandidates: {
    // 한 번의 실행으로 **묶어 부를 수 있는** 조회다 (`batch`). 쓰기는 묶지 않는다.
    batchable: true,
    handler: function () {
      return svc_listLicenseCandidates();
    },
  },

  /**
   * 화면에서 체크한 사람들의 라이선스를 한 번에 처리한다.
   * `payload.confirm`이 true가 아니면 아무것도 하지 않는다 (§5.4).
   */
  applyLicenseChanges: {
    handler: function (payload, context) {
      return svc_applyLicenseChanges(payload, context.session, context.requestId);
    },
  },

  /**
   * 퇴사자의 Claude 라이선스를 해제한다. **되돌릴 수 없다.**
   * `payload.confirm`이 true가 아니면 대상만 돌려준다 (§5.4).
   */
  revokeResignedLicenses: {
    handler: function (payload, context) {
      return svc_revokeResignedLicenses(payload, context.session, context.requestId);
    },
  },

  /** 한 사람의 Claude 라이선스를 해제한다. `confirm` 필요. */
  revokeLicense: {
    handler: function (payload, context) {
      return svc_revokeClaudeLicense(payload, context.session, context.requestId);
    },
  },

  /** 한 사람에게 Claude 라이선스를 부여한다(초대). `confirm` 필요. */
  grantLicense: {
    handler: function (payload, context) {
      return svc_grantClaudeLicense(payload, context.session, context.requestId);
    },
  },
};

/**
 * 성공 응답을 만든다.
 * @param {*} data 응답 데이터
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 봉투
 */
function jsonOk_(data) {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, data: data })).setMimeType(
    ContentService.MimeType.JSON,
  );
}

/**
 * 오류 응답을 만든다. HTTP 상태는 항상 200이며 본문의 `ok`로 성패를 구분한다.
 * @param {string} code 오류 코드
 * @param {string} message 사용자에게 보여줄 메시지
 * @param {string} requestId 추적용 요청 ID
 * @returns {GoogleAppsScript.Content.TextOutput} JSON 봉투
 */
function jsonError_(code, message, requestId) {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: false, error: { code: code, message: message, requestId: requestId } }),
  ).setMimeType(ContentService.MimeType.JSON);
}
