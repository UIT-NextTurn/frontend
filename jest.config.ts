import type { Config } from 'jest';
import nextJest from 'next/jest.js';

const createJestConfig = nextJest({
  dir: './',
});

const customJestConfig: Config = {
  testEnvironment: 'jsdom',
  testTimeout: 15_000,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // Regex discovery keeps tests visible when the checkout path contains dot segments
  // (for example .worktrees), which glob-based testMatch ignores by default.
  testRegex: ['/(src|test)/.*\\.test\\.(ts|tsx)$'],
  modulePathIgnorePatterns: ['<rootDir>/.next/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@test-support/(.*)$': '<rootDir>/test/support/$1',
  },
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts', '!src/**/*.test.{ts,tsx}'],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
};

const getNextJestConfig = createJestConfig(customJestConfig);

const ESM_TRANSFORM_PACKAGES = ['jose', 'nuqs'].join('|');

function allowEsmPackages(pattern: string): string {
  if (!pattern.includes('node_modules')) {
    return pattern;
  }
  return pattern
    .replace('(?!.pnpm)(?!(', `(?!.pnpm)(?!(${ESM_TRANSFORM_PACKAGES}|`)
    .replace('\\.pnpm[\\\\/](?!(', `\\.pnpm[\\\\/](?!(${ESM_TRANSFORM_PACKAGES}|`)
    .replace('node_modules[\\\\/](', `node_modules[\\\\/](${ESM_TRANSFORM_PACKAGES}|`);
}

export default async function jestConfig(): Promise<Config> {
  const resolved = await getNextJestConfig();
  return {
    ...resolved,
    transformIgnorePatterns: (resolved.transformIgnorePatterns ?? []).map(allowEsmPackages),
  };
}
