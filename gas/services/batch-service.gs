/**
 * ===================================================================
 * 묶음 조회 — 요청 여러 개를 한 실행으로
 * ===================================================================
 *
 * 요청 하나하나가 비싸다: `/exec`가 302를 거쳐 왕복이 두 번이고, GAS는 같은 사용자의
 * 실행을 줄 세우며, 실행마다 스크립트를 통째로 새로 띄운다. 대시보드 한 화면이
 * 그걸 여섯 번 했다.
 *
 * 묶으면 **콜드 스타트 한 번 · 왕복 한 번**이고, `io_readAll` 캐시가 공유돼
 * `_집계_월별`을 한 번만 읽는다 — 합친 일의 양 자체가 줄어든다.
 */

/**
 * 한 묶음에 담을 수 있는 최대 요청 수.
 *
 * 상한을 두는 이유: 묶음은 **하나의 실행**이라 6분 제한을 함께 쓴다. 무한정 받으면
 * 느린 조회 여러 개가 한 실행에 몰려 **통째로 시간 초과**가 나고, 그러면 하나도 못 받는다.
 * 지금 가장 많이 묶이는 화면이 대시보드(6개)라 여유를 두고 잡았다.
 */
var BATCH_MAX_REQUESTS = 12;

/**
 * 묶음 요청을 처리한다.
 *
 * 결과를 action별 봉투로 돌려주는 이유: 쪼개 두었던 원래 이유가 **"하나가 실패해도
 * 나머지는 보여야 한다"**였다. 묶으면서 그 성질을 잃으면 사전 하나 깨졌을 때
 * KPI까지 함께 사라진다 — 묶기 전보다 나빠진다.
 * @param {{requests: Object[]}} payload 묶을 요청들
 * @param {{token: string|null, requestId: string}} context 요청 컨텍스트
 * @returns {{results: Object[]}} action별 결과
 * @throws {Error} 요청 목록이 없거나 상한을 넘은 경우
 */
function svc_runBatch(payload, context) {
  var requests = payload && payload.requests;
  if (!(requests instanceof Array) || requests.length === 0) {
    throw new Error('requests 배열이 필요합니다.');
  }
  if (requests.length > BATCH_MAX_REQUESTS) {
    throw new Error(
      '한 번에 ' + BATCH_MAX_REQUESTS + '개까지만 묶을 수 있습니다: ' + requests.length + '개',
    );
  }

  var results = [];
  for (var i = 0; i < requests.length; i++) {
    results.push(svc_runBatchItem_(requests[i], context));
  }
  return { results: results };
}

/**
 * 묶음 안의 요청 하나를 처리한다. **던지지 않고 결과에 담는다.**
 * @param {{action: string, payload: Object}} request 요청 하나
 * @param {Object} context 요청 컨텍스트
 * @returns {{action: string, ok: boolean, data: *, error: Object|null}} 결과 봉투
 */
function svc_runBatchItem_(request, context) {
  var action = lib_cleanText(request && request.action);

  try {
    var route = ROUTES[action];
    if (!route) throw new Error('알 수 없는 action입니다: ' + action);

    /*
      **묶음에 넣을 수 있는 action만** 통과시킨다. 기본은 막힘이라, 라우트에
      `batchable`을 안 적으면 들어오지 못한다 — 쓰기 action이 여기로 새지 않는다.
      `batch` 자신도 막는다. 안 막으면 묶음 안에 묶음을 넣어 재귀로 실행 시간을
      얼마든지 늘릴 수 있다.
    */
    if (action === 'batch' || route.batchable !== true) {
      throw new Error('묶어 부를 수 없는 action입니다: ' + action);
    }

    /*
      **권한을 개별로 다시 본다.** 묶음에 넣었다고 검사를 건너뛰면, 손님(임시 공개)이
      관리자 조회를 여기 실어 보내는 우회로가 된다 (CLAUDE.md §5.3).
    */
    var session = authorize_(route, context.token);
    var payload = request.payload || {};
    var data = cache_aroundQuery_(action, route, payload, function () {
      return route.handler(payload, {
        session: session,
        token: context.token,
        requestId: context.requestId,
      });
    });

    return { action: action, ok: true, data: data, error: null };
  } catch (error) {
    return {
      action: action,
      ok: false,
      data: null,
      // 바깥 봉투와 **같은 모양**으로 돌려준다. 화면이 두 가지 오류 형태를 알 필요가 없다.
      error: { code: svc_batchErrorCode_(error), message: error.message },
    };
  }
}

/**
 * 오류에서 코드를 꺼낸다. 인증 오류는 코드를 보존해야 화면이 세션 만료를 구분한다.
 * @param {Error} error 잡은 오류
 * @returns {string} 오류 코드
 */
function svc_batchErrorCode_(error) {
  return error && error.code ? error.code : 'INTERNAL_ERROR';
}
