import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

interface EslintMessage {
  ruleId: string | null;
}

const eslintBin = join(process.cwd(), 'node_modules/eslint/bin/eslint.js');

function lintSource(filePath: string, source: string): EslintMessage[] {
  const result = spawnSync(
    process.execPath,
    [eslintBin, '--stdin', '--stdin-filename', filePath, '--format', 'json'],
    {
      cwd: process.cwd(),
      input: source,
      encoding: 'utf8',
    }
  );

  if (result.error) {
    throw result.error;
  }

  if (!result.stdout.trim()) {
    throw new Error(`ESLint produced no JSON output: ${result.stderr}`);
  }

  const reports = JSON.parse(result.stdout) as Array<{ messages: EslintMessage[] }>;
  return reports[0]?.messages ?? [];
}

describe('literal hex guardrail', () => {
  it('rejects raw hex colors inside shared UI primitives', () => {
    const messages = lintSource(
      'src/components/ui/example-primitive.tsx',
      'export const LegacyPanel = () => <div className="bg-[#2563eb]" />;'
    );

    expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
  });

  it('rejects raw hex colors inside the staff login route', () => {
    const messages = lintSource(
      'src/app/login/page.tsx',
      'export const LegacyLogin = () => <main className="bg-[#f8fafc]" />;'
    );

    expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
  });

  it('rejects raw hex colors inside the tenant selection form', () => {
    const messages = lintSource(
      'src/features/auth/tenant-selection-form.tsx',
      'export const LegacyFieldError = () => <p className="text-[#dc2626]" />;'
    );

    expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
  });

  it('rejects raw hex colors inside the platform admin entry and OIDC callback surfaces', () => {
    for (const filePath of [
      'src/app/admin/login/page.tsx',
      'src/app/auth/callback/page.tsx',
      'src/features/auth/oidc-callback-client.tsx',
    ]) {
      const messages = lintSource(
        filePath,
        'export const LegacyAuthSurface = () => <main className="bg-[#f8fafc]" />;'
      );

      expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
    }
  });

  it('keeps unmigrated portal stubs green', () => {
    const messages = lintSource(
      'src/features/auth/example-portal.tsx',
      'export const LegacyPortal = () => <div className="bg-[#f8fafc]" />;'
    );

    expect(messages.filter((message) => message.ruleId === 'local/no-literal-hex')).toEqual([]);
  });

  it('rejects literal hex colors inside the @theme token bridge', () => {
    const messages = lintSource(
      'src/app/globals.css',
      ':root {\n  --nt-brand: #0e5a4f;\n}\n\n@theme inline {\n  --color-nt-brand: #0e5a4f;\n}\n'
    );

    expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
  });

  it('allows raw token values in :root when the bridge references variables', () => {
    const messages = lintSource(
      'src/app/globals.css',
      ':root {\n  --nt-brand: #0e5a4f;\n}\n\n@theme inline {\n  --color-nt-brand: var(--nt-brand);\n}\n'
    );

    expect(messages.filter((message) => message.ruleId === 'local/no-literal-hex')).toEqual([]);
  });
});
