import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import accords from './eslint-rules/glossary-words.js';

export default tseslint.config(
  { ignores: ['node_modules', '**/dist', 'coverage', 'supabase/functions/_shared/rules.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        structuredClone: 'readonly',
      },
    },
  },
  {
    files: ['apps/web/public/sw.js'],
    languageOptions: {
      globals: { self: 'readonly', URL: 'readonly' },
    },
  },
  {
    files: ['packages/**/*.ts'],
    plugins: { accords },
    rules: { 'accords/glossary-words': 'error' },
  },
);
