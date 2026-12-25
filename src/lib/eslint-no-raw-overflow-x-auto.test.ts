/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const FRONTEND_ROOT = path.resolve(__dirname, '../..');

interface LintCase {
  code: string;
  filePath: string;
}

interface LintMessageSummary {
  ruleId: string | null;
  severity: number;
  message: string;
}

function runEslintBatch(cases: LintCase[]): LintMessageSummary[][] {
  const runner = `
    import { ESLint } from 'eslint';
    import path from 'node:path';

    const cwd = process.argv[1];
    const cases = JSON.parse(process.argv[2]);
    const eslint = new ESLint({ cwd });
    const output = [];
    for (const item of cases) {
      const results = await eslint.lintText(item.code, {
        filePath: path.join(cwd, item.filePath),
      });
      output.push(
        (results[0]?.messages ?? []).map((m) => ({
          ruleId: m.ruleId ?? null,
          severity: m.severity,
          message: m.message,
        }))
      );
    }
    process.stdout.write(JSON.stringify(output));
  `;

  const raw = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', runner, FRONTEND_ROOT, JSON.stringify(cases)],
    { cwd: FRONTEND_ROOT, encoding: 'utf8' }
  );

  return JSON.parse(raw) as LintMessageSummary[][];
}

describe('local/no-raw-overflow-x-auto ESLint rule', () => {
  it('flags raw overflow-x-auto on div, pre, cn(), template literals, conditionals, and responsive variants in src/features/**', () => {
    const invalidCases: LintCase[] = [
      {
        code: `export function A() { return <div className="overflow-x-auto"><table /></div>; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function B() { return <pre className="rounded p-4 overflow-x-auto">code</pre>; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function C() { return <div className={cn('rounded', 'overflow-x-auto')} />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: 'export function D({ wide }: { wide: boolean }) { return <div className={`p-2 ${wide ? "overflow-x-auto" : ""}`} />; }',
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function E({ wide }: { wide: boolean }) { return <div className={cn({ 'overflow-x-auto': wide })} />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function F() { return <div className="md:overflow-x-auto" />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function G({ wide }: { wide: boolean }) { return <div className={wide && 'overflow-x-auto'} />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function H() { return <div className={['p-2', 'overflow-x-auto'].join(' ')} />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
    ];

    const results = runEslintBatch(invalidCases);

    for (const messages of results) {
      const ruleErrors = messages.filter((m) => m.ruleId === 'local/no-raw-overflow-x-auto');
      expect(ruleErrors).toHaveLength(1);
      expect(ruleErrors[0]?.severity).toBe(2);
      expect(ruleErrors[0]?.message).toContain('ScrollableRegion');
    }
  });

  it('allows ScrollableRegion, non-overflow-x-auto classes, and allowlisted shell files', () => {
    const validCases: LintCase[] = [
      {
        code: `export function ValidRegion() { return <ScrollableRegion aria-label="Bảng" className="overflow-x-auto"><table /></ScrollableRegion>; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function ValidOverflowHidden() { return <div className="overflow-hidden overflow-y-auto" />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function ValidNonClassProp() { return <div data-note="overflow-x-auto" />; }`,
        filePath: 'src/features/tenant-admin/sample-screen.tsx',
      },
      {
        code: `export function TenantShell() { return <div className="overflow-x-auto bg-nt-paper" />; }`,
        filePath: 'src/features/tenant-admin/tenant-admin-shell.tsx',
      },
      {
        code: `export function PlatformShell() { return <div className="overflow-x-auto" />; }`,
        filePath: 'src/features/platform/platform-governance-shell.tsx',
      },
    ];

    const results = runEslintBatch(validCases);

    for (const messages of results) {
      const ruleErrors = messages.filter((m) => m.ruleId === 'local/no-raw-overflow-x-auto');
      expect(ruleErrors).toHaveLength(0);
    }
  });
});
