import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettierConfig from 'eslint-config-prettier/flat';

import { noGlossaryViolations } from './eslint-rules/no-glossary-violations.mjs';
import { noLiteralHex } from './eslint-rules/no-literal-hex.mjs';
import { noRawButton } from './eslint-rules/no-raw-button.mjs';
import { noRawOverflowXAuto } from './eslint-rules/no-raw-overflow-x-auto.mjs';
import { cssThemeHexProcessor } from './eslint-processors/css-theme-hex.mjs';

const localPlugin = {
  local: {
    rules: {
      'no-glossary-violations': noGlossaryViolations,
      'no-literal-hex': noLiteralHex,
      'no-raw-button': noRawButton,
      'no-raw-overflow-x-auto': noRawOverflowXAuto,
    },
  },
};

const literalHexRules = {
  // Migrated surfaces consume --nt-* tokens. Token values live in
  // src/app/globals.css, where raw hex is allowed only outside @theme.
  'local/no-literal-hex': 'error',
};

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  prettierConfig,
  {
    ignores: [
      '.next/**',
      'out/**',
      'build/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
      'brain/**',
      'conductor/**',
      'docs/**',
      '.serena/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-var': 'error',
      eqeqeq: ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-namespace': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^$' }],
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'variable',
          format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
          leadingUnderscore: 'forbid',
          trailingUnderscore: 'forbid',
        },
        {
          selector: 'function',
          format: ['camelCase', 'PascalCase'],
          leadingUnderscore: 'forbid',
          trailingUnderscore: 'forbid',
        },
        {
          selector: 'parameter',
          format: ['camelCase'],
          leadingUnderscore: 'forbid',
          trailingUnderscore: 'forbid',
        },
        {
          selector: 'typeLike',
          format: ['PascalCase'],
          leadingUnderscore: 'forbid',
          trailingUnderscore: 'forbid',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportDefaultDeclaration',
          message:
            'Use named exports only (except Next.js route convention files and root configs).',
        },
        {
          selector: 'TSEnumDeclaration[const=true]',
          message: 'Do not use const enum; use a plain enum or union type.',
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/tenant/branding.ts', 'src/**/*.test.{ts,tsx}', 'src/**/*.spec.{ts,tsx}'],
    plugins: localPlugin,
    rules: literalHexRules,
  },
  {
    files: ['src/features/**/*.{ts,tsx}'],
    ignores: ['src/features/**/*.test.{ts,tsx}', 'src/features/**/*.spec.{ts,tsx}'],
    plugins: localPlugin,
    rules: {
      'local/no-raw-button': 'error',
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}'],
    ignores: [
      'src/features/**/*.test.{ts,tsx}',
      'src/features/**/*.spec.{ts,tsx}',
      'src/features/tenant-admin/tenant-admin-shell.tsx',
      'src/features/platform/platform-governance-shell.tsx',
    ],
    plugins: localPlugin,
    rules: {
      'local/no-raw-overflow-x-auto': 'error',
    },
  },
  {
    files: [
      'src/features/**/*.{ts,tsx}',
      'src/lib/bff/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/app/**/*.{ts,tsx}',
    ],
    ignores: ['src/**/*.test.{ts,tsx}', 'src/**/*.spec.{ts,tsx}'],
    plugins: localPlugin,
    rules: {
      'local/no-glossary-violations': 'error',
    },
  },
  {
    files: ['src/app/globals.css'],
    processor: cssThemeHexProcessor,
    plugins: localPlugin,
    rules: literalHexRules,
  },
  {
    files: [
      'src/app/**/{page,layout,loading,error,not-found,global-error,template,default,route}.{ts,tsx}',
      'src/proxy.ts',
      '*.config.{ts,mjs,js}',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSEnumDeclaration[const=true]',
          message: 'Do not use const enum; use a plain enum or union type.',
        },
      ],
    },
  },
];

export default eslintConfig;
