import * as typescriptParser from '@typescript-eslint/parser';
import * as astroParser from 'astro-eslint-parser';
import projectConfig from '../../.oxlintrc.json' with { type: 'json' };
import { readableConditions } from './readable-conditions.mjs';

export default [
  { ignores: projectConfig.ignorePatterns },
  {
    files: ['**/*.astro'],
    languageOptions: {
      parser: astroParser,
      parserOptions: { parser: typescriptParser, extraFileExtensions: ['.astro'] },
    },
    plugins: { atlas: { rules: { 'readable-conditions': readableConditions } } },
    rules: {
      'atlas/readable-conditions': projectConfig.rules['atlas/readable-conditions'],
      'no-nested-ternary': projectConfig.rules['no-nested-ternary'],
    },
  },
];
