import { fileURLToPath, URL } from 'node:url';
// vitest/config의 defineConfig를 쓰는 이유: `test` 옵션까지 타입이 잡힌다.
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Vite 설정.
 *
 * `base`를 환경 변수로 받는 이유:
 * GitHub Pages는 `https://<org>.github.io/<repo>/` 하위 경로로 서빙되므로
 * 저장소 이름이 정해지기 전까지 하드코딩할 수 없다. CI에서 `VITE_BASE_PATH`를 주입한다.
 * 로컬 개발·커스텀 도메인에서는 루트(`/`)가 맞으므로 기본값을 `/`로 둔다.
 */
export default defineConfig({
  base: process.env['VITE_BASE_PATH'] ?? '/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // 기본 5초로는 대시보드 스위트가 간헐적으로 타임아웃한다. 지연 로딩한 차트를
    // 동적 import로 가져오는데, 첫 컴파일이 느려 findBy*가 기다리는 동안 테스트가 끝난다.
    // 실패가 재실행하면 사라지는 flaky 테스트는 CI에서 신뢰를 깎으므로 여유를 둔다.
    testTimeout: 15000,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      // CLAUDE.md 4.7: 순수 계산 로직(src/lib)에 커버리지를 집중한다.
      include: ['src/lib/**/*.ts'],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
});
