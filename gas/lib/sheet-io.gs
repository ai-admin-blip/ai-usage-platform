/**
 * ===================================================================
 * 시트 입출력 공용 유틸
 * ===================================================================
 * 열 위치(A, B, …) 대신 **헤더 이름**으로 접근하기 위한 도구를 모은다.
 * 기존 GAS 구현은 개인별 한도를 `empData[i][10]`처럼 열 번호로 읽어서,
 * 열이 하나만 추가돼도 조용히 다른 값을 읽는 문제가 있었다.
 */

/**
 * 탭 전체 값을 한 번에 읽는다.
 *
 * `getDataRange().getValues()`를 호출 한 번으로 끝내는 이유:
 * 시트 I/O는 호출 횟수에 비례해 느려진다. 7,000행짜리 사용량 탭을 셀 단위로 읽으면
 * 6분 실행 제한에 걸린다 (CLAUDE.md 2절 제약 5·6).
 * @param {string} sheetName 탭 이름
 * @returns {Array<Array<*>>} 2차원 값 배열. 탭이 비어 있으면 빈 배열
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_readAll(sheetName) {
  if (IO_READ_CACHE[sheetName] !== undefined) return IO_READ_CACHE[sheetName];

  var sheet = ss_getSheet(sheetName);
  var values = sheet.getLastRow() === 0 ? [] : sheet.getDataRange().getValues();
  IO_READ_CACHE[sheetName] = values;
  return values;
}

/**
 * 월 범위 캐시 키의 구분자. 탭 이름에 나올 수 없는 문자를 쓴다.
 */
var IO_MONTH_KEY_SEPARATOR = '\u0000';

/**
 * 집계 탭에서 **그 달의 행만** 읽는다. 헤더 행은 항상 맨 앞에 붙여 돌려준다.
 *
 * 왜 필요한가 (2026-12-21 실측): `io_readAll`은 `getDataRange()`로 탭을 **통째로**
 * 가져온다. `_집계_개인월별`은 달마다 500행 가까이 쌓이는데 조회는 **언제나 한 달치만**
 * 쓴다 — 나머지는 가져와서 버린다. 달이 쌓일수록 그 낭비가 커진다.
 *
 * 어떻게: 월 열 **한 줄만** 먼저 읽어 그 달이 어디서 어디까지인지 찾고, 그 구간만
 * 다시 읽는다. 행이 연속이 아니어도 **맞다** — 구간이 넓어질 뿐이고 호출처가 어차피
 * 한 번 더 거른다.
 *
 * ⚠️ **부분 결과를 탭 이름 키로 캐시하지 않는다.** 그렇게 하면 같은 실행에서 전체가
 * 필요한 조회(`spendTrend`)가 **한 달치만 받고도 모른다.** 달을 섞은 키에 따로 담고,
 * `io_forgetCache`가 그 조각들까지 함께 버린다.
 * @param {string} sheetName 탭 이름
 * @param {string} monthHeader 월 열의 헤더 이름
 * @param {string} [month] `YYYY-MM`. 비면 탭을 통째로 읽는다
 * @returns {Array<Array<*>>} 헤더 행 + 그 달의 행들
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_readMonthBlock(sheetName, monthHeader, month) {
  if (!month) return io_readAll(sheetName);
  // 이 실행이 이미 통째로 읽어 뒀으면 그걸 쓴다 — 또 읽는 쪽이 비싸다.
  if (IO_READ_CACHE[sheetName] !== undefined) return IO_READ_CACHE[sheetName];

  var cacheKey = sheetName + IO_MONTH_KEY_SEPARATOR + month;
  if (IO_READ_CACHE[cacheKey] !== undefined) return IO_READ_CACHE[cacheKey];

  var sheet = ss_getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  var lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn === 0) return io_readAll(sheetName);

  var header = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  var monthColumn = io_buildHeaderIndex(header)[monthHeader];
  /*
    헤더를 못 찾으면 **평소대로 통째로 읽는다.** 여기서 빈 값을 돌려주면 헤더 오타
    하나가 그 탭의 금액을 통째로 지우고, 화면은 줄어든 총액을 사실로 믿는다 (Q-48).
    느려질지언정 틀리지는 않는 쪽으로 넘어진다.
  */
  if (monthColumn === undefined) return io_readAll(sheetName);

  var monthCells = sheet.getRange(2, monthColumn + 1, lastRow - 1, 1).getValues();
  var first = -1;
  var last = -1;
  for (var i = 0; i < monthCells.length; i++) {
    if ((lib_normalizeMonth(monthCells[i][0]) || '') !== month) continue;
    if (first === -1) first = i;
    last = i;
  }

  var block =
    first === -1
      ? [header]
      : [header].concat(sheet.getRange(2 + first, 1, last - first + 1, lastColumn).getValues());
  IO_READ_CACHE[cacheKey] = block;
  return block;
}

/**
 * **이번 실행 안에서만** 사는 읽기 캐시.
 *
 * 왜 필요한가: 한 요청이 같은 탭을 여러 번 읽는다. `usageSummary` 하나가
 * `_집계_월별`을 당월·전월로 두 번, `API연동`을 두 번 읽는 식이다. 그 탭들은 수천 행이라
 * **같은 데이터를 다시 끌어오는 비용이 그대로 응답 시간**이 된다.
 *
 * 수명이 실행 하나라 **낡을 틈이 없다.** GAS는 요청마다 스크립트를 새로 띄우므로
 * 이 객체도 매번 비어 있는 상태로 시작한다 — 시트를 고치면 다음 요청이 바로 새 값을 읽는다.
 *
 * ⚠️ **쓰기를 한 뒤에는 반드시 비운다** (`io_forgetCache`). 안 비우면 방금 쓴 탭을
 * 같은 실행에서 다시 읽을 때 **옛 값이 돌아와** "썼는데 안 보인다"가 된다.
 */
var IO_READ_CACHE = {};

/**
 * 읽기 캐시를 비운다. 탭에 쓴 직후에 부른다.
 * @param {string} [sheetName] 비울 탭. 생략하면 전부
 * @returns {void}
 */
function io_forgetCache(sheetName) {
  if (sheetName === undefined) {
    IO_READ_CACHE = {};
    return;
  }
  delete IO_READ_CACHE[sheetName];

  /*
    월 범위로 읽어 둔 조각들도 함께 버린다 (`io_readMonthBlock`). 안 버리면 쓰기 뒤에
    **그 달만 옛 값**이 돌아오는데, 탭 전체가 낡는 것보다 찾기 어려운 어긋남이 된다.
  */
  var prefix = sheetName + IO_MONTH_KEY_SEPARATOR;
  var keys = Object.keys(IO_READ_CACHE);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(prefix) === 0) delete IO_READ_CACHE[keys[i]];
  }
}

/**
 * 헤더 행에서 "헤더 이름 → 0-based 열 인덱스" 맵을 만든다.
 *
 * 같은 헤더 이름이 여러 번 나오는 경우(명부의 `한도`·`라이센스부여`는 구독마다 반복된다)
 * **먼저 나온 것만** 담는다. 반복되는 헤더는 이 함수가 아니라
 * `io_buildGroupedHeaderIndex`로 그룹과 함께 찾아야 한다.
 * @param {Array<*>} headerRow 헤더 행
 * @returns {Object<string, number>} 헤더 이름 → 열 인덱스
 */
function io_buildHeaderIndex(headerRow) {
  var index = {};
  for (var col = 0; col < headerRow.length; col++) {
    var name = lib_cleanText(headerRow[col]);
    if (name !== '' && index[name] === undefined) index[name] = col;
  }
  return index;
}

/**
 * 2단 헤더(1행 = 병합 그룹, 2행 = 실제 헤더)에서 "그룹 → {헤더: 열}" 맵을 만든다.
 *
 * 명부가 이 구조다. 병합된 1행은 **첫 열에만 값이 있고 나머지는 빈 값**으로 읽히므로,
 * 빈 값을 만나면 **직전 그룹 이름을 승계**해야 그룹 범위를 복원할 수 있다.
 * 이 승계를 빼먹으면 두 번째 열부터 그룹을 잃어버린다.
 * @param {Array<*>} groupRow 1행 (병합 그룹 헤더)
 * @param {Array<*>} headerRow 2행 (실제 헤더)
 * @returns {Object<string, Object<string, number>>} 그룹 이름 → (헤더 이름 → 열 인덱스)
 */
function io_buildGroupedHeaderIndex(groupRow, headerRow) {
  var grouped = {};
  var currentGroup = '';

  for (var col = 0; col < headerRow.length; col++) {
    var groupName = lib_cleanText(groupRow[col]);
    if (groupName !== '') currentGroup = groupName;

    var headerName = lib_cleanText(headerRow[col]);
    if (currentGroup === '' || headerName === '') continue;

    if (!grouped[currentGroup]) grouped[currentGroup] = {};
    if (grouped[currentGroup][headerName] === undefined) {
      grouped[currentGroup][headerName] = col;
    }
  }
  return grouped;
}

/**
 * 병합 셀 때문에 비어 있는 값을 왼쪽에서 승계해 채운다.
 *
 * `요약` 탭의 `계약기간`·`사용자수`가 등급 2개 열에 걸쳐 병합되어 있어
 * 두 번째 열이 빈 값으로 읽힌다. 가로 방향 병합을 복원할 때 쓴다.
 * @param {Array<*>} row 한 행의 값 배열
 * @returns {Array<*>} 빈 칸이 왼쪽 값으로 채워진 새 배열
 */
function io_fillMergedRow(row) {
  var filled = [];
  var last = '';
  for (var col = 0; col < row.length; col++) {
    var value = row[col];
    if (value === '' || value === null || value === undefined) {
      filled.push(last);
    } else {
      filled.push(value);
      last = value;
    }
  }
  return filled;
}

/**
 * 행에서 특정 열의 값을 안전하게 꺼낸다.
 * @param {Array<*>} row 행 값 배열
 * @param {number|undefined} colIndex 열 인덱스. undefined면 빈 문자열을 돌려준다
 * @returns {*} 셀 값 또는 빈 문자열
 */
function io_cell(row, colIndex) {
  if (colIndex === undefined || colIndex === null) return '';
  var value = row[colIndex];
  return value === undefined || value === null ? '' : value;
}

/**
 * 탭의 1행에 헤더를 기록한다. 이미 헤더가 있으면 건드리지 않는다.
 *
 * 자동 생성 탭(`_집계_*` 등)을 처음 세팅할 때 쓴다. 덮어쓰지 않는 이유는
 * 재실행이 기존 데이터를 날리지 않게 하기 위함이다(멱등).
 * @param {string} sheetName 탭 이름
 * @param {string[]} headers 기록할 헤더 배열
 * @returns {boolean} 새로 기록했으면 true, 이미 있어서 건너뛰었으면 false
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_ensureHeaders(sheetName, headers) {
  var sheet = ss_getSheet(sheetName);

  if (sheet.getLastRow() > 0) {
    var existing = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    if (lib_cleanText(existing[0]) !== '') return false;
  }

  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  io_forgetCache();
  sheet.setFrozenRows(1);
  return true;
}

/**
 * 헤더를 제외한 본문 전체를 지우고 주어진 행들로 교체한다.
 *
 * 탭 전체를 지우지 않고 **2행부터만** 지우는 이유: 헤더와 서식을 보존하기 위함이다.
 * 기존 GAS 구현은 `clearContents()`로 전체를 날린 뒤 다시 써서,
 * 중간에 실패하면 데이터가 통째로 사라질 수 있었다.
 * @param {string} sheetName 탭 이름
 * @param {Array<Array<*>>} rows 기록할 행들
 * @returns {number} 기록한 행 수
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_replaceBody(sheetName, rows) {
  var sheet = ss_getSheet(sheetName);

  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
  io_forgetCache();

  io_forgetCache(sheetName);
  if (rows.length === 0) return 0;

  sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  io_forgetCache();
  return rows.length;
}

/**
 * 헤더 정의가 바뀌었으면 1행을 갱신하고 **본문을 비운다.**
 *
 * 본문을 지우는 이유: 열을 중간에 끼워 넣으면 기존 행의 값이 한 칸씩 밀려
 * **직급 칸에 소속법인이 들어가는** 식으로 조용히 어긋난다. 틀린 데이터를 남기느니
 * 비우고 다시 집계하는 편이 안전하다. 사전 집계 탭은 언제든 재생성할 수 있다.
 *
 * `io_ensureHeaders`와 나눠 둔 이유: 그쪽은 "처음 한 번만, 덮어쓰지 않음"이 핵심이라
 * 정의가 바뀌어도 아무것도 하지 않는다. 그 동작에 기대는 호출처가 있어 섞으면 안 된다.
 * @param {string} sheetName 탭 이름
 * @param {string[]} headers 기대하는 헤더 배열
 * @returns {{changed: boolean, clearedRows: number, before: string[]}} 처리 결과
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_upgradeHeaders(sheetName, headers) {
  var sheet = ss_getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), headers.length);

  var before = [];
  if (lastRow > 0) {
    var existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    for (var c = 0; c < existing.length; c++) {
      var name = lib_cleanText(existing[c]);
      if (name !== '') before.push(name);
    }
  }

  var isSame = before.length === headers.length;
  if (isSame) {
    for (var i = 0; i < headers.length; i++) {
      if (before[i] !== headers[i]) {
        isSame = false;
        break;
      }
    }
  }
  if (isSame) return { changed: false, clearedRows: 0, before: before };

  var clearedRows = Math.max(0, lastRow - 1);
  if (clearedRows > 0) {
    sheet.getRange(2, 1, clearedRows, lastCol).clearContent();
    io_forgetCache();
  }
  // 옛 헤더가 더 길었을 수 있으므로 1행 전체를 비운 뒤 새 헤더를 쓴다.
  sheet.getRange(1, 1, 1, lastCol).clearContent();
  io_forgetCache();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  io_forgetCache();
  sheet.setFrozenRows(1);

  io_forgetCache(sheetName);
  return { changed: true, clearedRows: clearedRows, before: before };
}

/**
 * 지정한 행들을 **아래에서 위로** 지운다.
 *
 * 역순으로 지우는 이유: 위에서부터 지우면 지울 때마다 아래 행이 한 칸씩 올라와
 * **다음 행 번호가 전부 어긋난다.** 10행을 지우면 11행이 10행이 되므로, 원래의 11행을
 * 지우려다 12행을 지우게 된다. 역순이면 아직 안 지운 행의 번호가 바뀌지 않는다.
 *
 * `deleteRows`를 **연속 구간으로 묶어** 호출하는 이유: 한 행씩 지우면 호출 횟수가
 * 행 수만큼 늘어 6분 제한에 가까워진다 (CLAUDE.md 2절 제약 6).
 * @param {string} sheetName 탭 이름
 * @param {number[]} rowNumbers 지울 행 번호 (1부터, 헤더 포함 기준). 순서·중복 무관
 * @returns {{deleted: number, blocks: number}} 지운 행 수와 호출 횟수
 * @throws {Error} 탭이 존재하지 않는 경우
 */
function io_deleteRows(sheetName, rowNumbers) {
  var sheet = ss_getSheet(sheetName);

  // 중복을 걷어내고 내림차순으로 정렬한다.
  var seen = {};
  var sorted = [];
  for (var i = 0; i < rowNumbers.length; i++) {
    var n = rowNumbers[i];
    if (!(n > 1)) continue; // 1행은 헤더다. 지우면 탭 구조가 무너진다
    if (seen[n]) continue;
    seen[n] = true;
    sorted.push(n);
  }
  sorted.sort(function (a, b) {
    return b - a;
  });

  var deleted = 0;
  var blocks = 0;
  var index = 0;
  while (index < sorted.length) {
    // 연속한 행 번호를 한 덩어리로 모은다 (내림차순이므로 1씩 줄어드는 구간).
    var end = sorted[index];
    var length = 1;
    while (index + length < sorted.length && sorted[index + length] === end - length) length++;

    var start = end - length + 1;
    sheet.deleteRows(start, length);
    io_forgetCache();
    deleted += length;
    blocks++;
    index += length;
  }

  return { deleted: deleted, blocks: blocks };
}
