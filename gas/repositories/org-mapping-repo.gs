/**
 * ===================================================================
 * 본부 사전 저장소 — `_조직_본부매핑`
 * ===================================================================
 * ⚠️ 이 파일은 `src/lib/division-dictionary.ts`의 **포팅본**이다.
 *    규칙의 기준과 단위 테스트는 TS 쪽에 있다. 한쪽만 고치면 집계 결과가 갈린다.
 *
 * 탭 구조 (사람이 직접 관리하는 사전)
 *   1행: A=`본부` / B~E=`본부(매칭)` 병합 / F~V=`부서(매칭)` 병합
 *   2행~: A열 = 공식 본부명, B~E = 명부 `본부` 값 별칭, F~V = 명부 `부서`명
 *
 * 추론이 아니라 **사람이 확정한 매핑**이므로, 코드는 이 탭을 읽기만 하고
 * 내용을 임의로 덮어쓰지 않는다. 추가·삭제는 관리자 액션으로만 수행한다.
 */

/** 1행의 그룹 헤더 이름. */
var ORG_MAP_GROUPS = {
  DIVISION: '본부(매칭)',
  DEPARTMENT: '부서(매칭)',
  // 세 번째 축. 명부의 `본부`·`부서`가 둘 다 `-`인 사람에게 남은 단서다.
  JOB_ROLE: '직무(매칭)',
};

/** 사전 조회에 실패했을 때 쓰는 분류명. */
var UNASSIGNED_DIVISION = '미지정';

/**
 * 조회 키를 만든다. 표기 차이를 흡수하기 위해 정규화한 값을 쓴다.
 * @param {*} value 원본 조직명
 * @returns {string|null} 정규화된 키. 값이 비어 있으면 null
 */
function repo_orgKey(value) {
  return lib_normalizeOrgName(value);
}

/**
 * `_조직_본부매핑` 탭을 읽어 조회용 사전으로 만든다.
 *
 * 병합 셀을 왼쪽에서 채우지 **않는** 이유:
 * 한 행 안에서 `본부(매칭)` 그룹과 `부서(매칭)` 그룹의 빈 칸 개수가 서로 다르다.
 * 행 전체를 왼쪽 값으로 채우면 마지막 부서명이 빈 칸으로 번져 **없는 부서가 생긴다.**
 * 병합된 셀은 첫 칸에만 값이 있으므로, **비어 있지 않은 칸만 모으면** 그대로 정확하다.
 * @returns {{divisions: string[], byDivisionAlias: Object, byDepartment: Object, conflicts: Object[]}} 사전
 */
function repo_readDivisionDictionary() {
  var values = io_readAll(SHEET_NAMES.ORG_MAPPING);
  var empty = {
    divisions: [],
    byDivisionAlias: {},
    byDepartment: {},
    byJobRole: {},
    conflicts: [],
  };
  if (values.length < 2) return empty;

  var ranges = repo_findOrgMapRanges_(values[0]);

  var divisions = [];
  var byDivisionAlias = {};
  var byDepartment = {};
  var byJobRole = {};
  var conflicts = [];

  for (var row = 1; row < values.length; row++) {
    var current = values[row];
    var division = lib_cleanText(io_cell(current, 0));
    if (division === '') continue;
    divisions.push(division);

    // 공식 본부명 자체도 별칭으로 등록한다. 명부에 공식명이 그대로 적힌 행이 있기 때문이다.
    repo_putDictionaryEntry_(byDivisionAlias, division, division, 'divisionAlias', conflicts);

    for (var c = ranges.divisionStart; c <= ranges.divisionEnd; c++) {
      var alias = lib_cleanText(io_cell(current, c));
      if (alias !== '') {
        repo_putDictionaryEntry_(byDivisionAlias, alias, division, 'divisionAlias', conflicts);
      }
    }

    for (var d = ranges.departmentStart; d <= ranges.departmentEnd; d++) {
      var department = lib_cleanText(io_cell(current, d));
      if (department !== '') {
        repo_putDictionaryEntry_(byDepartment, department, division, 'department', conflicts);
      }
    }

    for (var j = ranges.jobRoleStart; j <= ranges.jobRoleEnd; j++) {
      var jobRole = lib_cleanText(io_cell(current, j));
      if (jobRole !== '') {
        repo_putDictionaryEntry_(byJobRole, jobRole, division, 'jobRole', conflicts);
      }
    }
  }

  // 그룹 헤더가 사라지면 사전이 조용히 비어버리므로, 구간을 못 찾으면 명시적으로 알린다.
  if (ranges.divisionEnd < ranges.divisionStart && ranges.departmentEnd < ranges.departmentStart) {
    throw new Error(
      SHEET_NAMES.ORG_MAPPING +
        ': 1행에서 `' +
        ORG_MAP_GROUPS.DIVISION +
        '` / `' +
        ORG_MAP_GROUPS.DEPARTMENT +
        '` 그룹 헤더를 찾지 못했습니다.',
    );
  }

  return {
    divisions: divisions,
    byDivisionAlias: byDivisionAlias,
    byDepartment: byDepartment,
    byJobRole: byJobRole,
    conflicts: conflicts,
  };
}

/**
 * 1행 그룹 헤더에서 `본부(매칭)`·`부서(매칭)` 구간의 열 범위를 찾는다.
 *
 * 열 위치를 코드에 박지 않는 이유: 부서 칸이 모자라면 열을 더 늘릴 수 있는데,
 * `F~V`로 고정해두면 늘린 열이 조용히 무시된다.
 * @param {Array<*>} groupRow 1행 값 배열
 * @returns {{divisionStart: number, divisionEnd: number, departmentStart: number, departmentEnd: number}} 열 범위
 */
function repo_findOrgMapRanges_(groupRow) {
  var ranges = {
    divisionStart: 1,
    divisionEnd: 0,
    departmentStart: 1,
    departmentEnd: 0,
    jobRoleStart: 1,
    jobRoleEnd: 0,
  };
  var currentGroup = '';

  for (var col = 1; col < groupRow.length; col++) {
    var label = lib_cleanText(groupRow[col]);
    if (label !== '') currentGroup = label;

    if (currentGroup === ORG_MAP_GROUPS.DIVISION) {
      if (ranges.divisionEnd < ranges.divisionStart) ranges.divisionStart = col;
      ranges.divisionEnd = col;
    } else if (currentGroup === ORG_MAP_GROUPS.DEPARTMENT) {
      if (ranges.departmentEnd < ranges.departmentStart) ranges.departmentStart = col;
      ranges.departmentEnd = col;
    } else if (currentGroup === ORG_MAP_GROUPS.JOB_ROLE) {
      // 열이 없으면 범위가 비어 **그냥 안 읽힌다.** 없는 것이 정상이다.
      if (ranges.jobRoleEnd < ranges.jobRoleStart) ranges.jobRoleStart = col;
      ranges.jobRoleEnd = col;
    }
  }
  return ranges;
}

/**
 * 사전에 항목 하나를 넣는다. 이미 다른 본부로 등록돼 있으면 **먼저 것을 채택**하고 충돌로 보고한다.
 *
 * 자동으로 덮어쓰지 않는 이유: 어느 본부로 집계됐는지 알 수 없게 되어
 * 숫자가 틀려도 원인을 찾지 못한다.
 * @param {Object} target 사전 객체
 * @param {string} value 원본 값
 * @param {string} division 공식 본부명
 * @param {string} kind `divisionAlias` 또는 `department`
 * @param {Object[]} conflicts 충돌을 쌓을 배열
 * @returns {void}
 */
function repo_putDictionaryEntry_(target, value, division, kind, conflicts) {
  var key = repo_orgKey(value);
  if (key === null) return;

  var existing = target[key];
  if (existing !== undefined && existing !== division) {
    conflicts.push({
      value: value,
      kind: kind,
      keptDivision: existing,
      ignoredDivision: division,
    });
    return;
  }
  target[key] = division;
}

/**
 * 조직 정보로 공식 본부를 찾는다.
 *
 * `본부` 열을 먼저 보고, 없거나 사전에 없으면 `부서`로 찾는다.
 * 명부에서 `본부`가 `-`인 행이 많아 부서 경로가 없으면 상당수가 분류되지 않는다.
 * @param {{division: string, department: string}} org 명부의 조직 정보
 * @param {Object} dictionary `repo_readDivisionDictionary()` 결과
 * @returns {{division: string, source: string}} 결정된 본부와 근거(`divisionAlias`/`department`/`none`)
 */
function repo_resolveDivision(org, dictionary) {
  var divisionKey = repo_orgKey(org.division);
  if (divisionKey !== null && dictionary.byDivisionAlias[divisionKey] !== undefined) {
    return { division: dictionary.byDivisionAlias[divisionKey], source: 'divisionAlias' };
  }

  var departmentKey = repo_orgKey(org.department);
  if (departmentKey !== null && dictionary.byDepartment[departmentKey] !== undefined) {
    return { division: dictionary.byDepartment[departmentKey], source: 'department' };
  }

  /*
    직무를 **마지막에** 본다. 직무는 가장 넓은 축이라(`PM`·`디자이너`) 본부를 가리키는
    힘이 약하다. 본부·부서가 적혀 있으면 그쪽이 더 정확하므로 먼저 쓰고,
    둘 다 `-`인 사람에게만 직무가 마지막 단서가 된다.
    `byJobRole`이 없을 수 있다 — 시트에 `직무(매칭)` 그룹을 아직 안 넣은 경우다.
  */
  var jobRoleKey = repo_orgKey(org.jobRole);
  var byJobRole = dictionary.byJobRole || {};
  if (jobRoleKey !== null && byJobRole[jobRoleKey] !== undefined) {
    return { division: byJobRole[jobRoleKey], source: 'jobRole' };
  }

  return { division: UNASSIGNED_DIVISION, source: 'none' };
}
