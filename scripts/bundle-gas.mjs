/**
 * GAS 소스를 하나의 파일로 합친다.
 *
 * 왜 필요한가: `clasp`를 쓰지 않고 Apps Script 편집기에 **직접 붙여넣을 때**
 * 파일을 11번 만들지 않아도 되게 하기 위함이다.
 * GAS는 모든 파일을 한 전역 스코프로 합치므로, 합쳐도 동작은 동일하다.
 *
 * 사용: `npm run gas:bundle` → `build-gas/gas-bundle.gs`
 *
 * 왜 `dist/`가 아닌가: `vite build`가 `dist/`를 **통째로 비우고** 시작한다.
 * 같은 폴더에 두면 웹 빌드를 한 번 돌릴 때마다 이 번들이 **조용히 사라진다** —
 * 붙여넣으러 갔을 때서야 알게 된다. `dist/`는 GitHub Pages에 그대로 올라가므로
 * 백엔드 번들을 거기 두지 않는 편이 맞기도 하다.
 */
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const GAS_DIR = 'gas';
const OUT_DIR = 'build-gas';
const OUT_FILE = join(OUT_DIR, 'gas-bundle.gs');

/**
 * 디렉터리를 재귀 순회하며 `.gs` 파일 경로를 모은다.
 * @param {string} dir 탐색할 디렉터리
 * @returns {Promise<string[]>} `.gs` 파일 경로 배열
 */
async function collectGasFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectGasFiles(path)));
    } else if (entry.name.endsWith('.gs')) {
      files.push(path);
    }
  }
  return files;
}

/**
 * 합친 파일을 만든다.
 *
 * 정렬 순서를 고정하는 이유: 출력이 매번 같아야 변경 여부를 눈으로 비교할 수 있다.
 * (GAS는 전역 스코프이고 상호 참조가 모두 함수 본문 안에서 일어나므로 순서 자체는 동작에 영향이 없다)
 * @returns {Promise<void>}
 */
async function main() {
  const files = (await collectGasFiles(GAS_DIR)).sort();
  const parts = [
    '/**',
    ' * ⚠️ 자동 생성 파일 — 직접 수정하지 마세요.',
    ' * 원본: gas/ 디렉터리. 재생성: npm run gas:bundle',
    ` * 생성 시각: ${new Date().toISOString()}`,
    ' */',
    '',
  ];

  for (const file of files) {
    const source = await readFile(file, 'utf8');
    parts.push(
      `// ${'='.repeat(70)}`,
      `// ▼ ${relative(GAS_DIR, file).replace(/\\/g, '/')}`,
      `// ${'='.repeat(70)}`,
      '',
      source.trimEnd(),
      '',
    );
  }

  await mkdir(OUT_DIR, { recursive: true });
  const content = parts.join('\n');
  await writeFile(OUT_FILE, content, 'utf8');

  /*
    마지막 조각이 빈 문자열이라 내용이 **개행으로 끝난다.** 그대로 `split('\n')`을
    세면 끝의 빈 칸까지 한 줄로 쳐서 **편집기가 보여주는 줄 수보다 늘 1줄 많다**
    (2026-12-28에 CLAUDE.md의 번들 줄 수가 1줄씩 틀려 있던 것이 이것이다).
    문서에 적는 숫자가 사람이 편집기에서 확인하는 숫자와 달라서는 안 된다.
  */
  const lineCount = content.replace(/\n$/, '').split('\n').length;
  console.log(`${files.length}개 파일 → ${OUT_FILE} (${lineCount}줄)`);
}

await main();
