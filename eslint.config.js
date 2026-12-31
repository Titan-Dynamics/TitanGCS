import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import ts from 'typescript-eslint'

const coreBans = [
  { group: ['node:*', 'electron', 'electron/*'], message: 'core runs in browsers and workers too.' },
]
export default ts.config(
  { ignores: ['**/dist/**', 'apps/mobile/android/**', '.cache/**', '**/.tsbuild/**', '**/generated/**', 'spec/**', 'testdata/**', '**/release/**', '**/.builds/**', '.vercel/**', '.cache/**', '**/test-results/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    rules: {
      'no-undef': 'off', // TypeScript checks this
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: coreBans }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage', 'process', 'Buffer', 'require', 'fetch'],
    },
  },
  {
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [...coreBans, { group: ['@tgcs/transports*', '@tgcs/services*'], message: 'The renderer talks to these over rpc.' }] }] },
  },
  // Only the rules of hooks: exhaustive-deps is left off, as many effects list what they react to on purpose (docs/adr/0001-stack.md).
  {
    files: ['packages/ui/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
  // A promise nobody awaits loses its failure; `void` marks one left to run on purpose. It needs the types (docs/adr/0001-stack.md).
  {
    files: ['packages/ui/src/**/*.{ts,tsx}', 'packages/core/src/**/*.ts', 'apps/desktop/src/**/*.ts', 'apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
)
