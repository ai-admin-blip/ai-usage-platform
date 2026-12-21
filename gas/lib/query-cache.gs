/**
 * ===================================================================
 * 조회 응답 캐시 — 시트를 아예 안 여는 길
 * ===================================================================
 *
 * 왜 필요한가 (2026-12-21 실측, Q-93): 조회 비용은 **읽는 행 수가 아니라 시트
 * 호출 횟수**에 붙는다. 호출당 약 280ms이고 `usageSummary` 하나가 탭을 다섯 개
 * 읽는다. 행을 줄여도, 파싱을 줄여도 거의 안 변한다 — 줄이려면 **시트를 안 여는**
 * 수밖에 없다.
 *
 * 집계 탭은 하루 한 번(04:00 트리거) 바뀌는데 총무팀은 하루 종일 같은 화면을 본다.
 * 그 사이의 조회는 **전부 같은 답**이다.
 *
 * ⚠️ 캐시의 값은 속도고 대가는 **낡을 위험**이다. 셋으로 줄였다:
 *   ① **쓰기가 곧 무효화다.** `io_forgetCache`에 얹었다 — 시트에 쓰는 함수는 전부
 *      그걸 부르므로(§9.8) 새 쓰기 경로를 만들어도 자동으로 덮인다. 두 군데서
 *      가르면 한쪽을 반드시 빼뜨린다 (Q-67).
 *   ② **스스로 만료된다.** 무효화를 어쩌다 놓쳐도 10분이면 낫는다. 영원히 낡는
 *      캐시는 만들지 않는다 (Q-68이 임시 공개에서 세운 것과 같은 규칙).
 *   ③ **사람마다 다른 응답은 담지 않는다.** 담는 것은 라우트에 `cacheable`을 적은
 *      **전사 공통 조회**뿐이다. `myUsage`처럼 세션을 보는 조회가 섞이면 남의 숫자가
 *      돌아간다 (§5.3). 기본이 '안 담음'이라 빠뜨려도 새지 않는다.
 */

/** 캐시 세대를 담는 스크립트 속성 이름. 이 값이 바뀌면 이전 캐시는 전부 못 쓰게 된다. */
var PROP_QUERY_CACHE_GENERATION = 'QUERY_CACHE_GENERATION';

/**
 * 캐시 수명(초). 10분.
 *
 * 무효화가 제대로 돌면 이 값은 쓰이지 않는다. 그래도 짧게 두는 이유는 **무효화를
 * 놓쳤을 때의 상한**이기 때문이다 — 사람이 "이상한데" 하고 한 번 더 눌러 볼 만한
 * 시간보다 짧아야 한다.
 */
var QUERY_CACHE_TTL_SECONDS = 600;

/**
 * 한 칸에 담을 수 있는 최대 길이.
 *
 * `CacheService`의 상한은 100KB다. 넘으면 `put`이 던지는데, 그 예외가 조회를
 * 통째로 실패시키면 **캐시가 없는 편이 나았던 것**이 된다. 상한에 못 미치게
 * 잡아 두고 큰 응답은 그냥 안 담는다 (느릴 뿐 틀리지 않는다).
 */
var QUERY_CACHE_MAX_CHARS = 90000;

/** 캐시 키의 최대 길이. `CacheService`의 키 상한은 250자다. */
var QUERY_CACHE_MAX_KEY = 240;

/** 한 실행에서 세대를 두 번 올리지 않기 위한 표시. */
var _queryCacheBumped = false;

/**
 * 키 순서가 달라도 같은 문자열이 나오도록 직렬화한다.
 *
 * `JSON.stringify`를 그대로 쓰지 않는 이유: `{month, groupKey}`와 `{groupKey, month}`가
 * **다른 키**가 된다. 같은 조회인데 캐시가 두 벌 생기고 적중률이 반으로 떨어진다.
 * @param {*} value 직렬화할 값
 * @returns {string} 키 순서에 의존하지 않는 문자열
 */
function cache_stableJson_(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);

  if (Object.prototype.toString.call(value) === '[object Array]') {
    var items = [];
    for (var i = 0; i < value.length; i++) items.push(cache_stableJson_(value[i]));
    return '[' + items.join(',') + ']';
  }

  var keys = Object.keys(value).sort();
  var parts = [];
  for (var k = 0; k < keys.length; k++) {
    parts.push(JSON.stringify(keys[k]) + ':' + cache_stableJson_(value[keys[k]]));
  }
  return '{' + parts.join(',') + '}';
}

/**
 * 현재 캐시 세대를 읽는다.
 * @returns {string} 세대 문자열. 없으면 `'0'`
 */
function cache_generation_() {
  var stored = PropertiesService.getScriptProperties().getProperty(PROP_QUERY_CACHE_GENERATION);
  return stored === null || stored === '' ? '0' : stored;
}

/**
 * 담아 둔 조회 응답을 전부 못 쓰게 만든다. **시트에 쓴 뒤에 부른다.**
 *
 * 키를 지우지 않고 세대를 올리는 이유: `CacheService`는 담긴 키 목록을 알려주지
 * 않는다. 무엇이 들었는지 모르면 지울 수도 없다. 세대를 올리면 **한 번에** 전부
 * 못 쓰게 되고, 남은 칸은 수명이 다하면 알아서 사라진다.
 * @returns {void}
 */
function cache_invalidateQueries() {
  // 한 실행에서 여러 번 써도 올리는 것은 한 번이면 된다. 속성 쓰기도 서비스 호출이다.
  if (_queryCacheBumped) return;

  try {
    var props = PropertiesService.getScriptProperties();
    var current = parseInt(props.getProperty(PROP_QUERY_CACHE_GENERATION), 10);
    props.setProperty(PROP_QUERY_CACHE_GENERATION, String((isNaN(current) ? 0 : current) + 1));
    _queryCacheBumped = true;
  } catch (error) {
    /*
      세대를 못 올려도 **쓰기를 실패시키지는 않는다.** 캐시 장부가 어긋난 것이지
      시트에 쓴 값이 틀린 것은 아니다. 대신 조용히 넘기지 않고 남긴다 — 이걸 놓치면
      최대 `QUERY_CACHE_TTL_SECONDS`만큼 옛 숫자가 보인다 (§9.8).
    */
    Logger.log('조회 캐시 세대를 올리지 못했습니다: ' + error.message);
  }
}

/**
 * 조회 응답을 캐시에서 꺼내거나, 실행한 뒤 담는다.
 *
 * 라우트에 `cacheable: true`가 없으면 **그냥 실행한다.** 기본이 '안 담음'이라
 * 새 action을 추가하면서 깜빡해도 틀린 값이 돌아가지 않는다 (`access`와 같은 취지).
 * @param {string} action action 이름
 * @param {Object} route 라우트 정의
 * @param {Object} payload 요청 본문
 * @param {Function} run 실제 핸들러를 부르는 함수
 * @returns {*} 응답 데이터
 */
function cache_aroundQuery_(action, route, payload, run) {
  if (!route || route.cacheable !== true) return run();

  var key =
    'q' +
    '\u0001' +
    cache_generation_() +
    '\u0001' +
    action +
    '\u0001' +
    cache_stableJson_(payload);
  // 키가 상한을 넘으면 **담지 않는다.** 잘라 쓰면 다른 조회가 같은 키를 갖게 돼
  // 11월 숫자가 12월 자리에 뜬다 — 느린 것보다 나쁘다.
  if (key.length > QUERY_CACHE_MAX_KEY) return run();

  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  if (hit !== null) {
    try {
      return JSON.parse(hit);
    } catch (error) {
      // 담긴 값이 깨졌으면 없는 셈 치고 다시 만든다.
      Logger.log('조회 캐시를 읽지 못했습니다: ' + error.message);
    }
  }

  var data = run();
  var text = JSON.stringify(data);
  if (text !== undefined && text.length <= QUERY_CACHE_MAX_CHARS) {
    try {
      cache.put(key, text, QUERY_CACHE_TTL_SECONDS);
    } catch (error) {
      Logger.log('조회 캐시에 담지 못했습니다: ' + error.message);
    }
  }
  return data;
}
