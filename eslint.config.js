import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '.claude/**',
      '**/dist/**',
      '**/node_modules/**',
      'coverage/**',
      'auditoria-*/**',
      'lote-*/**',
      'relatorios/**',
      'teste-*/**',
      'saida-auditoria/**',
      'apps/report/.nuxt/**',
      'apps/report/.output/**',
      'apps/report/.gerado/**',
      'relatorio-*/**',
      'dados-servidor/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...tseslint.configs.stylistic,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['error'] }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_', argsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['**/test/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    files: [
      'packages/cli/src/**',
      'fixtures/site/src/cli.ts',
      'scripts/**',
      'apps/report/scripts/**',
      'apps/servidor/scripts/**',
    ],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['fixtures/site/pages/**/*.js', 'apps/report/estatico/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
);
