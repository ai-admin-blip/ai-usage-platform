/**
 * ===================================================================
 * 임시 공개 — 로그인 없이 조회만 허용하는 스위치
 * ===================================================================
 *
 * **왜 서버에 두는가**: 프론트 가드(`RequireAuth`)만 풀면 화면은 열리지만 모든 API가
 * 막혀 빈 화면이 된다. 요청마다 막는 쪽이 GAS이므로 스위치도 여기 있어야 한다
 * (CLAUDE.md §5.3 — 프론트에서 가리는 방식 금지).
 *
 * **왜 시한부인가**: 이 웹앱은 "액세스: 모든 사용자"로 배포돼 있어, 열려 있는 동안은
 * **URL을 아는 누구나** 전사 사용량과 개인 이메일을 본다. 다시 잠그는 일을 사람의
 * 기억에 맡기면 언젠가 반드시 잊는다 — 그래서 **만료 시각을 저장하고 지나면 스스로
 * 닫힌다.** 끄는 것을 깜빡해도 위험이 무한정 이어지지 않는다.
 *
 * **왜 조회만인가**: 열린 동안에도 라이선스 해지·계정 초기화·명부 삭제는 **그대로
 * 막힌다.** 되돌릴 수 없는 일까지 열면 "잠깐 보여주려던 것"의 대가가 너무 크다.
 * 라우트에 `guestReadable: true`를 적은 것만 통과한다 — 기본은 막힘이다.
 */

/** 만료 시각(epoch ms)을 담는 스크립트 속성 이름. */
var GUEST_ACCESS_PROPERTY = 'GUEST_ACCESS_UNTIL';

/** 한 번에 열 수 있는 최대 시간(분). 더 길게 열려면 다시 누른다. */
var GUEST_ACCESS_MAX_MINUTES = 240;

/**
 * 임시 공개 상태를 돌려준다. **공개 라우트다** — 로그인 화면이 이 값을 보고
 * 들여보낼지 정해야 하므로 토큰 없이도 읽을 수 있어야 한다.
 *
 * 만료 시각만 돌려주고 "누가 열었는지"는 담지 않는다. 로그인하지 않은 사람에게
 * 사내 이메일을 알려줄 이유가 없다 (§5.7).
 * @returns {{isOpen: boolean, untilIso: string, remainingMinutes: number, maxMinutes: number}} 공개 상태
 */
function svc_getGuestAccess() {
  var until = svc_readGuestAccessUntil_();
  var now = Date.now();

  if (until <= now) {
    return {
      isOpen: false,
      untilIso: '',
      remainingMinutes: 0,
      maxMinutes: GUEST_ACCESS_MAX_MINUTES,
    };
  }

  return {
    isOpen: true,
    untilIso: new Date(until).toISOString(),
    // 올림한다. 30초 남았는데 `0분`으로 보이면 이미 닫힌 줄 안다.
    remainingMinutes: Math.ceil((until - now) / 60000),
    maxMinutes: GUEST_ACCESS_MAX_MINUTES,
  };
}

/**
 * 저장된 만료 시각을 읽는다.
 *
 * 숫자가 아니면 **0으로 본다**(닫힘). 속성이 손상됐을 때 열린 쪽으로 기울면
 * 아무도 모르는 사이에 공개 상태가 된다 — 모르면 잠그는 쪽이 안전하다.
 * @returns {number} epoch ms. 없거나 이상하면 0
 */
function svc_readGuestAccessUntil_() {
  var raw = PropertiesService.getScriptProperties().getProperty(GUEST_ACCESS_PROPERTY);
  var value = Number(raw);
  return isNaN(value) ? 0 : value;
}

/**
 * 지금 임시 공개가 열려 있는지. `authorize_`가 쓴다.
 * @returns {boolean} 열려 있으면 true
 */
function svc_isGuestAccessOpen() {
  return svc_readGuestAccessUntil_() > Date.now();
}

/**
 * 임시 공개를 열거나 닫는다. **관리자 전용이고 `confirm` 없이는 아무것도 하지 않는다** (§5.4).
 *
 * 여는 것도 확인 단계를 두는 이유: 되돌릴 수 있는 작업이지만 **되돌리기 전까지
 * 데이터가 이미 나가 있다.** 눌렀다는 사실 자체가 의도여야 한다.
 *
 * 감사 로그는 **열고 나서** 남긴다. 실패했는데 "열었다"고 기록하는 편이 더 나쁘다
 * (Q-47과 같은 이유 — 되돌릴 수 있는 작업이다).
 * @param {{minutes?: number, confirm?: boolean}} payload 열 시간(분). 0이면 닫는다
 * @param {Object} context 요청 컨텍스트 (`session`, `requestId`)
 * @returns {Object} 바뀐 뒤의 공개 상태 + `applied`
 */
function svc_setGuestAccess(payload, context) {
  var settings = payload || {};
  var minutes = Math.floor(Number(settings.minutes) || 0);
  var session = context && context.session;
  var actor = session && session.email ? session.email : '(알 수 없음)';

  if (minutes > GUEST_ACCESS_MAX_MINUTES) minutes = GUEST_ACCESS_MAX_MINUTES;
  if (minutes < 0) minutes = 0;

  var before = svc_getGuestAccess();

  if (!settings.confirm) {
    // 무엇이 바뀔지만 돌려준다. 화면이 확인 창에 쓸 값이다.
    return {
      applied: false,
      reason: '확인이 필요합니다.',
      requestedMinutes: minutes,
      before: before,
      after: before,
    };
  }

  var properties = PropertiesService.getScriptProperties();
  if (minutes === 0) {
    properties.deleteProperty(GUEST_ACCESS_PROPERTY);
  } else {
    properties.setProperty(GUEST_ACCESS_PROPERTY, String(Date.now() + minutes * 60000));
  }

  var after = svc_getGuestAccess();

  repo_appendAudit(
    {
      actor: actor,
      action: 'setGuestAccess',
      before: before.isOpen ? before.remainingMinutes + '분 남음' : '잠김',
      after: after.isOpen ? minutes + '분 공개 (' + after.untilIso + '까지)' : '잠김',
      result: AUDIT_RESULT.SUCCESS,
    },
    (context && context.requestId) || 'guest-access',
  );

  return { applied: true, reason: '', requestedMinutes: minutes, before: before, after: after };
}
