import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import accords from './eslint-rules/glossary-words.js';

export default tseslint.config(
  { ignores: ['node_modules', '**/dist', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/**/*.ts'],
    plugins: { accords },
    rules: { 'accords/glossary-words': 'error' },
  },
);
