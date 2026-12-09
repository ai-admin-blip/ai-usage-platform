/**
 * CSV 만들기 — 순수 함수.
 *
 * 서버를 거치지 않는 이유: 내보낼 데이터는 **화면이 이미 받아 둔 것**이다. 같은 숫자를
 * 다시 조회하면 그 사이 집계가 바뀌어 **화면과 파일이 다른 값**이 될 수 있다.
 * 보고 있는 것을 그대로 내보내는 편이 설명하기 쉽다.
 */

/** 엑셀이 한글을 깨지 않게 붙이는 바이트 순서 표식. */
const UTF8_BOM = '﻿';

/**
 * 한 칸을 CSV 규칙에 맞게 감싼다.
 *
 * 쉼표·따옴표·줄바꿈이 들어간 값은 **반드시 따옴표로 감싸고** 안쪽 따옴표를 두 번
 * 적어야 한다. 부서명에 쉼표가 들어가는 일이 실제로 있어서, 안 감싸면 그 행부터
 * 열이 전부 한 칸씩 밀린다.
 *
 * 숫자를 문자열로 바꿀 때 **천 단위 구분을 넣지 않는다** — `1,234`는 CSV에서 두 칸이 된다.
 * @param value 원본 값
 * @returns 따옴표 처리된 칸
 */
export function toCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';

  const text = typeof value === 'number' ? String(value) : value;
  if (!/[",\n\r]/.test(text)) return text;

  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * 머리글과 행들을 CSV 문자열로 만든다.
 *
 * 줄바꿈을 `\r\n`으로 쓰는 이유: 엑셀이 `\n`만 있는 파일을 한 줄로 읽는 경우가 있다.
 * 맨 앞에 BOM을 붙이는 이유: 없으면 엑셀이 한글을 깨뜨린다 — 받아 보는 쪽이
 * 총무팀이라 "열었더니 글자가 깨졌다"가 곧 못 쓰는 파일이 된다.
 * @param headers 머리글
 * @param rows 행 배열
 * @returns CSV 문자열 (BOM 포함)
 * @example
 * buildCsv(['이름', '금액'], [['홍길동', 1200]]);
 */
export function buildCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  const lines = [headers.map(toCsvCell).join(',')];
  for (const row of rows) lines.push(row.map(toCsvCell).join(','));

  return UTF8_BOM + lines.join('\r\n');
}

/**
 * CSV 문자열을 파일로 내려받는다.
 *
 * `URL.revokeObjectURL`을 꼭 부르는 이유: 안 부르면 그 blob이 탭이 닫힐 때까지
 * 메모리에 남는다. 내보내기를 여러 번 누르는 화면이라 쌓인다.
 * @param filename 저장할 파일 이름
 * @param content CSV 문자열
 * @returns 없음
 */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}
