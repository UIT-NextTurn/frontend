/** @jest-environment node */

import { join, resolve } from 'node:path';

import {
  LIVE_PROBE_RELATIVE_PATH,
  PROBE_SCRIPT_ENV,
  describePreflightBlockers,
  formatPreflightBlockers,
  parseProbeOutput,
  resolveProbeScriptPath,
  runLivePreflight,
  type LivePreflightResult,
} from '../../live-e2e/support/live-preflight';

const SUCCESS_OUTPUT = [
  'Installed 5 packages in 131ms',
  'OK   backend health -> HTTP 200 (219 bytes)',
  '  body: {"status":"UP"}',
  'OK   backend openapi -> HTTP 200 (202450 bytes)',
  '  paths: 101',
  'OK   keycloak realm nextturn -> HTTP 200 (636 bytes)',
  '  realm: nextturn',
  'OK   keycloak master realm -> HTTP 200 (630 bytes)',
  'OK   keycloak well-known -> HTTP 200 (6935 bytes)',
  '',
  'summary: 5/5 endpoints reachable',
].join('\n');

const MIXED_OUTPUT = [
  'FAIL backend health',
  '  url: http://nextturn-dev.li-pomano.ts.net:8080/api/v1/health',
  '  error: ConnectionError: connection refused',
  'OK   backend openapi -> HTTP 200 (202450 bytes)',
  'FAIL keycloak realm nextturn',
  '  url: http://nextturn-dev.li-pomano.ts.net:8180/realms/nextturn',
  '  error: ConnectionError: refused',
  'FAIL keycloak well-known',
  '  url: http://nextturn-dev.li-pomano.ts.net:8180/realms/nextturn/.well-known/openid-configuration',
  '  error: Timeout: timed out',
  '',
  'summary: 1/5 endpoints reachable',
].join('\n');

const KEYCLOAK_FAIL_OUTPUT = [
  'OK   backend health -> HTTP 200 (219 bytes)',
  'FAIL keycloak realm nextturn',
  '  error: ConnectionError: refused',
  'FAIL keycloak master realm',
  '  error: ConnectionError: refused',
  '',
  'summary: 1/5 endpoints reachable',
].join('\n');

function fakePreflight(overrides: Partial<LivePreflightResult> = {}): LivePreflightResult {
  return {
    ok: true,
    probeScriptPath: 'probe.py',
    report: parseProbeOutput(SUCCESS_OUTPUT),
    blockers: [],
    output: SUCCESS_OUTPUT,
    errorMessage: null,
    ...overrides,
  };
}

describe('parseProbeOutput', () => {
  it('parses every OK target and summary line from probe output', () => {
    const report = parseProbeOutput(SUCCESS_OUTPUT);

    expect(report.allReachable).toBe(true);
    expect(report.summaryLine).toBe('5/5 endpoints reachable');
    expect(report.targets).toHaveLength(5);
    expect(report.targets[0]).toEqual({
      name: 'backend health',
      status: 'ok',
      httpStatus: 200,
      bodyBytes: 219,
    });
    expect(report.targets[4]?.name).toBe('keycloak well-known');
  });

  it('captures FAIL targets and their indented error detail lines', () => {
    const report = parseProbeOutput(MIXED_OUTPUT);

    expect(report.allReachable).toBe(false);
    expect(report.summaryLine).toBe('1/5 endpoints reachable');
    expect(report.targets).toEqual(
      expect.arrayContaining([
        {
          name: 'backend health',
          status: 'fail',
          detail: 'ConnectionError: connection refused',
        },
        {
          name: 'keycloak well-known',
          status: 'fail',
          detail: 'Timeout: timed out',
        },
      ])
    );
  });

  it('returns an unreachable empty report for empty or unrelated output', () => {
    const report = parseProbeOutput('Installed 5 packages in 131ms');
    expect(report.targets).toEqual([]);
    expect(report.summaryLine).toBeNull();
    expect(report.allReachable).toBe(false);
    expect(parseProbeOutput('').allReachable).toBe(false);
  });

  it('handles Windows CRLF line endings and blank lines', () => {
    const report = parseProbeOutput(SUCCESS_OUTPUT.replace(/\n/g, '\r\n'));
    expect(report.allReachable).toBe(true);
    expect(report.targets).toHaveLength(5);
  });
});

describe('describePreflightBlockers', () => {
  it('returns no blockers for a fully reachable probe report', () => {
    expect(describePreflightBlockers(parseProbeOutput(SUCCESS_OUTPUT))).toEqual([]);
  });

  it('reports unreachable backend 8080 and Keycloak 8180 with failed details', () => {
    const blockers = describePreflightBlockers(parseProbeOutput(MIXED_OUTPUT));

    expect(blockers).toHaveLength(2);
    expect(blockers[0]).toContain('nextturn-dev.li-pomano.ts.net:8080 is unreachable');
    expect(blockers[0]).toContain('ConnectionError: connection refused');
    expect(blockers[1]).toContain('Keycloak nextturn-dev.li-pomano.ts.net:8180 is unreachable');
    expect(blockers[1]).toContain('Timeout: timed out');
  });

  it('reports Keycloak unreachable when every Keycloak target fails', () => {
    const blockers = describePreflightBlockers(parseProbeOutput(KEYCLOAK_FAIL_OUTPUT));

    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain('Keycloak nextturn-dev.li-pomano.ts.net:8180 is unreachable');
    expect(blockers[0]).toContain('keycloak realm nextturn');
    expect(blockers[0]).toContain('ConnectionError: refused');
  });

  it('reports backend unreachable when the backend health target is missing', () => {
    const report = parseProbeOutput(
      'OK   keycloak realm nextturn -> HTTP 200 (636 bytes)\nsummary: 1/1 endpoints reachable'
    );
    const blockers = describePreflightBlockers(report);

    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain(':8080 is unreachable');
    expect(blockers[0]).toContain('(backend health failed)');
  });

  it('reports both endpoints when the probe produced no targets', () => {
    const blockers = describePreflightBlockers(parseProbeOutput(''));
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain('produced no target results');
  });

  it('treats non-2xx HTTP probe responses as unhealthy blockers', () => {
    const report = parseProbeOutput(
      [
        'OK   backend health -> HTTP 503 (42 bytes)',
        'OK   keycloak realm nextturn -> HTTP 200 (636 bytes)',
        'OK   keycloak well-known -> HTTP 502 (128 bytes)',
        'summary: 3/3 endpoints reachable',
      ].join('\n')
    );

    expect(report.allReachable).toBe(false);
    const blockers = describePreflightBlockers(report);
    expect(blockers).toHaveLength(2);
    expect(blockers[0]).toContain('backend health failed: HTTP 503');
    expect(blockers[1]).toContain('keycloak well-known: HTTP 502');
  });

  it('rejects synthetic ok targets carrying a non-2xx httpStatus', () => {
    const blockers = describePreflightBlockers({
      targets: [
        { name: 'backend health', status: 'ok', httpStatus: 404 },
        { name: 'keycloak realm nextturn', status: 'ok', httpStatus: 200 },
      ],
      summaryLine: '2/2 endpoints reachable',
      allReachable: true,
    });

    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain('backend health failed: HTTP 404');
  });
});

describe('resolveProbeScriptPath', () => {
  const base = resolve(process.cwd());
  const expectedProbe = join(base, 'brain', 'scratch', 'probe_nextturn_dev.py');

  it('walks up from a frontend worktree directory to find brain/scratch/probe_nextturn_dev.py', () => {
    const cwd = join(base, '.worktrees', 'frontend', 'trk-10-03');
    const resolved = resolveProbeScriptPath({
      cwd,
      env: {},
      exists: (candidate) => candidate === expectedProbe,
    });

    expect(resolved).toBe(expectedProbe);
  });

  it('honors an absolute NEXTTURN_PROBE_SCRIPT override when it exists', () => {
    const override = join(base, 'custom', 'probe.py');
    const resolved = resolveProbeScriptPath({
      cwd: join(base, 'frontend'),
      env: { [PROBE_SCRIPT_ENV]: override },
      exists: (candidate) => candidate === override,
    });

    expect(resolved).toBe(override);
  });

  it('resolves a relative NEXTTURN_PROBE_SCRIPT override against cwd', () => {
    const cwd = join(base, 'frontend');
    const expected = resolve(cwd, 'tools', 'probe.py');
    const resolved = resolveProbeScriptPath({
      cwd,
      env: { [PROBE_SCRIPT_ENV]: 'tools/probe.py' },
      exists: (candidate) => candidate === expected,
    });

    expect(resolved).toBe(expected);
  });

  it('returns null when the override or default script does not exist', () => {
    expect(
      resolveProbeScriptPath({
        cwd: base,
        env: { [PROBE_SCRIPT_ENV]: 'missing.py' },
        exists: () => false,
      })
    ).toBeNull();
    expect(
      resolveProbeScriptPath({
        cwd: base,
        env: {},
        exists: () => false,
      })
    ).toBeNull();
  });
});

describe('runLivePreflight', () => {
  const base = resolve(process.cwd());
  const probePath = join(base, LIVE_PROBE_RELATIVE_PATH);

  it('runs uv with requests against the resolved probe script and parses success', () => {
    const calls: Array<{ command: string; args: readonly string[]; cwd: string }> = [];
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: (candidate) => candidate === probePath,
      execute: (command, args, options) => {
        calls.push({ command, args, cwd: options.cwd });
        return SUCCESS_OUTPUT;
      },
    });

    expect(calls).toEqual([
      {
        command: 'uv',
        args: ['run', '--with', 'requests', probePath],
        cwd: base,
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.probeScriptPath).toBe(probePath);
    expect(result.blockers).toEqual([]);
    expect(result.errorMessage).toBeNull();
    expect(result.report.allReachable).toBe(true);
  });

  it('emits explicit blockers when the probe script cannot be found', () => {
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: () => false,
      execute: () => SUCCESS_OUTPUT,
    });

    expect(result.ok).toBe(false);
    expect(result.probeScriptPath).toBeNull();
    expect(result.blockers[0]).toContain('Preflight probe script not found');
    expect(result.blockers[0]).toContain(PROBE_SCRIPT_ENV);
  });

  it('captures stdout from a non-zero probe exit and reports endpoint blockers', () => {
    const execError = Object.assign(new Error('Command failed: uv run ...'), {
      stdout: MIXED_OUTPUT,
      stderr: '',
    });
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: (candidate) => candidate === probePath,
      execute: () => {
        throw execError;
      },
    });

    expect(result.ok).toBe(false);
    expect(result.output).toContain('FAIL backend health');
    expect(result.errorMessage).toContain('Command failed');
    expect(result.blockers.join(' ')).toContain(':8080 is unreachable');
    expect(result.blockers.join(' ')).toContain(':8180 is unreachable');
    expect(result.blockers.join(' ')).not.toContain('Preflight command failed');
  });

  it('reports command failures when execution throws without endpoint output', () => {
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: (candidate) => candidate === probePath,
      execute: () => {
        throw new Error('spawn uv ENOENT');
      },
    });

    expect(result.ok).toBe(false);
    expect(result.blockers.join(' ')).toContain('Preflight command failed: spawn uv ENOENT');
    expect(result.blockers.join(' ')).toContain('produced no target results');
  });

  it('reports command failures when the command exits non-zero despite reachable output', () => {
    const execError = Object.assign(new Error('exit status 1'), {
      stdout: SUCCESS_OUTPUT,
      stderr: '',
    });
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: (candidate) => candidate === probePath,
      execute: () => {
        throw execError;
      },
    });

    expect(result.ok).toBe(false);
    expect(result.report.allReachable).toBe(true);
    expect(result.blockers.join(' ')).toContain('Preflight command failed: exit status 1');
  });

  it('handles non-object thrown values in the executor', () => {
    const result = runLivePreflight({
      cwd: base,
      env: {},
      exists: (candidate) => candidate === probePath,
      execute: () => {
        throw 'unexpected';
      },
    });

    expect(result.ok).toBe(false);
    expect(result.blockers.join(' ')).toContain('Preflight command failed: unexpected');
  });
});

describe('formatPreflightBlockers', () => {
  it('joins blockers and failed target details', () => {
    const result = fakePreflight({
      ok: false,
      report: parseProbeOutput(MIXED_OUTPUT),
      blockers: describePreflightBlockers(parseProbeOutput(MIXED_OUTPUT)),
    });
    const formatted = formatPreflightBlockers(result);

    expect(formatted).toContain(':8080 is unreachable');
    expect(formatted).toContain('Failed probe targets:');
    expect(formatted).toContain('backend health');
  });

  it('falls back to a summary diagnostic when no blockers are present', () => {
    const result = fakePreflight({ ok: false, blockers: [] });
    expect(formatPreflightBlockers(result)).toContain('5/5 endpoints reachable');
  });
});
