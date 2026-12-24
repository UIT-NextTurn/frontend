import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

interface EslintMessage {
  ruleId: string | null;
}

interface EslintReport {
  messages: EslintMessage[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEslintMessage(value: unknown): value is EslintMessage {
  return isRecord(value) && (value.ruleId === null || typeof value.ruleId === 'string');
}

function isEslintReport(value: unknown): value is EslintReport {
  return isRecord(value) && Array.isArray(value.messages) && value.messages.every(isEslintMessage);
}

function parseReports(stdout: string): EslintReport[] {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed) || !parsed.every(isEslintReport)) {
    throw new Error('ESLint produced an unexpected JSON report shape.');
  }
  return parsed;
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

  const reports = parseReports(result.stdout);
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

  it('rejects raw hex colors inside auth verification and token proxy surfaces', () => {
    for (const filePath of [
      'src/features/auth/tenant-verify.schema.ts',
      'src/lib/bff/auth-token-proxy.ts',
      'src/app/api/auth/token/route.ts',
      'src/app/api/auth/tenant/verify/route.ts',
    ]) {
      const messages = lintSource(filePath, "export const legacyToken = 'bg-[#f8fafc]';");

      expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
    }
  });

  it('rejects raw hex colors inside auth portal, counter, dashboard, and API surfaces', () => {
    for (const filePath of [
      'src/features/auth/tenant-portal-shell.tsx',
      'src/features/counter/example.tsx',
      'src/features/dashboard/example.tsx',
      'src/app/api/counter/example/route.ts',
    ]) {
      const messages = lintSource(filePath, "export const legacyColor = 'bg-[#f8fafc]';");

      expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
    }
  });

  it('keeps DEFAULT_TENANT_BRANDING hex values exempt in src/lib/tenant/branding.ts', () => {
    const messages = lintSource(
      'src/lib/tenant/branding.ts',
      "export const DEFAULT_TENANT_BRANDING = { brand: '#0E5A4F', contrast: '#FFFFFF', logo: null };"
    );

    expect(messages.filter((message) => message.ruleId === 'local/no-literal-hex')).toEqual([]);
  });

  it('rejects raw hex colors inside TRK-03 Customer app, BFF, feature, and lib surfaces', () => {
    for (const filePath of [
      'src/app/[tenantSlug]/book/page.tsx',
      'src/app/api/public/[tenantSlug]/feedback/[token]/route.ts',
      'src/features/account/example-card.tsx',
      'src/features/appointments/example-card.tsx',
      'src/features/booking/example-step.tsx',
      'src/features/discovery/example-card.tsx',
      'src/features/feedback/example-form.tsx',
      'src/lib/auth/booking-contact-assertion.ts',
      'src/lib/ledger/example-ledger.ts',
      'src/lib/format/example-format.ts',
    ]) {
      const messages = lintSource(filePath, "export const legacyColor = 'bg-[#f8fafc]';");

      expect(messages.map((message) => message.ruleId)).toContain('local/no-literal-hex');
    }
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
