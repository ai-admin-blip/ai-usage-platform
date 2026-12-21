import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 표 규칙(CLAUDE.md §4.8 · Q-90)이 **문서에만 남지 않게** 막는 테스트.
 *
 * Q-78에서 「표는 좁은 화면에서 카드로 전환한다」가 §4.8에 적혀 있는데도
 * 그렇게 된 표가 **하나도 없었다.** Q-82에서도 같은 일이 되풀이됐다
 * (조회 월 규칙을 새 화면 둘이 똑같이 빠뜨렸다). 결정을 적어 두는 것만으로는
 * 새 코드가 따르지 않는다 — 그래서 소스를 직접 읽어 확인한다.
 *
 * 렌더링이 아니라 **소스 텍스트**를 보는 이유: 규칙이 걸리는 자리가
 * 「새로 만든 표」라 아직 테스트가 없는 화면이다. 화면을 그려 확인하려면
 * 그 화면의 테스트가 먼저 있어야 하는데, 그게 바로 빠뜨리는 쪽이다.
 */

/** 가로 스크롤이 허용된 표. §4.8의 「열 10개 이상」 예외이고 고정 열을 쓴다. */
const SCROLL_EXCEPTIONS = ['usage-table'];

/**
 * `src` 아래의 모든 `.tsx` 파일 경로. 테스트 파일은 뺀다.
 *
 * @param dir - 훑기 시작할 디렉터리
 * @returns 파일 경로 배열
 */
function collectTsx(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectTsx(path));
    } else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
      found.push(path);
    }
  }
  return found;
}

/** 표를 담고 있는 소스 파일과 그 안의 `<table …>` 여는 태그들. */
const tableFiles = collectTsx('src')
  .map((path) => ({ path, source: readFileSync(path, 'utf8') }))
  .map(({ path, source }) => ({
    path,
    source,
    openTags: source.match(/<table\b[^>]*>/g) ?? [],
  }))
  .filter(({ openTags }) => openTags.length > 0);

describe('표 규칙 (§4.8 · Q-90)', () => {
  it('표를 담은 파일을 실제로 찾는다', () => {
    // 훑기가 조용히 0개를 돌려주면 아래 검사가 전부 통과한 것처럼 보인다.
    expect(tableFiles.length).toBeGreaterThan(5);
  });

  it.each(tableFiles.map(({ path }) => path))('%s — 표가 카드로 전환된다', (path) => {
    const file = tableFiles.find((candidate) => candidate.path === path);
    if (file === undefined) throw new Error(`파일을 찾지 못했습니다: ${path}`);

    for (const tag of file.openTags) {
      if (SCROLL_EXCEPTIONS.some((name) => tag.includes(name))) continue;

      expect(tag, `${path}: 표에 \`data-table\` 클래스가 없습니다`).toContain('data-table');
      expect(tag, `${path}: 표에 \`role="table"\`이 없습니다`).toContain('role="table"');
    }
  });

  it.each(tableFiles.map(({ path }) => path))('%s — 칸마다 role이 붙어 있다', (path) => {
    const file = tableFiles.find((candidate) => candidate.path === path);
    if (file === undefined) throw new Error(`파일을 찾지 못했습니다: ${path}`);
    if (file.openTags.every((tag) => SCROLL_EXCEPTIONS.some((name) => tag.includes(name)))) return;

    /*
      `display`를 `table`에서 바꾸면 브라우저가 표의 행·열 관계를 접근성
      트리에서 지운다. 명시한 `role`이 그 구조를 되살리는데, **일부만 적으면
      사슬이 끊긴다** — 그래서 하나라도 빠지면 실패시킨다.

      공백을 `\\s+`로 받는 이유: Prettier가 속성이 길어진 태그를 여러 줄로
      쪼갠다. 한 칸짜리 공백만 보면 **쪼개진 태그를 전부 위반으로 읽어**
      포맷을 맞춘 순간 테스트가 깨진다.
    */
    const required: ReadonlyArray<readonly [RegExp, string]> = [
      [/<thead\b(?!\s+role="rowgroup")/, '<thead role="rowgroup"'],
      [/<tbody\b(?!\s+role="rowgroup")/, '<tbody role="rowgroup"'],
      [/<tfoot\b(?!\s+role="rowgroup")/, '<tfoot role="rowgroup"'],
      [/<tr\b(?!\s+role="row")/, '<tr role="row"'],
      [/<th\b(?!\s+role="(columnheader|rowheader)")/, '<th role="columnheader|rowheader"'],
      [/<td\b(?!\s+role="cell")/, '<td role="cell"'],
    ];

    for (const [pattern, expected] of required) {
      expect(pattern.test(file.source), `${path}: ${expected} 이(가) 빠진 태그가 있습니다`).toBe(
        false,
      );
    }
  });

  it.each(tableFiles.map(({ path }) => path))('%s — 칸에 제목이 붙어 있다', (path) => {
    const file = tableFiles.find((candidate) => candidate.path === path);
    if (file === undefined) throw new Error(`파일을 찾지 못했습니다: ${path}`);
    if (file.openTags.every((tag) => SCROLL_EXCEPTIONS.some((name) => tag.includes(name)))) return;

    /*
      카드 모드에서는 머리글 행이 사라지므로 `data-label`이 **유일한 단서**다.
      비면 숫자만 남아 무슨 값인지 알 수 없다. 칸마다 하나씩 세지 않고
      「하나라도 있는가」만 보는 이유: 선택 체크박스처럼 제목이 필요 없는
      칸이 섞여 있어, 개수를 맞추려 들면 그 칸에 가짜 제목을 붙이게 된다.
    */
    expect(file.source, `${path}: \`data-label\`이 하나도 없습니다`).toContain('data-label=');
  });
});

describe('카드 전환이 기대는 전역 CSS', () => {
  const globalCss = readFileSync(join('src', 'styles', 'global.css'), 'utf8');

  /*
    이 테스트가 있는 이유: 카드 규칙을 고치다 `.visually-hidden` 정의를 **같이
    지웠다.** 화면 10개가 `<caption className="visually-hidden">`을 쓰는데,
    정의가 없으면 그 글자가 **모든 표 위에 그대로 보인다.** 테스트가 CSS를
    읽지 않아(`vitest`의 `css: false`) 화면 테스트 472건이 전부 통과했다.
  */
  it.each([
    ['.visually-hidden', '스크린 리더 전용 텍스트가 화면에 드러난다'],
    ['.data-table__keep-text', '전체 선택 라벨이 넓은 화면에도 보인다'],
    ['table.data-table', '표가 카드로 바뀌지 않는다'],
    ['attr(data-label)', '카드에서 칸의 제목이 사라진다'],
  ])('%s 가 정의돼 있다', (needle, consequence) => {
    expect(globalCss, `global.css에서 빠지면: ${consequence}`).toContain(needle);
  });
});
