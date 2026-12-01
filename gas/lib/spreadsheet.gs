/**
 * ===================================================================
 * 대상 스프레드시트 접근
 * ===================================================================
 * 모든 시트 접근은 이 파일의 `ss_get()`을 거친다.
 *
 * 왜 `SpreadsheetApp.getActiveSpreadsheet()`를 직접 쓰지 않는가:
 *  - 그 함수는 **스프레드시트에 종속된(container-bound) 스크립트에서만** 동작한다.
 *    독립형(standalone) Apps Script 프로젝트에서는 `null`을 반환하고,
 *    이어지는 `.getSheetByName()`에서 조용히 TypeError가 난다.
 *  - 실제로 첫 배포에서 독립형 프로젝트로 만들어져 모든 점검이 실패했는데도
 *    "실행 완료"로 끝나는 일이 있었다.
 *  - 시트 ID를 스크립트 속성에 두면 저장소(public 가능)에 ID를 남기지 않아도 된다 (Q-14).
 */

/** 시트 ID를 담는 스크립트 속성 키. */
var PROP_SPREADSHEET_ID = 'SPREADSHEET_ID';

/** 열어둔 스프레드시트를 재사용하기 위한 캐시. 실행 1회 안에서만 유효하다. */
var _cachedSpreadsheet = null;

/**
 * 대상 스프레드시트를 돌려준다.
 *
 * 종속형이면 활성 스프레드시트를, 독립형이면 스크립트 속성의 ID로 연다.
 * 둘 다 안 되면 **무엇을 해야 하는지 알려주는 오류**를 던진다.
 * (조용히 null을 흘려보내면 원인을 찾는 데 시간이 걸린다)
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet} 대상 스프레드시트
 * @throws {Error} 종속형도 아니고 `SPREADSHEET_ID` 속성도 없는 경우
 */
function ss_get() {
  if (_cachedSpreadsheet) return _cachedSpreadsheet;

  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    _cachedSpreadsheet = active;
    return active;
  }

  var id = PropertiesService.getScriptProperties().getProperty(PROP_SPREADSHEET_ID);
  if (!id) {
    throw new Error(
      '대상 스프레드시트를 찾을 수 없습니다.\n' +
        '독립형 Apps Script 프로젝트라면 스크립트 속성에 시트 ID를 등록해주세요.\n' +
        '  프로젝트 설정 → 스크립트 속성 → 속성 추가\n' +
        '  속성: ' +
        PROP_SPREADSHEET_ID +
        '   값: (스프레드시트 URL의 /d/ 와 /edit 사이 문자열)',
    );
  }

  _cachedSpreadsheet = SpreadsheetApp.openById(id);
  return _cachedSpreadsheet;
}

/**
 * 이름으로 탭을 가져온다.
 * @param {string} sheetName 탭 이름
 * @returns {GoogleAppsScript.Spreadsheet.Sheet} 탭
 * @throws {Error} 탭이 없는 경우
 */
function ss_getSheet(sheetName) {
  var sheet = ss_get().getSheetByName(sheetName);
  if (!sheet) throw new Error('시트를 찾을 수 없습니다: ' + sheetName);
  return sheet;
}

/**
 * 스크립트가 시트에 접근할 수 있는지 진단한다.
 *
 * 설정이 틀렸을 때 **어디가 틀렸는지** 바로 알 수 있도록, 연결 상태를 먼저 확인하는 용도.
 * @returns {{ok: boolean, mode: string, name: string, tabs: string[], message: string}} 진단 결과
 */
function ss_diagnose() {
  var isBound = SpreadsheetApp.getActiveSpreadsheet() !== null;
  var mode = isBound ? '종속형(container-bound)' : '독립형(standalone)';

  try {
    var spreadsheet = ss_get();
    var sheets = spreadsheet.getSheets();
    var names = [];
    for (var i = 0; i < sheets.length; i++) names.push(sheets[i].getName());

    return {
      ok: true,
      mode: mode,
      name: spreadsheet.getName(),
      tabs: names,
      message: '연결 성공 · 탭 ' + names.length + '개',
    };
  } catch (error) {
    return { ok: false, mode: mode, name: '', tabs: [], message: error.message };
  }
}
