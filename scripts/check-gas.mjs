/**
 * GAS 소스의 구문과 파일 길이를 검사한다.
 *
 * 왜 필요한가: `gas/`는 ESLint 대상에서 제외돼 있다(GAS는 전역 네임스페이스라
 * 모듈 기준 린트 규칙이 맞지 않는다). 그래서 줄 수 제한과 구문 오류를 여기서 따로 막는다.
 *
 * `node --check`는 `.gs` 확장자를 거부하므로 임시 `.js`로 복사해 검사한다.
 *
 * 사용: `npm run gas:check`
 */
import { readdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
const GAS_DIR = 'gas';
const MAX_LINES = 500;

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
    if (entry.isDirectory()) files.push(...(await collectGasFiles(path)));
    else if (entry.name.endsWith('.gs')) files.push(path);
  }
  return files;
}

/**
 * 모든 GAS 파일을 검사하고 결과를 출력한다.
 * @returns {Promise<void>}
 */
async function main() {
  const files = (await collectGasFiles(GAS_DIR)).sort();
  const workDir = await mkdtemp(join(tmpdir(), 'gas-check-'));
  const problems = [];

  try {
    for (const file of files) {
      const source = await readFile(file, 'utf8');
      const lineCount = source.split('\n').length;

      if (lineCount > MAX_LINES) {
        problems.push(`${file}: ${lineCount}줄 — ${MAX_LINES}줄 제한 초과`);
      }

      const temp = join(workDir, 'check.js');
      await writeFile(temp, source, 'utf8');
      try {
        await execFileAsync(process.execPath, ['--check', temp]);
        console.log(`  OK   ${file} (${lineCount}줄)`);
      } catch (error) {
        const detail = String(error instanceof Error ? error.message : error).split('\n')[2] ?? '';
        problems.push(`${file}: 구문 오류 — ${detail.trim()}`);
        console.log(`  FAIL ${file}`);
      }
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }

  console.log('');
  if (problems.length === 0) {
    console.log(`✅ GAS 파일 ${files.length}개 통과`);
    return;
  }

  console.error(`❌ 문제 ${problems.length}건`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exitCode = 1;
}

await main();
