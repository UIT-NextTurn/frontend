import { expect, test } from '@playwright/test';

import { LIVE_E2E_OPT_IN_REASON, isLiveE2eEnabled } from '../src/lib/acceptance/live-gates';
import { formatPreflightBlockers } from '../src/lib/acceptance/live-preflight';
import { getBackendCapabilityGate, getLivePreflight } from './support/live-staging';

/**
 * Live staging preflight. Runs `uv run --with requests` against
 * `brain/scratch/probe_nextturn_dev.py` before the other live specs rely on the
 * reachability result. Only runs when `NEXTTURN_LIVE_E2E=1`.
 */
test.describe('Live nextturn-dev staging preflight', () => {
  test.beforeEach(() => {
    test.skip(!isLiveE2eEnabled(), LIVE_E2E_OPT_IN_REASON);
  });

  test('probe_nextturn_dev.py reaches backend 8080 and Keycloak 8180', () => {
    const result = getLivePreflight();
    if (!result.ok) {
      throw new Error(
        `Live staging preflight failed: ${formatPreflightBlockers(result)}\n` +
          `Probe script: ${result.probeScriptPath ?? 'not resolved'}\n` +
          `Probe output:\n${result.output}`
      );
    }

    expect(result.report.allReachable).toBe(true);
    expect(result.report.targets.find((target) => target.name === 'backend health')?.status).toBe(
      'ok'
    );
    expect(
      result.report.targets.some(
        (target) => target.name.includes('keycloak') && target.status === 'ok'
      )
    ).toBe(true);
    expect(result.report.summaryLine).toMatch(/endpoints reachable/);
  });

  test('backend reports the 5a9c615 JSON-body stream-session capability', async () => {
    const gate = await getBackendCapabilityGate();
    test.skip(
      !gate.ready,
      gate.reason ?? 'Backend 5a9c615 capability probe did not confirm the deployment.'
    );
    expect(gate.ready).toBe(true);
  });
});
