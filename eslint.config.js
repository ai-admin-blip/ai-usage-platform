import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import jsdoc from 'eslint-plugin-jsdoc';
import prettier from 'eslint-config-prettier';

/**
 * ESLint 플랫 설정.
 *
 * CLAUDE.md의 규칙 중 **기계가 검증할 수 있는 것**을 여기서 강제한다.
 * (줄 수 제한, JSDoc 누락, any 금지) — 리뷰에서 지적하지 않아도 CI가 막게 하기 위함이다.
 */
export default tseslint.config(
  { ignores: ['dist', 'docs/api', 'coverage', 'node_modules', 'legacy', 'gas'] },

  // ── 공통: 모든 TS/TSX ─────────────────────────────────────────────
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      jsdoc,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // CLAUDE.md 4.1 — 파일당 500줄 (300줄을 넘으면 분리를 검토하되, 강제는 500줄)
      'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],

      // CLAUDE.md 4.5 — any 금지
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],

      // CLAUDE.md 4.5 — enum 대신 as const 유니온
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSEnumDeclaration',
          message: 'enum 대신 as const 유니온을 사용하세요 (CLAUDE.md 4.5).',
        },
      ],

      // CLAUDE.md 4.1 — export 대상에 JSDoc 필수
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: {
            FunctionDeclaration: true,
            ArrowFunctionExpression: true,
            FunctionExpression: true,
            ClassDeclaration: true,
            MethodDefinition: true,
          },
          contexts: ['TSTypeAliasDeclaration', 'TSInterfaceDeclaration'],
        },
      ],
      'jsdoc/require-param': 'error',
      'jsdoc/require-param-description': 'error',
      'jsdoc/require-returns': 'error',
      'jsdoc/require-returns-description': 'error',
      // 타입은 TypeScript가 보증하므로 JSDoc에 중복 기재하지 않는다.
      'jsdoc/require-param-type': 'off',
      'jsdoc/require-returns-type': 'off',
    },
  },

  // ── 테스트: 줄 수 제한과 JSDoc 강제에서 제외 ──────────────────────
  {
    files: ['**/*.test.{ts,tsx}', 'src/test/**/*.ts'],
    rules: {
      'max-lines': 'off',
      'jsdoc/require-jsdoc': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },

  prettier,
);
