/**
 * ===================================================================
 * 본부 사전 서비스 (Q-5)
 * ===================================================================
 * 설계: `docs/05-org-mapping.md`
 *
 * `_조직_본부매핑` 탭은 **사람이 관리하는 사전**이다. 코드가 전체를 덮어쓰지 않는다.
 * 여기서는 ① 사전을 읽어 본부를 결정하고 ② 사전에 없는 값을 보고하며
 * ③ 관리자 액션으로 항목을 **한 건씩** 추가·삭제한다.
 */

/**
 * 사전이 명부를 얼마나 덮고 있는지 점검한다.
 *
 * 신규 부서가 생기면 사전에 없어 `미지정`으로 떨어지는데, 숫자만 보고는 알아채기 어렵다.
 * 그래서 **미매핑 값과 인원수를** 함께 보고해 사전에 추가하도록 한다.
 * @returns {{total: number, resolved: number, unassigned: number, noOrgInfo: number, byDivision: Object, unmapped: Object[], conflicts: Object[], missingInExportMap: string[]}} 점검 결과
 */
function svc_checkOrgMappingCoverage() {
  var dictionary = repo_readDivisionDictionary();
  var employees = repo_listActiveEmployees();

  var byDivision = {};
  var unmappedCounters = {};
  var resolved = 0;
  var noOrgInfo = 0;

  for (var i = 0; i < employees.length; i++) {
    var org = employees[i].org;
    var result = repo_resolveDivision(org, dictionary);

    byDivision[result.division] = (byDivision[result.division] || 0) + 1;

    if (result.source !== 'none') {
      resolved++;
      continue;
    }

    /*
      적힌 것 중 **가장 좁은 축**을 보고 대상으로 삼는다 — 본부 → 부서 → 직무.
      직무까지 보는 이유: 명부의 본부·부서가 둘 다 `-`인 사람은 전에는
      `사전에 추가할 값이 없음`으로 센 뒤 **그대로 묻혔다.** 그들에게 남은
      조직 정보는 직무뿐이라, 그걸 보고해야 사전에 넣어 배정할 수 있다.
    */
    var hasDivision = repo_orgKey(org.division) !== null;
    var hasDepartment = repo_orgKey(org.department) !== null;
    var value = hasDivision ? org.division : hasDepartment ? org.department : org.jobRole;
    if (repo_orgKey(value) === null) {
      // 셋 다 비어 있는 사람. 사전에 추가할 값이 없으므로 따로 센다.
      // 이걸 빼먹으면 "미매핑 값 합계"와 "미지정 인원"이 맞지 않아 혼란을 준다.
      noOrgInfo++;
      continue;
    }

    var kind = hasDivision ? 'division' : hasDepartment ? 'department' : 'jobRole';
    var counterKey = kind + ':' + repo_orgKey(value);
    if (unmappedCounters[counterKey]) {
      unmappedCounters[counterKey].headcount++;
    } else {
      unmappedCounters[counterKey] = {
        value: value,
        kind: kind,
        headcount: 1,
      };
    }
  }

  var unmapped = Object.keys(unmappedCounters)
    .map(function (key) {
      return unmappedCounters[key];
    })
    .sort(function (a, b) {
      return b.headcount - a.headcount;
    });

  return {
    total: employees.length,
    resolved: resolved,
    unassigned: employees.length - resolved,
    noOrgInfo: noOrgInfo,
    byDivision: byDivision,
    unmapped: unmapped,
    conflicts: dictionary.conflicts,
    missingInExportMap: svc_findDivisionsMissingInExportMap_(dictionary.divisions),
  };
}

/**
 * 사전에 등록된 공식 본부 목록을 돌려준다. 관리자 설정 화면의 목록 표시용.
 * @returns {Object[]} `{division, aliases, departments}` 배열
 */
function svc_listDivisionDictionary() {
  var values = io_readAll(SHEET_NAMES.ORG_MAPPING);
  if (values.length < 2) return [];

  var ranges = repo_findOrgMapRanges_(values[0]);
  var rows = [];

  for (var row = 1; row < values.length; row++) {
    var division = lib_cleanText(io_cell(values[row], 0));
    if (division === '') continue;

    rows.push({
      rowIndex: row + 1, // 시트 기준 1-based 행 번호
      division: division,
      aliases: svc_collectRangeValues_(values[row], ranges.divisionStart, ranges.divisionEnd),
      departments: svc_collectRangeValues_(
        values[row],
        ranges.departmentStart,
        ranges.departmentEnd,
      ),
    });
  }
  return rows;
}

/**
 * 행에서 지정한 열 구간의 비어 있지 않은 값을 모은다.
 * @param {Array<*>} row 행 값 배열
 * @param {number} start 시작 열 인덱스(0-based)
 * @param {number} end 끝 열 인덱스(0-based, 포함)
 * @returns {string[]} 값 배열
 */
function svc_collectRangeValues_(row, start, end) {
  var collected = [];
  for (var col = start; col <= end; col++) {
    var value = lib_cleanText(io_cell(row, col));
    if (value !== '') collected.push(value);
  }
  return collected;
}

/**
 * 공식 본부를 새로 추가한다. 사전 맨 아래에 행을 하나 덧붙인다.
 * @param {string} division 추가할 본부명
 * @returns {{added: boolean, rowIndex: number}} 추가 여부와 행 번호
 * @throws {Error} 이름이 비었거나 이미 있는 경우
 */
function svc_addDivision(division) {
  var name = lib_cleanText(division);
  if (name === '') throw new Error('본부명을 입력해주세요.');

  var existing = svc_listDivisionDictionary();
  for (var i = 0; i < existing.length; i++) {
    if (repo_orgKey(existing[i].division) === repo_orgKey(name)) {
      throw new Error('이미 등록된 본부입니다: ' + existing[i].division);
    }
  }

  var sheet = ss_getSheet(SHEET_NAMES.ORG_MAPPING);
  var rowIndex = sheet.getLastRow() + 1;
  sheet.getRange(rowIndex, 1).setValue(name);
  io_forgetCache();
  return { added: true, rowIndex: rowIndex };
}

/**
 * 공식 본부를 삭제한다. 해당 행을 통째로 지운다.
 *
 * ⚠️ 별칭·부서 매핑도 함께 사라지므로 **되돌릴 수 없다.** 호출 전에 확인 단계를 둔다.
 * @param {string} division 삭제할 본부명
 * @returns {{removed: boolean, departmentCount: number}} 삭제 여부와 함께 사라진 부서 수
 * @throws {Error} 해당 본부가 없는 경우
 */
function svc_removeDivision(division) {
  var target = svc_findDictionaryRow_(division);
  var sheet = ss_getSheet(SHEET_NAMES.ORG_MAPPING);
  sheet.deleteRow(target.rowIndex);
  return { removed: true, departmentCount: target.departments.length };
}

/**
 * 본부에 `본부 별칭` 또는 `부서`를 추가한다.
 *
 * 빈 칸이 없으면 **그룹 안쪽에 열을 하나 끼워 넣는다.** 그룹 경계 바깥이 아니라 안쪽에
 * 넣어야 병합된 그룹 헤더가 자동으로 함께 늘어난다.
 * @param {string} division 대상 본부명
 * @param {string} value 추가할 값
 * @param {string} kind `alias` 또는 `department`
 * @returns {{added: boolean, column: number}} 추가 여부와 기록된 열 번호(1-based)
 * @throws {Error} 본부가 없거나 값이 비었거나 이미 등록된 경우
 */
function svc_addOrgMapping(division, value, kind) {
  var name = lib_cleanText(value);
  if (name === '') throw new Error('추가할 값을 입력해주세요.');

  var target = svc_findDictionaryRow_(division);
  var dictionary = repo_readDivisionDictionary();
  var existingDivision = svc_lookupMapping_(dictionary, kind, repo_orgKey(name));

  if (existingDivision !== undefined) {
    throw new Error('이미 `' + existingDivision + '`에 등록된 값입니다: ' + name);
  }

  var sheet = ss_getSheet(SHEET_NAMES.ORG_MAPPING);
  var values = io_readAll(SHEET_NAMES.ORG_MAPPING);
  var ranges = repo_findOrgMapRanges_(values[0]);
  var span = svc_mappingRange_(ranges, kind);
  var start = span.start;
  var end = span.end;

  for (var col = start; col <= end; col++) {
    if (lib_cleanText(io_cell(values[target.rowIndex - 1], col)) === '') {
      sheet.getRange(target.rowIndex, col + 1).setValue(name);
      io_forgetCache();
      return { added: true, column: col + 1 };
    }
  }

  // 빈 칸이 없다 → 그룹 안쪽(마지막 열 앞)에 열을 끼워 넣어 병합 헤더가 함께 늘어나게 한다.
  sheet.insertColumnBefore(end + 1);
  io_forgetCache();
  sheet.getRange(target.rowIndex, end + 1).setValue(name);
  io_forgetCache();
  return { added: true, column: end + 1 };
}

/**
 * 본부에서 `본부 별칭` 또는 `부서`를 제거한다. 해당 셀만 비운다.
 * @param {string} division 대상 본부명
 * @param {string} value 제거할 값
 * @param {string} kind `alias` 또는 `department`
 * @returns {{removed: boolean, column: number}} 제거 여부와 비운 열 번호(1-based)
 * @throws {Error} 본부나 값을 찾지 못한 경우
 */
function svc_removeOrgMapping(division, value, kind) {
  var target = svc_findDictionaryRow_(division);
  var sheet = ss_getSheet(SHEET_NAMES.ORG_MAPPING);
  var values = io_readAll(SHEET_NAMES.ORG_MAPPING);
  var ranges = repo_findOrgMapRanges_(values[0]);
  var span = svc_mappingRange_(ranges, kind);
  var start = span.start;
  var end = span.end;
  var wanted = repo_orgKey(value);

  for (var col = start; col <= end; col++) {
    if (repo_orgKey(io_cell(values[target.rowIndex - 1], col)) === wanted) {
      sheet.getRange(target.rowIndex, col + 1).clearContent();
      io_forgetCache();
      return { removed: true, column: col + 1 };
    }
  }

  throw new Error('`' + division + '`에서 값을 찾지 못했습니다: ' + value);
}

/**
 * 사전에서 본부 행을 찾는다.
 * @param {string} division 본부명
 * @returns {Object} 사전 행 정보
 * @throws {Error} 해당 본부가 없는 경우
 */
function svc_findDictionaryRow_(division) {
  var wanted = repo_orgKey(division);
  var rows = svc_listDivisionDictionary();

  for (var i = 0; i < rows.length; i++) {
    if (repo_orgKey(rows[i].division) === wanted) return rows[i];
  }
  throw new Error('등록되지 않은 본부입니다: ' + division);
}

/**
 * 사전에는 있으나 `시트_내보내기`에 없는 본부를 찾는다.
 *
 * 왜 필요한가: 내보내기는 `시트_내보내기`의 본부명으로 대상 시트를 찾는다.
 * 사전에만 본부를 추가하면 **그 본부 인원은 어디에도 내보내지지 않는데**,
 * 오류가 아니라 "그냥 없는 것"처럼 보여서 알아채기 어렵다.
 * @param {string[]} divisions 사전의 공식 본부 목록
 * @returns {string[]} 내보내기 탭에 없는 본부명
 */
function svc_findDivisionsMissingInExportMap_(divisions) {
  var exportDivisions = repo_listOfficialDivisions();
  var exportKeys = {};
  for (var i = 0; i < exportDivisions.length; i++) {
    var key = repo_orgKey(exportDivisions[i]);
    if (key !== null) exportKeys[key] = true;
  }

  var missing = [];
  for (var j = 0; j < divisions.length; j++) {
    var divisionKey = repo_orgKey(divisions[j]);
    if (divisionKey !== null && !exportKeys[divisionKey]) missing.push(divisions[j]);
  }
  return missing;
}

/**
 * ===================================================================
 * 관리자 액션 래퍼 — 감사 로그를 남긴다 (Q-47)
 * ===================================================================
 *
 * 왜 래퍼를 따로 두는가: 위의 `svc_addDivision` 같은 함수들은 편집기에서도 부르고
 * 화면에서도 부른다. 로그를 그 안에 넣으면 편집기 호출이 매번 `_감사로그`를 요구하게
 * 되는데, 사전은 집계 전에 손으로 고쳐 보는 일이 잦다.
 *
 * 사전을 고치면 **본부별 금액이 바뀐다.** 누가 어떤 값을 어느 본부로 옮겼는지가
 * 남아야 나중에 "이 본부 금액이 왜 늘었나"를 되짚을 수 있다.
 */

/** 감사 로그 액션 이름. */
var ORG_MAPPING_ACTIONS = {
  ADD_DIVISION: '본부추가',
  REMOVE_DIVISION: '본부삭제',
  ADD_MAPPING: '매핑추가',
  REMOVE_MAPPING: '매핑삭제',
};

/**
 * 사전 변경을 수행하고 감사 로그를 남긴다.
 *
 * 로그를 **먼저** 남기지 않고 나중에 남기는 이유: 라이선스 해제와 달리 이 작업은
 * 되돌릴 수 있고(다시 추가하면 된다), 실패했는데 "했다"고 기록하는 편이 더 나쁘다.
 * @param {Object} payload 요청 본문
 * @param {Object} session 관리자 세션
 * @param {string} requestId 요청 ID
 * @returns {Object} 처리 결과
 * @throws {Error} 하위 함수가 던지는 모든 오류
 */
function svc_applyOrgMappingChange(payload, session, requestId) {
  var kind = lib_cleanText(payload && payload.action);
  var division = lib_cleanText(payload && payload.division);
  var value = lib_cleanText(payload && payload.value);
  var mappingKind = lib_cleanText(payload && payload.kind) || 'department';

  repo_assertAuditReady();

  var result;
  var action;
  var before = '';
  var after = '';

  if (kind === 'addDivision') {
    result = svc_addDivision(division);
    action = ORG_MAPPING_ACTIONS.ADD_DIVISION;
    after = division;
  } else if (kind === 'removeDivision') {
    // 삭제는 **되돌릴 수 없다** — 별칭·부서가 함께 사라진다. 몇 개가 사라졌는지 남긴다.
    result = svc_removeDivision(division);
    action = ORG_MAPPING_ACTIONS.REMOVE_DIVISION;
    before = division + ' (부서 ' + result.departmentCount + '개 포함)';
  } else if (kind === 'addMapping') {
    result = svc_addOrgMapping(division, value, mappingKind);
    action = ORG_MAPPING_ACTIONS.ADD_MAPPING;
    after = division + ' ← ' + value + ' (' + mappingKind + ')';
  } else if (kind === 'removeMapping') {
    result = svc_removeOrgMapping(division, value, mappingKind);
    action = ORG_MAPPING_ACTIONS.REMOVE_MAPPING;
    before = division + ' ← ' + value + ' (' + mappingKind + ')';
  } else {
    throw new Error('알 수 없는 action입니다: ' + kind);
  }

  repo_appendAudit(
    {
      actor: (session && session.email) || '(편집기)',
      action: action,
      before: before,
      after: after,
      result: AUDIT_RESULT.SUCCESS,
      // 사전을 고치면 과거 달 본부 배분이 달라진다. 재집계가 필요하다는 것을 남긴다.
      errorMessage: '재집계 필요',
    },
    requestId || 'org-mapping',
  );

  return result;
}

/**
 * 매핑 종류에 해당하는 사전 색인을 본다.
 * @param {Object} dictionary 본부 사전
 * @param {string} kind `alias` · `department` · `jobRole`
 * @param {string|null} key 정규화된 조회 키
 * @returns {string|undefined} 이미 등록된 본부명
 */
function svc_lookupMapping_(dictionary, kind, key) {
  if (key === null) return undefined;
  if (kind === 'alias') return dictionary.byDivisionAlias[key];
  if (kind === 'jobRole') return (dictionary.byJobRole || {})[key];
  return dictionary.byDepartment[key];
}

/**
 * 매핑 종류에 해당하는 시트 열 구간을 돌려준다.
 *
 * 그룹이 시트에 없으면 **그렇다고 말한다.** 조용히 다른 그룹에 쓰면 직무를 부서 칸에
 * 적어 놓고 "왜 안 잡히지"를 한참 찾게 된다 — 값은 들어갔는데 뜻이 달라진다.
 * @param {Object} ranges `repo_findOrgMapRanges_()` 결과
 * @param {string} kind `alias` · `department` · `jobRole`
 * @returns {{start: number, end: number}} 열 구간 (0-based, end 포함)
 * @throws {Error} 그 그룹 헤더가 시트에 없는 경우
 */
function svc_mappingRange_(ranges, kind) {
  if (kind === 'alias') return { start: ranges.divisionStart, end: ranges.divisionEnd };

  if (kind === 'jobRole') {
    if (ranges.jobRoleEnd < ranges.jobRoleStart) {
      throw new Error(
        SHEET_NAMES.ORG_MAPPING +
          ' 1행에 `' +
          ORG_MAP_GROUPS.JOB_ROLE +
          '` 그룹이 없습니다. 열을 먼저 만들어주세요.',
      );
    }
    return { start: ranges.jobRoleStart, end: ranges.jobRoleEnd };
  }

  return { start: ranges.departmentStart, end: ranges.departmentEnd };
}
