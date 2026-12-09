import { describe, expect, it } from 'vitest';
import { buildCsv, toCsvCell } from './csv';

describe('toCsvCell', () => {
  it('특수문자가 없으면 그대로 둔다', () => {
    // 불필요하게 감싸면 파일이 커지고 사람이 눈으로 읽기 어려워진다.
    expect(toCsvCell('경영본부')).toBe('경영본부');
  });

  it('쉼표가 든 값을 감싼다', () => {
    /*
      부서명에 쉼표가 들어가는 일이 실제로 있다. 안 감싸면 그 행부터 열이
      전부 한 칸씩 밀려, 금액 칸에 부서 이름이 들어간다.
    */
    expect(toCsvCell('미래전략, 비주얼크리에이티브셀')).toBe('"미래전략, 비주얼크리에이티브셀"');
  });

  it('따옴표를 두 번 적는다', () => {
    expect(toCsvCell('김"철수"')).toBe('"김""철수"""');
  });

  it('줄바꿈이 든 값을 감싼다', () => {
    expect(toCsvCell('첫 줄\n둘째 줄')).toBe('"첫 줄\n둘째 줄"');
  });

  it('숫자에 천 단위 구분을 넣지 않는다', () => {
    // `1,234`는 CSV에서 **두 칸**이 된다.
    expect(toCsvCell(1234.5)).toBe('1234.5');
  });

  it('null과 undefined는 빈 칸이다', () => {
    // `0`으로 바꾸면 "한도 0"이라는 다른 뜻이 된다 (Q-4).
    expect(toCsvCell(null)).toBe('');
    expect(toCsvCell(undefined)).toBe('');
  });
});

describe('buildCsv', () => {
  it('머리글과 행을 CRLF로 잇는다', () => {
    // 엑셀이 `\n`만 있는 파일을 한 줄로 읽는 경우가 있다.
    const csv = buildCsv(['이름', '금액'], [['홍길동', 1200]]);

    expect(csv.endsWith('이름,금액\r\n홍길동,1200')).toBe(true);
  });

  it('맨 앞에 BOM을 붙인다', () => {
    // 없으면 엑셀이 한글을 깨뜨린다 — 받는 쪽이 총무팀이라 곧 못 쓰는 파일이 된다.
    expect(buildCsv(['이름'], []).startsWith('﻿')).toBe(true);
  });

  it('행이 없어도 머리글은 남는다', () => {
    // 빈 파일을 주면 "내보내기가 고장났나"로 읽힌다. 열 이름은 있어야 한다.
    expect(buildCsv(['이름', '금액'], [])).toBe('﻿이름,금액');
  });
});
