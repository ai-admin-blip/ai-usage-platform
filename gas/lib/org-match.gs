/**
 * ===================================================================
 * 본부 자동 매칭 (Q-5)
 * ===================================================================
 * ⚠️ 이 파일은 `src/lib/org-match.ts`의 **포팅본**이다.
 *    규칙의 기준과 단위 테스트는 TS 쪽에 있다. 한쪽만 고치면 결과가 달라진다.
 *    설계 근거: `docs/05-org-mapping.md`
 */

/** 조직명 끝에 붙는 조직 단위 접미사. 어간 비교에서 제거한다. */
var ORG_SUFFIXES = ['본부', '부문', '사업부', '그룹', '팀', '파트', '실', 'office'];

/** 자동 확정으로 볼 최소 점수. 이 아래는 사람이 확인한다. */
var AUTO_THRESHOLD = 85;
/** 사용은 하되 확인을 권하는 최소 점수. 이 아래는 미매칭. */
var REVIEW_THRESHOLD = 60;

/**
 * 조직명을 비교 가능한 형태로 정규화한다.
 *
 * 괄호·공백을 제거하는 이유: 같은 본부가 시트마다 `광고사업 1본부` / `광고사업1본부` /
 * `광고사업 1본부(신설)`처럼 다르게 적혀 있어 원문 비교로는 매칭되지 않는다.
 * @param {*} value 원본 조직명
 * @returns {{normalized: (string|null), stem: (string|null)}} 정규화 값과 접미사 제거 어간
 */
function lib_normalizeOrgName(value) {
  var cleaned = lib_cleanText(value);
  if (cleaned === '') return { normalized: null, stem: null };

  var normalized = cleaned
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  if (normalized === '') return { normalized: null, stem: null };

  var stem = normalized;
  for (var i = 0; i < ORG_SUFFIXES.length; i++) {
    var suffix = ORG_SUFFIXES[i];
    if (stem.length > suffix.length && stem.lastIndexOf(suffix) === stem.length - suffix.length) {
      stem = stem.slice(0, stem.length - suffix.length);
      break;
    }
  }

  return { normalized: normalized, stem: stem === '' ? null : stem };
}

/**
 * 명부 값 하나와 공식 본부명 하나의 점수를 계산한다.
 * @param {*} source 명부 쪽 값 (본부 또는 사업부)
 * @param {string} official `시트_내보내기`의 공식 본부명
 * @param {boolean} isDivisionField source가 `본부` 열에서 온 값이면 true
 * @returns {number} 0~100 점수
 */
function lib_scoreOrgPair(source, official, isDivisionField) {
  var a = lib_normalizeOrgName(source);
  var b = lib_normalizeOrgName(official);
  if (!a.normalized || !b.normalized) return 0;

  if (lib_cleanText(source) === official) return 100;
  if (a.normalized === b.normalized) return isDivisionField ? 95 : 90;
  if (a.normalized.indexOf(b.normalized) > -1 || b.normalized.indexOf(a.normalized) > -1) return 85;

  if (a.stem && b.stem) {
    if (a.stem === b.stem) return 80;
    if (a.stem.indexOf(b.stem) === 0 || b.stem.indexOf(a.stem) === 0) {
      // 어간이 한쪽의 앞부분인 경우(경영관리 ↔ 경영). 두 글자 미만은 우연의 일치가 많아 제외.
      var shorter = Math.min(a.stem.length, b.stem.length);
      return shorter >= 2 ? 75 : 0;
    }
  }

  return 0;
}

/**
 * 조직 조합 하나를 공식 본부 목록과 매칭한다.
 *
 * 동점 후보가 둘 이상이면 자동 확정하지 않는 이유:
 * 임의로 하나를 고르면 **조용히 틀린 집계**가 나오고 그 사실조차 드러나지 않는다.
 * 애매할 때는 사람에게 넘긴다.
 * @param {{company: string, businessUnit: string, division: string, department: string}} org 조직 조합
 * @param {string[]} officialDivisions 공식 본부 목록
 * @returns {{division: (string|null), score: number, status: string, candidates: string[]}} 매칭 결과
 */
function lib_matchDivision(org, officialDivisions) {
  var empty = { division: null, score: 0, status: 'unmatched', candidates: [] };
  if (!officialDivisions || officialDivisions.length === 0) return empty;

  var bestScore = 0;
  var bestCandidates = [];

  for (var i = 0; i < officialDivisions.length; i++) {
    var official = officialDivisions[i];
    var score = Math.max(
      lib_scoreOrgPair(org.division, official, true),
      lib_scoreOrgPair(org.businessUnit, official, false),
      // 부서명으로만 추정되는 경우는 신뢰도가 낮아 상한을 둔다.
      Math.min(lib_scoreOrgPair(org.department, official, false), 50),
    );

    if (score === 0) continue;
    if (score > bestScore) {
      bestScore = score;
      bestCandidates = [official];
    } else if (score === bestScore) {
      bestCandidates.push(official);
    }
  }

  if (bestScore < REVIEW_THRESHOLD) return empty;

  var isTie = bestCandidates.length > 1;
  var status = isTie || bestScore < AUTO_THRESHOLD ? 'review' : 'auto';

  return {
    division: bestCandidates.length > 0 ? bestCandidates[0] : null,
    score: bestScore,
    status: status,
    candidates: bestCandidates,
  };
}

/**
 * 집계·내보내기에서 사용할 최종 본부를 결정한다.
 * 관리자가 입력한 확정값이 자동 추정보다 **항상** 우선한다.
 * @param {*} confirmedDivision `_조직_본부매핑`의 `확정본부` 열 값
 * @param {{division: (string|null)}} match 자동 매칭 결과
 * @returns {string} 본부명. 둘 다 없으면 `미지정`
 */
function lib_resolveDivision(confirmedDivision, match) {
  var confirmed = lib_cleanText(confirmedDivision);
  if (confirmed !== '') return confirmed;
  return match && match.division ? match.division : '미지정';
}

/**
 * 조직 조합을 매핑 탭의 키 문자열로 만든다.
 *
 * 법인을 키에 포함하는 이유: 법인 간 본부명이 중복될 수 있어 조직축만으로는 식별되지 않는다 (D-2).
 * @param {{company: string, businessUnit: string, department: string}} org 조직 조합
 * @returns {string} `법인|사업부|부서` 형태의 키
 */
function lib_buildOrgKey(org) {
  return [
    lib_cleanText(org.company, '-'),
    lib_cleanText(org.businessUnit, '-'),
    lib_cleanText(org.department, '-'),
  ].join('|');
}
