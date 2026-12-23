/**
 * ===================================================================
 * 값 정규화 유틸 (GAS)
 * ===================================================================
 * ⚠️ 이 파일은 `src/lib/normalize.ts`의 **포팅본**이다.
 *    GAS는 `src/`를 import할 수 없어 같은 규칙을 두 번 구현할 수밖에 없다
 *    (CLAUDE.md 3절 "GAS와 중복 구현이 필요하면 계산식 출처를 주석으로 상호 참조").
 *    **규칙의 기준은 TS 쪽이며, 단위 테스트도 거기에 있다.**
 *    한쪽만 고치면 화면과 집계 결과가 달라지므로 반드시 양쪽을 함께 수정한다.
 */

/**
 * 이메일을 비교 가능한 형태로 정규화한다.
 *
 * 제로폭 문자·줄바꿈 없는 공백을 제거하는 이유: 붙여넣기로 들어온 값에 눈에 안 보이는
 * 문자가 섞여 있어 원문 비교로는 같은 사람이 매칭되지 않는 사례가 실제로 있었다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {string} 소문자로 정규화된 이메일. 값이 없으면 빈 문자열
 */
function lib_normalizeEmail(raw) {
  return String(raw === null || raw === undefined ? '' : raw)
    .replace(/[​-‍﻿ ]/g, '')
    .trim()
    .replace(/^[,;"'\s]+|[,;"'\s]+$/g, '')
    .toLowerCase();
}

/**
 * 표시용 문자열을 정리한다. 시트의 `-`와 빈 값을 같게 취급한다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @param {string} [fallback] 값이 비어 있을 때 돌려줄 기본값
 * @returns {string} 정리된 문자열
 */
function lib_cleanText(raw, fallback) {
  var text = String(raw === null || raw === undefined ? '' : raw)
    .replace(/[​-‍﻿ ]/g, '')
    .trim();
  if (text === '' || text === '-') return fallback === undefined ? '' : fallback;
  return text;
}

/**
 * 시트 셀 값을 한도 객체로 해석한다 (Q-4 규칙).
 *
 * 공백과 `0`을 구분하는 이유: 둘을 합치면 "좌석이 없는 사람"과 "좌석은 있으나 한도 0인 사람"을
 * 가릴 수 없어, 초과 경고를 띄워야 할 대상을 놓친다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {{kind: string, limitUsd: (number|undefined)}} `unassigned`/`zero`/`unlimited`/`amount`
 */
function lib_parseSpendLimit(raw) {
  var text = String(raw === null || raw === undefined ? '' : raw).trim();

  if (text === '' || text === '-') return { kind: 'unassigned' };
  if (text === '무제한') return { kind: 'unlimited' };

  var parsed = Number(text.replace(/,/g, ''));
  if (isNaN(parsed)) return { kind: 'unassigned' };
  if (parsed === 0) return { kind: 'zero' };

  return { kind: 'amount', limitUsd: parsed };
}

/**
 * 라이선스 열 값을 정규화한다.
 *
 * 탭마다 헤더가 `라이센스부여`/`라이센스상태`로 다르고 값도 `TRUE`·`-`·`해지됨`이 섞여 있다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {string} `granted` / `revoked` / `none`
 */
function lib_parseLicenseState(raw) {
  if (raw === true) return 'granted';

  var text = String(raw === null || raw === undefined ? '' : raw)
    .trim()
    .toUpperCase();

  if (text === '해지됨' || text === '해지' || text === 'REVOKED') return 'revoked';
  if (['TRUE', 'Y', 'YES', 'O', '완료', '부여됨', '부여', 'GRANTED'].indexOf(text) > -1) {
    return 'granted';
  }
  return 'none';
}

/**
 * KST(UTC+9)의 오프셋(밀리초).
 *
 * 고정값을 쓸 수 있는 이유: 한국은 **서머타임을 쓰지 않는다**(1988년이 마지막).
 * 그래서 `Asia/Seoul`은 어느 날짜에서도 정확히 UTC+9이고, 오프셋을 더한 뒤
 * UTC 게터로 읽는 것이 시간대 변환과 **값이 같다.**
 */
var KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 월 표기를 `YYYY-MM`으로 정규화한다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {string|null} `YYYY-MM` 또는 null
 */
function lib_normalizeMonth(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    /*
      전에는 `Utilities.formatDate(raw, 'Asia/Seoul', 'yyyy-MM')`이었다. 값은 같지만
      그것은 **Apps Script 서비스 호출**이라 순수 JS보다 비교할 수 없이 비싸다.

      이 함수는 집계 탭을 읽는 **모든 행에서** 불린다. 조회 하나가 수천 행을 훑고
      대시보드 한 화면이 조회를 여섯 번 하므로, 호출이 수만 번이 된다 —
      2026-12-21 실측에서 대시보드 한 화면이 **34초**였고 그중 거의 전부가 여기였다.
      (`ping`은 1.8초였다. 시트를 읽지 않으면 그게 바닥이다.)

      ⚠️ 시간대를 손으로 다루는 자리다. Q-53에서 KST를 맞추려다 **하루를 잃은** 적이
      있으므로 등가를 분명히 해 둔다: KST는 서머타임이 없어 **항상 UTC+9**이고,
      `+9시간` 뒤 UTC 게터로 읽은 연·월은 `Asia/Seoul`로 포맷한 연·월과 같다.
    */
    var kst = new Date(raw.getTime() + KST_OFFSET_MS);
    return kst.getUTCFullYear() + '-' + lib_pad2(kst.getUTCMonth() + 1);
  }

  var matched = /(\d{4})\s*[.\-/]\s*(\d{1,2})/.exec(
    String(raw === null || raw === undefined ? '' : raw),
  );
  if (!matched) return null;

  return matched[1] + '-' + lib_pad2(matched[2]);
}

/**
 * 날짜 표기를 `YYYY-MM-DD`로 정규화한다.
 *
 * 시트의 날짜 칸은 **셀 서식에 따라 Date로도 문자열로도** 온다. 그대로 화면에
 * 보내면 Date가 `Thu Dec 31 2026 00:00:00 GMT+0900 (한국 표준시)`로 찍힌다 —
 * 사람이 읽을 수 있는 날짜가 아니고, 같은 열에서 사람마다 표기가 달라진다.
 *
 * `lib_normalizeMonth`와 같은 이유로 **`Utilities.formatDate`를 쓰지 않는다**:
 * 그것은 Apps Script 서비스 호출이라 순수 JS보다 비교할 수 없이 비싸다 (Q-92).
 * KST는 서머타임이 없어 **항상 UTC+9**이므로, `+9시간` 뒤 UTC 게터로 읽은
 * 연·월·일은 `Asia/Seoul`로 포맷한 값과 같다.
 * 날짜 **비교**에도 이 값을 쓴다. `YYYY-MM-DD`는 **사전순이 곧 날짜순**이라
 * 시각·시간대가 끼어들지 않는다 — `Date`로 바꿔 비교하면 자정 근처에서 하루가
 * 밀린다 (Q-53이 같은 종류의 사고였다. 시간대를 맞추려다 하루를 잃었다).
 * @param {*} raw 시트에서 읽은 원본 값 (Date 또는 `2025. 11. 11` 같은 문자열)
 * @returns {string|null} `YYYY-MM-DD` 또는 읽지 못하면 null
 */
function lib_normalizeDate(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    var kst = new Date(raw.getTime() + KST_OFFSET_MS);
    return (
      kst.getUTCFullYear() +
      '-' +
      lib_pad2(kst.getUTCMonth() + 1) +
      '-' +
      lib_pad2(kst.getUTCDate())
    );
  }

  var matched = /(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/.exec(
    String(raw === null || raw === undefined ? '' : raw),
  );
  if (!matched) return null;

  return matched[1] + '-' + lib_pad2(matched[2]) + '-' + lib_pad2(matched[3]);
}

/**
 * 날짜 칸을 **화면에 보여줄 글자**로 만든다.
 *
 * 읽지 못한 값을 `''`로 지우지 않는 이유: 명부에 `2026년 말`처럼 적힌 칸이 있으면
 * 화면에서 `—`가 되어 **"퇴사일이 적혀 있지 않다"와 구분되지 않는다.** 모르는 것과
 * 비어 있는 것은 다르다 (§9.8). 읽었으면 정규화한 값을, 못 읽었으면 적힌 그대로 준다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {string} `YYYY-MM-DD` · 원문 · 빈 문자열
 */
function lib_dateText(raw) {
  var normalized = lib_normalizeDate(raw);
  if (normalized !== null) return normalized;
  return lib_cleanText(raw, '');
}

/**
 * 한 자리 숫자를 두 자리 문자열로 맞춘다.
 * @param {string|number} value 숫자 또는 숫자 문자열
 * @returns {string} 두 자리로 맞춰진 문자열
 */
function lib_pad2(value) {
  var text = String(value);
  return text.length >= 2 ? text : '0' + text;
}

/**
 * 구글 시트 일련번호의 기준일(1899-12-30) UTC 밀리초.
 *
 * 숫자 칸에 날짜 서식이 걸렸을 때 원래 숫자로 되돌리는 데 쓴다 (`lib_parseNumber`).
 */
var SHEET_SERIAL_EPOCH_MS = Date.UTC(1899, 11, 30);

/**
 * 셀 값을 숫자로 읽는다. 비어 있거나 숫자가 아니면 0으로 처리한다.
 * @param {*} raw 시트에서 읽은 원본 값
 * @returns {number} 해석된 숫자
 */
function lib_parseNumber(raw) {
  if (raw === '' || raw === null || raw === undefined || raw === '-') return 0;

  /*
    **날짜 서식이 걸린 숫자 칸을 되살린다** (2026-12-04 사고).

    `_집계_개인월별`의 `요청수` 열에 날짜 서식이 걸려 있어 `getValues()`가 `Date`를
    돌려줬다. 요청수 1781이 `1904. 11. 14`로 보이던 것이 그것이다. 그대로 두면
    `Number("Sat Nov 14 1904 …")`가 NaN이 되어 **전원이 0**이 되고, "요청수 0이면
    비활성"(Q-31) 판정에 걸려 **활성 사용자가 0명**으로 찍혔다.

    숫자 칸에 들어온 `Date`는 언제나 서식 사고다 — 시트 일련번호(기준일 1899-12-30)로
    되돌린다. 0으로 접으면 틀린 값이 조용히 지나가지만, 되돌리면 원래 숫자가 나온다.
    날짜를 담을 칸은 `lib_normalizeMonth`·`repo_parseTimestamp_`가 따로 다룬다.
  */
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return 0;
    return Math.round((raw.getTime() - SHEET_SERIAL_EPOCH_MS) / 86400000);
  }

  var parsed = Number(String(raw).replace(/,/g, '').trim());
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * 조직명을 **조회 키**로 쓸 수 있게 정규화한다.
 *
 * ⚠️ `src/lib/normalize.ts`의 `normalizeOrgName()`과 같은 규칙이다. 기준은 TS 쪽이다.
 *
 * 괄호·공백을 제거하는 이유: 같은 본부가 시트마다 `광고사업 1본부` / `광고사업1본부` /
 * `광고사업 1본부(신설)`처럼 다르게 적혀 있어 원문 비교로는 사전에서 찾지 못한다.
 * @param {*} value 원본 조직명
 * @returns {string|null} 정규화된 조회 키. 값이 없으면 null
 */
function lib_normalizeOrgName(value) {
  var cleaned = lib_cleanText(value);
  if (cleaned === '') return null;

  var normalized = cleaned
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();

  return normalized === '' ? null : normalized;
}

/**
 * 이메일을 로그에 남겨도 되는 형태로 가린다.
 *
 * 왜 필요한가: 진단 로그는 사람이 읽으라고 만든 것이지만 **복사돼 어디로든 간다** —
 * 채팅·이슈·문서로. CLAUDE.md §5.7은 로그에 개인 이메일 목록을 남기지 않는다고 못박는다.
 *
 * 그렇다고 통째로 지우면 **누구인지 찾을 수가 없어** 진단이 쓸모를 잃는다.
 * 앞 두 글자와 도메인을 남기면 명부에서 그 사람을 찾기에 충분하면서,
 * 로그만 보고 메일을 보낼 수는 없다.
 * @param {string} email 정규화된 이메일
 * @returns {string} 가려진 이메일. 값이 없으면 `(없음)`
 */
function lib_maskEmail(email) {
  var text = lib_cleanText(email);
  if (text === '') return '(없음)';

  var at = text.indexOf('@');
  if (at <= 0) return text.substring(0, 2) + '***';

  var local = text.substring(0, at);
  var head = local.length <= 2 ? local : local.substring(0, 2);
  return head + '***' + text.substring(at);
}

/**
 * 집계 탭의 한도 칸이 **무제한**인지 본다.
 *
 * `lib_parseSpendLimit`과 나눠 둔 이유: 그쪽은 **명부**의 한도 칸을 네 가지로 가르고,
 * 이쪽은 **집계 탭**의 한 칸이 무제한인지만 묻는다. 집계 탭은 숫자 칸이라
 * `무제한`이 들어가는 것 자체가 예외적이고, 그 한 가지만 알면 된다.
 * @param {*} raw 집계 탭의 한도 칸 값
 * @returns {boolean} 무제한이면 true
 */
function lib_isUnlimitedLimit(raw) {
  return lib_cleanText(raw) === '무제한';
}
