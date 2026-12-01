import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAllRuntimeApiKeys,
  setRuntimeApiKey,
} from '../src/server/apiCredentials';
import { fetchFactorObservations } from '../src/server/screener/factorIngestion';
import { ScreenerSnapshotScheduler } from '../src/server/screener/scheduler';

const ENV_KEYS = ['3SPREAD_API_KEY', 'THREESPREAD_API_KEY'] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    snap[key] = process.env[key];
  }
  return snap;
}

function restoreEnv(snap: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    if (snap[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = snap[key];
    }
  }
}

function clearThreeSpreadEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

test('fetchFactorObservations uses runtime 3spread API key from settings', async () => {
  const savedEnv = snapshotEnv();
  const originalFetch = globalThis.fetch;
  let capturedApiKey: string | null = null;
  let fetchCalls = 0;

  try {
    clearThreeSpreadEnv();
    clearAllRuntimeApiKeys();
    setRuntimeApiKey('3SPREAD_API_KEY', 'rt_3spread_test_key_999');

    globalThis.fetch = (async (_input: any, init?: any) => {
      fetchCalls++;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedApiKey = headers.apikey ?? null;
      return new Response(JSON.stringify({ data: [], has_more: false, next_cursor: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const result = await fetchFactorObservations('fcf_margin');
    assert.equal(fetchCalls, 1);
    assert.equal(capturedApiKey, 'rt_3spread_test_key_999');
    assert.equal(result.metadata.requests_count, 1);
    assert.equal(result.metadata.retries_count, 0);
  } finally {
    globalThis.fetch = originalFetch;
    clearAllRuntimeApiKeys();
    restoreEnv(savedEnv);
  }
});

test('fetchFactorObservations stops after one request (no retries) on 401, 403, and other 4xx', async () => {
  const originalFetch = globalThis.fetch;

  try {
    for (const status of [401, 403] as const) {
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls++;
        return new Response('Unauthorized', { status });
      }) as typeof fetch;

      await assert.rejects(
        () => fetchFactorObservations('fcf_margin', { apiKey: 'invalid-test-key' }),
        (err: any) => {
          assert.equal(
            err?.message,
            `3spread API rejected the configured THREESPREAD_API_KEY (status ${status}).`
          );
          assert.equal(err?.nonRetryable, true);
          return true;
        }
      );
      assert.equal(fetchCalls, 1, `Expected exactly 1 request on HTTP ${status} with no retries`);
    }

    // Other non-retryable 4xx (e.g., 400) should also fail immediately without retrying
    let badReqCalls = 0;
    globalThis.fetch = (async () => {
      badReqCalls++;
      return new Response('Bad Request', { status: 400 });
    }) as typeof fetch;

    await assert.rejects(
      () => fetchFactorObservations('fcf_margin', { apiKey: 'test-key' }),
      (err: any) => {
        assert.equal(err?.message, '3spread API error: status 400');
        assert.equal(err?.nonRetryable, true);
        return true;
      }
    );
    assert.equal(badReqCalls, 1, 'Expected exactly 1 request on HTTP 400 with no retries');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ScreenerSnapshotScheduler skips automatic build on start() and checkAndRefresh() when 3spread key is not configured', async () => {
  const savedEnv = snapshotEnv();
  const originalWarn = console.warn;
  const warnings: string[] = [];

  const scheduler = new ScreenerSnapshotScheduler({
    maxStaleAgeMs: -1,
    minGapBetweenBuildsMs: 0,
    checkIntervalMs: 60_000,
  });

  let triggerCalls = 0;
  scheduler.triggerBuild = async () => {
    triggerCalls++;
    return true;
  };

  try {
    clearThreeSpreadEnv();
    clearAllRuntimeApiKeys();

    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((a) => String(a)).join(' '));
    };

    await scheduler.start();

    assert.equal(triggerCalls, 0, 'start() must skip triggerBuild when 3spread key is not configured');
    assert.ok(
      warnings.some((w) =>
        w.includes('Skipping automatic snapshot build: THREESPREAD_API_KEY is not configured.')
      ),
      `Expected unconfigured warning in console.warn; got: ${JSON.stringify(warnings)}`
    );

    // Ensure checkAndRefresh() also skips when STALE + canBuildNow() + key unconfigured
    (scheduler as any).cachedSnapshot = {
      metadata: {
        schema_version: '1.3.0',
        generated_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      },
      companies: [],
    };
    assert.equal(scheduler.getStatus().state, 'STALE');
    await (scheduler as any).checkAndRefresh();
    assert.equal(triggerCalls, 0, 'checkAndRefresh() must skip triggerBuild when 3spread key is not configured');
  } finally {
    scheduler.stop();
    console.warn = originalWarn;
    clearAllRuntimeApiKeys();
    restoreEnv(savedEnv);
  }
});

test('ScreenerSnapshotScheduler.triggerBuild logs auth failure with console.warn instead of console.error', async () => {
  const savedEnv = snapshotEnv();
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalError = console.error;
  const warnings: string[] = [];
  const errors: string[] = [];
  let fetchCalls = 0;

  const scheduler = new ScreenerSnapshotScheduler({
    minGapBetweenBuildsMs: 0,
  });

  try {
    clearThreeSpreadEnv();
    clearAllRuntimeApiKeys();
    setRuntimeApiKey('3SPREAD_API_KEY', 'rejected_test_key');

    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response('Unauthorized', { status: 401 });
    }) as typeof fetch;

    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((a) => String(a)).join(' '));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(' '));
    };

    const ok = await scheduler.triggerBuild({ force: true });
    assert.equal(ok, false);
    assert.equal(fetchCalls, 1, 'Expected 401 during triggerBuild to stop after 1 request');
    assert.ok(
      warnings.some((w) => w.includes('Snapshot build skipped/deferred:') && w.includes('status 401')),
      `Expected deferred warn log; got: ${JSON.stringify(warnings)}`
    );
    assert.equal(errors.length, 0, `Expected no console.error calls for 401; got: ${JSON.stringify(errors)}`);
  } finally {
    scheduler.stop();
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    console.error = originalError;
    clearAllRuntimeApiKeys();
    restoreEnv(savedEnv);
  }
});
