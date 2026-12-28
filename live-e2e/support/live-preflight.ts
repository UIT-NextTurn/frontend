import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import { LIVE_STAGING_HOST } from './live-gates';

/** Relative path from the repository root to the read-only live probe script. */
export const LIVE_PROBE_RELATIVE_PATH = join('brain', 'scratch', 'probe_nextturn_dev.py');

/** Environment override for the probe script when the workspace layout differs. */
export const PROBE_SCRIPT_ENV = 'NEXTTURN_PROBE_SCRIPT';

const PROBE_COMMAND = 'uv';
const PROBE_ARGS_PREFIX = ['run', '--with', 'requests'] as const;
const DEFAULT_PROBE_TIMEOUT_MS = 60_000;

export interface ProbeTargetResult {
  name: string;
  status: 'ok' | 'fail';
  httpStatus?: number;
  bodyBytes?: number;
  detail?: string;
}

export interface ProbeReport {
  targets: ProbeTargetResult[];
  summaryLine: string | null;
  allReachable: boolean;
}

function isHealthyHttpStatus(status: number | undefined): boolean {
  return status !== undefined && status >= 200 && status < 300;
}

function isTargetHealthy(target: ProbeTargetResult | undefined): boolean {
  return target !== undefined && target.status === 'ok' && isHealthyHttpStatus(target.httpStatus);
}

/**
 * Parses the line-oriented output of `brain/scratch/probe_nextturn_dev.py` into
 * structured target reachability results.
 */
export function parseProbeOutput(output: string): ProbeReport {
  const targets: ProbeTargetResult[] = [];
  let summaryLine: string | null = null;
  let currentFailure: ProbeTargetResult | null = null;

  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const okMatch = /^OK\s+(.+?)\s+->\s+HTTP\s+(\d+)\s+\((\d+)\s+bytes\)$/.exec(trimmed);
    if (okMatch?.[1] && okMatch[2] && okMatch[3]) {
      const httpStatus = Number(okMatch[2]);
      const healthy = isHealthyHttpStatus(httpStatus);
      targets.push({
        name: okMatch[1],
        status: healthy ? 'ok' : 'fail',
        httpStatus,
        bodyBytes: Number(okMatch[3]),
        ...(healthy ? {} : { detail: `HTTP ${httpStatus}` }),
      });
      currentFailure = null;
      continue;
    }

    const failMatch = /^FAIL\s+(.+?)$/.exec(trimmed);
    if (failMatch?.[1]) {
      const failure: ProbeTargetResult = { name: failMatch[1], status: 'fail' };
      targets.push(failure);
      currentFailure = failure;
      continue;
    }

    const summaryMatch = /^summary:\s*(.+?)$/.exec(trimmed);
    if (summaryMatch?.[1]) {
      summaryLine = summaryMatch[1];
      continue;
    }

    if (currentFailure && /^\s/.test(rawLine)) {
      const errorMatch = /^error:\s*(.+?)$/.exec(trimmed);
      if (errorMatch?.[1]) {
        currentFailure.detail = errorMatch[1];
      }
    }
  }

  return {
    targets,
    summaryLine,
    allReachable: targets.length > 0 && targets.every(isTargetHealthy),
  };
}

function formatTargetFailure(target: ProbeTargetResult): string {
  if (target.detail) {
    return target.detail;
  }
  if (target.httpStatus !== undefined && !isHealthyHttpStatus(target.httpStatus)) {
    return `HTTP ${target.httpStatus}`;
  }
  return '';
}

/**
 * Produces explicit blocker diagnostics for unreachable backend (8080) or
 * Keycloak (8180) endpoints from the parsed probe report.
 */
export function describePreflightBlockers(report: ProbeReport): string[] {
  const blockers: string[] = [];
  if (report.targets.length === 0) {
    blockers.push(
      `Preflight probe produced no target results for ${LIVE_STAGING_HOST}:8080 or Keycloak :8180.`
    );
    return blockers;
  }

  const backendTarget = report.targets.find((target) => target.name === 'backend health');
  if (!isTargetHealthy(backendTarget)) {
    const reason = backendTarget ? formatTargetFailure(backendTarget) : '';
    const detail = reason ? `: ${reason}` : '';
    blockers.push(
      `Backend ${LIVE_STAGING_HOST}:8080 is unreachable (backend health failed${detail}).`
    );
  }

  const keycloakTargets = report.targets.filter((target) => target.name.includes('keycloak'));
  const keycloakHealthy = keycloakTargets.length > 0 && keycloakTargets.every(isTargetHealthy);
  if (!keycloakHealthy) {
    const failedDetails = keycloakTargets
      .filter((target) => !isTargetHealthy(target))
      .map((target) => {
        const reason = formatTargetFailure(target);
        return `${target.name}${reason ? `: ${reason}` : ''}`;
      });
    const suffix = failedDetails.length > 0 ? ` (${failedDetails.join('; ')})` : '';
    blockers.push(`Keycloak ${LIVE_STAGING_HOST}:8180 is unreachable${suffix}.`);
  }

  return blockers;
}

export interface ResolveProbeScriptOptions {
  env?: Record<string, string | undefined>;
  cwd?: string;
  exists?: (path: string) => boolean;
}

/**
 * Resolves the read-only probe script from `NEXTTURN_PROBE_SCRIPT` or by
 * walking up from the frontend directory until `brain/scratch/...` is found.
 */
export function resolveProbeScriptPath(options: ResolveProbeScriptOptions = {}): string | null {
  const env = options.env ?? process.env;
  const cwd = resolve(options.cwd ?? process.cwd());
  const exists = options.exists ?? existsSync;
  const override = env[PROBE_SCRIPT_ENV]?.trim();

  if (override) {
    const resolvedOverride = isAbsolute(override) ? resolve(override) : resolve(cwd, override);
    return exists(resolvedOverride) ? resolvedOverride : null;
  }

  let cursor = cwd;
  while (true) {
    const candidate = join(cursor, LIVE_PROBE_RELATIVE_PATH);
    if (exists(candidate)) {
      return candidate;
    }

    const parent = dirname(cursor);
    if (parent === cursor) {
      return null;
    }
    cursor = parent;
  }
}

export interface CommandExecutionOptions {
  cwd: string;
  encoding: 'utf8';
  timeout: number;
}

export type CommandExecutor = (
  command: string,
  args: readonly string[],
  options: CommandExecutionOptions
) => string;

export interface RunLivePreflightOptions extends ResolveProbeScriptOptions {
  execute?: CommandExecutor;
  timeoutMs?: number;
}

export interface LivePreflightResult {
  ok: boolean;
  probeScriptPath: string | null;
  report: ProbeReport;
  blockers: string[];
  output: string;
  errorMessage: string | null;
}

function defaultExecute(
  command: string,
  args: readonly string[],
  options: CommandExecutionOptions
): string {
  return execFileSync(command, args, options);
}

function readCommandError(error: unknown): {
  stdout: string;
  stderr: string;
  message: string;
} | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const record = error as Record<string, unknown>;
  const toText = (value: unknown): string => {
    if (typeof value === 'string') {
      return value;
    }
    if (Buffer.isBuffer(value)) {
      return value.toString('utf8');
    }
    return '';
  };

  return {
    stdout: toText(record.stdout),
    stderr: toText(record.stderr),
    message: typeof record.message === 'string' ? record.message : 'Unknown command error',
  };
}

/**
 * Runs `uv run --with requests <probe_nextturn_dev.py>` and converts the result
 * into structured reachability blockers for the live staging suite.
 */
export function runLivePreflight(options: RunLivePreflightOptions = {}): LivePreflightResult {
  const env = options.env ?? process.env;
  const cwd = resolve(options.cwd ?? process.cwd());
  const exists = options.exists ?? existsSync;
  const execute = options.execute ?? defaultExecute;
  const probeScriptPath = resolveProbeScriptPath({ env, cwd, exists });

  if (!probeScriptPath) {
    const expectedPath = join(cwd, LIVE_PROBE_RELATIVE_PATH);
    const message = `Preflight probe script not found. Set ${PROBE_SCRIPT_ENV} or place the script at ${expectedPath}.`;
    return {
      ok: false,
      probeScriptPath: null,
      report: { targets: [], summaryLine: null, allReachable: false },
      blockers: [message],
      output: '',
      errorMessage: message,
    };
  }

  let output = '';
  let errorMessage: string | null = null;
  try {
    output = execute(PROBE_COMMAND, [...PROBE_ARGS_PREFIX, probeScriptPath], {
      cwd,
      encoding: 'utf8',
      timeout: options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    });
  } catch (error) {
    const commandError = readCommandError(error);
    if (commandError) {
      output = [commandError.stdout, commandError.stderr].filter(Boolean).join('\n');
      errorMessage = commandError.message;
    } else {
      errorMessage = error instanceof Error ? error.message : String(error);
    }
  }

  const report = parseProbeOutput(output);
  const blockers = describePreflightBlockers(report);
  if (
    errorMessage !== null &&
    (report.targets.length === 0 || blockers.length === 0) &&
    !blockers.some((blocker) => blocker.includes(errorMessage))
  ) {
    blockers.push(`Preflight command failed: ${errorMessage}`);
  }

  const ok = errorMessage === null && report.allReachable && blockers.length === 0;
  return {
    ok,
    probeScriptPath,
    report,
    blockers,
    output,
    errorMessage,
  };
}

/** Joins preflight blockers plus failed target details into one skip/error message. */
export function formatPreflightBlockers(result: LivePreflightResult): string {
  const failedTargets = result.report.targets
    .filter((target) => target.status === 'fail')
    .map((target) => `${target.name}${target.detail ? ` (${target.detail})` : ''}`);
  const parts = [...result.blockers];
  if (failedTargets.length > 0) {
    parts.push(`Failed probe targets: ${failedTargets.join('; ')}.`);
  }
  return parts.length > 0
    ? parts.join(' ')
    : `Live staging preflight failed without diagnostics (summary: ${result.report.summaryLine ?? 'none'}).`;
}
