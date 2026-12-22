/**
 * ===================================================================
 * 본부별 대상 시트 쓰기 — **다른 스프레드시트**를 연다
 * ===================================================================
 *
 * 이 저장소만 `SpreadsheetApp.openByUrl`을 쓴다. 다른 모든 접근은 `ss_get()`으로
 * 이 스프레드시트에 붙는다 (`gas/lib/spreadsheet.gs`).
 *
 * ⚠️ **웹앱 소유자 권한으로 열린다.** 배포가 "실행: 나"라, 소유자에게 편집 권한이
 * 없는 본부 시트는 열리지 않는다. 그건 버그가 아니라 권한 문제이므로 오류 문구에
 * 그렇게 적는다 — "실패했습니다"만 적으면 코드를 고치려 든다.
 */

/**
 * 본부 시트의 한 탭을 보고서로 덮어쓴다.
 *
 * 탭이 없으면 만들고, 있으면 **비우고 다시 쓴다.** 덧붙이지 않는 이유: 같은 달을
 * 두 번 내보내면 행이 두 배로 쌓여 합계가 두 배가 된다 (Q-55와 같은 판단).
 *
 * 값을 **범위 단위로 한 번에** 쓴다. 루프 안에서 `setValue`를 부르면 행마다
 * 왕복이 생겨 본부 15곳이면 6분 제한에 닿는다 (CLAUDE.md §2 제약 6).
 * @param {string} url 대상 스프레드시트 URL
 * @param {string} tabName 탭 이름
 * @param {{title: string, summaryHeader: string[], summaryRow: *[], detailHeader: string[], detailRows: *[][], highlights: (string|null)[][]}} report 쓸 내용
 * @returns {{rowCount: number, sheetUrl: string}} 쓴 결과
 * @throws {Error} 시트를 열지 못하거나 쓰지 못한 경우
 */
function repo_writeDivisionReport(url, tabName, report) {
  var target = SpreadsheetApp.openByUrl(url);

  var sheet = target.getSheetByName(tabName);
  if (sheet) sheet.clear();
  else sheet = target.insertSheet(tabName);

  /*
    구독별 금액 블록은 **있을 수도 없을 수도** 있다 (구버전 보고서 모양과 섞이지
    않게 선택으로 뒀다). 폭을 셋 중 가장 넓은 것으로 잡지 않으면 제목 병합이
    표보다 좁아져 칸이 어긋나 보인다.
  */
  var groupHeader = report.groupHeader || [];
  var groupRow = report.groupRow || [];
  var hasGroupBlock = groupHeader.length > 1 && groupRow.length === groupHeader.length;

  var width = Math.max(
    report.summaryHeader.length,
    report.detailHeader.length,
    hasGroupBlock ? groupHeader.length : 0,
  );

  // 1행: 제목 (언제 만든 것인지 함께 적는다 — 안 적으면 어느 시점 숫자인지 알 수 없다)
  sheet
    .getRange(1, 1, 1, width)
    .merge()
    .setValue(report.title)
    .setBackground('#000000')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(13)
    .setHorizontalAlignment('left')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 30);

  // 2~3행: 본부 요약 한 줄
  sheet
    .getRange(2, 1, 1, report.summaryHeader.length)
    .setValues([report.summaryHeader])
    .setBackground('#000000')
    .setFontColor('#ffffff')
    .setFontWeight('bold');
  sheet
    .getRange(3, 1, 1, report.summaryRow.length)
    .setValues([report.summaryRow])
    .setBackground('#fdf3e6')
    .setFontWeight('bold');
  sheet.getRange(3, 2, 1, report.summaryRow.length - 1).setHorizontalAlignment('right');

  /*
    구독별 금액 블록 (5~6행). 요약 바로 아래에 둔다 — 본부장이 가장 먼저 보는
    것이 "우리 본부가 얼마를 쓰나"이고, 개인 명세는 그 다음이다.
    4행은 비워 요약과 눈으로 가른다.
  */
  var headerRow = 5;
  if (hasGroupBlock) {
    sheet
      .getRange(5, 1, 1, groupHeader.length)
      .setValues([groupHeader])
      .setBackground('#000000')
      .setFontColor('#ffffff')
      .setFontWeight('bold');
    sheet.getRange(6, 1, 1, groupRow.length).setValues([groupRow]).setBackground('#eef2f7');
    sheet.getRange(6, 2, 1, groupRow.length - 1).setHorizontalAlignment('right');
    // 7행을 비우고 8행부터 개인 명세다.
    headerRow = 8;
  }

  // 개인 명세 머리글
  sheet
    .getRange(headerRow, 1, 1, report.detailHeader.length)
    .setValues([report.detailHeader])
    .setBackground('#000000')
    .setFontColor('#ffffff')
    .setFontWeight('bold');

  if (report.detailRows.length > 0) {
    sheet
      .getRange(headerRow + 1, 1, report.detailRows.length, report.detailHeader.length)
      .setValues(report.detailRows);
    sheet
      .getRange(headerRow + 1, 5, report.detailRows.length, report.detailHeader.length - 4)
      .setHorizontalAlignment('right');

    /*
      강조색을 **2차원 배열 한 번**으로 칠한다. legacy는 셀마다 `setBackground`를
      불러 행 하나에 6번씩 왕복했다 — 300행이면 1,800번이다.
    */
    if (report.highlights.length === report.detailRows.length) {
      sheet
        .getRange(headerRow + 1, 1, report.detailRows.length, report.detailHeader.length)
        .setBackgrounds(report.highlights);
    }
  }

  var lastRow = headerRow + report.detailRows.length;
  sheet
    .getRange(1, 1, lastRow, width)
    .setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);
  sheet.setFrozenRows(headerRow);

  /*
    열 너비를 **한 번씩만** 맞춘다. `autoResizeColumns`(복수형)는 한 번의 호출로
    끝나지만 `autoResizeColumn`을 열마다 부르면 11번 왕복한다.
  */
  sheet.autoResizeColumns(1, width);

  return { rowCount: report.detailRows.length, sheetUrl: target.getUrl() };
}
