import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettierConfig from 'eslint-config-prettier/flat';

import { noLiteralHex } from './eslint-rules/no-literal-hex.mjs';
import { cssThemeHexProcessor } from './eslint-processors/css-theme-hex.mjs';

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
    files: [
      'src/components/ui/**/*.{ts,tsx}',
      'src/app/login/**/*.{ts,tsx}',
      'src/features/auth/tenant-selection-form.tsx',
    ],
    plugins: {
      local: {
        rules: {
          'no-literal-hex': noLiteralHex,
        },
      },
    },
    rules: {
      // Migrated surfaces consume --nt-* tokens. Token values live in
      // src/app/globals.css, where raw hex is allowed only outside @theme.
      'local/no-literal-hex': 'error',
    },
  },
  {
    // Migrated Entry and Auth surfaces. The staff `/login` split layout and Tenant selection form
    // stay exempt until ticket 04, and the portal stub shells stay exempt until TRK-07, TRK-08A,
    // and TRK-09 replace them.
    files: [
      'src/app/admin/login/**/*.{ts,tsx}',
      'src/app/auth/callback/**/*.{ts,tsx}',
      'src/app/api/auth/superadmin/**/*.{ts,tsx}',
      'src/features/auth/admin-entry-service.ts',
      'src/features/auth/admin-login-button.tsx',
      'src/features/auth/auth-session.schema.ts',
      'src/features/auth/logout-button.tsx',
      'src/features/auth/oidc-callback-client.tsx',
      'src/features/auth/portal-guard-view.tsx',
    ],
    plugins: {
      local: {
        rules: {
          'no-literal-hex': noLiteralHex,
        },
      },
    },
    rules: {
      'local/no-literal-hex': 'error',
    },
  },
  {
    files: ['src/app/globals.css'],
    processor: cssThemeHexProcessor,
    plugins: {
      local: {
        rules: {
          'no-literal-hex': noLiteralHex,
        },
      },
    },
    rules: {
      'local/no-literal-hex': 'error',
    },
  },
  {
    files: [
      'src/app/**/{page,layout,loading,error,not-found,global-error,template,default,route}.{ts,tsx}',
      'src/middleware.ts',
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
