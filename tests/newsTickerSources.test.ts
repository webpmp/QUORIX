import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENABLED_NEWS_SOURCES,
  filterRotationCandidates,
  filterTickerNewsByEnabledSources,
  formatNewsdataRateLimitMessage,
  getEnabledTickerSources,
  getTickerEmptyStateMessage,
  isTickerSourceConfigured,
  parseNewsdataRateLimit,
  toggleTickerSource,
  type ConfiguredNewsSources,
} from '../src/utils/newsTickerTransition.ts';

test('DEFAULT_ENABLED_NEWS_SOURCES enables all sources initially', () => {
  assert.deepEqual(DEFAULT_ENABLED_NEWS_SOURCES, {
    nyt: true,
    news: true,
    newsdata: true,
    yahoo: true,
  });
});

test('isTickerSourceConfigured respects configured API keys and always allows yahoo', () => {
  const configured: ConfiguredNewsSources = {
    nyt: true,
    news: false,
    newsdata: true,
  };

  assert.equal(isTickerSourceConfigured('nyt', configured), true);
  assert.equal(isTickerSourceConfigured('news', configured), false);
  assert.equal(isTickerSourceConfigured('newsdata', configured), true);
  assert.equal(isTickerSourceConfigured('yahoo', configured), true);
});

test('toggleTickerSource toggles only the target source independently', () => {
  const afterDisableNyt = toggleTickerSource(DEFAULT_ENABLED_NEWS_SOURCES, 'nyt');
  assert.deepEqual(afterDisableNyt, {
    nyt: false,
    news: true,
    newsdata: true,
    yahoo: true,
  });

  const afterDisableYahoo = toggleTickerSource(afterDisableNyt, 'yahoo');
  assert.deepEqual(afterDisableYahoo, {
    nyt: false,
    news: true,
    newsdata: true,
    yahoo: false,
  });

  const afterReenableNyt = toggleTickerSource(afterDisableYahoo, 'nyt');
  assert.deepEqual(afterReenableNyt, {
    nyt: true,
    news: true,
    newsdata: true,
    yahoo: false,
  });
});

test('getEnabledTickerSources excludes disabled and unconfigured sources', () => {
  const configured: ConfiguredNewsSources = {
    nyt: true,
    news: false,
    newsdata: true,
  };

  assert.deepEqual(
    getEnabledTickerSources(DEFAULT_ENABLED_NEWS_SOURCES, configured),
    ['nyt', 'newsdata', 'yahoo']
  );

  const withoutNyt = toggleTickerSource(DEFAULT_ENABLED_NEWS_SOURCES, 'nyt');
  assert.deepEqual(
    getEnabledTickerSources(withoutNyt, configured),
    ['newsdata', 'yahoo']
  );

  const noneEnabled = {
    nyt: false,
    news: false,
    newsdata: false,
    yahoo: false,
  };
  assert.deepEqual(getEnabledTickerSources(noneEnabled, configured), []);
});

test('filterTickerNewsByEnabledSources removes headlines from disabled sources', () => {
  const items = [
    { title: 'NYT Story', source: 'New York Times', url: 'https://nytimes.com/1' },
    { title: 'YF Story', source: 'Yahoo Finance', url: 'https://finance.yahoo.com/1' },
    { title: 'NewsAPI Story', source: 'NewsAPI', url: 'https://newsapi.org/1' },
    { title: 'Newsdata Story', source: 'Newsdata.io', url: 'https://newsdata.io/1' },
  ];

  const withoutYahoo = toggleTickerSource(DEFAULT_ENABLED_NEWS_SOURCES, 'yahoo');
  const filtered = filterTickerNewsByEnabledSources(items as any, withoutYahoo);
  assert.deepEqual(
    filtered.map((item) => item.source),
    ['New York Times', 'NewsAPI', 'Newsdata.io']
  );

  const onlyNyt = {
    nyt: true,
    news: false,
    newsdata: false,
    yahoo: false,
  };
  assert.deepEqual(
    filterTickerNewsByEnabledSources(items as any, onlyNyt).map((item) => item.source),
    ['New York Times']
  );
});

test('filterRotationCandidates enforces requested sources and never falls back to disabled sources', () => {
  const allConfigured = ['nyt', 'newsdata', 'yahoo'] as const;

  assert.deepEqual(filterRotationCandidates(allConfigured, undefined), [
    'nyt',
    'newsdata',
    'yahoo',
  ]);
  assert.deepEqual(filterRotationCandidates(allConfigured, 'nyt'), ['nyt']);
  assert.deepEqual(filterRotationCandidates(allConfigured, 'nyt,newsdata'), [
    'nyt',
    'newsdata',
  ]);
  // Requesting an unconfigured source ('news') does not include it
  assert.deepEqual(filterRotationCandidates(allConfigured, 'nyt,news'), ['nyt']);
  // Empty sources list returns [] and never falls back to yahoo or other sources
  assert.deepEqual(filterRotationCandidates(allConfigured, ''), []);
});

test('parseNewsdataRateLimit extracts reset time from Retry-After and classifies quota vs rate', () => {
  const nowMs = Date.UTC(2026, 11, 1, 17, 0, 0);
  const headersWithRetryAfter = new Headers({ 'Retry-After': '900' });
  const quotaResult = parseNewsdataRateLimit(
    429,
    headersWithRetryAfter,
    { status: 'error', results: { message: 'Daily quota exceeded' } },
    nowMs
  );
  assert.equal(quotaResult.isRateLimited, true);
  assert.equal(quotaResult.limitType, 'quota');
  assert.equal(quotaResult.resetAtMs, nowMs + 900 * 1000);

  const headersWithoutReset = new Headers();
  const rateResult = parseNewsdataRateLimit(
    429,
    headersWithoutReset,
    { status: 'error', results: { message: 'Too many requests, rate limit hit' } },
    nowMs
  );
  assert.equal(rateResult.isRateLimited, true);
  assert.equal(rateResult.limitType, 'rate');
  assert.equal(rateResult.resetAtMs, null);

  assert.deepEqual(parseNewsdataRateLimit(200, headersWithoutReset, null, nowMs), {
    isRateLimited: false,
    resetAtMs: null,
    limitType: 'unknown',
  });
});

test('formatNewsdataRateLimitMessage formats local reset time or fallback when unavailable', () => {
  const nowMs = Date.UTC(2026, 11, 1, 17, 0, 0);
  const resetAtMs = nowMs + 15 * 60 * 1000;

  const msgWithReset = formatNewsdataRateLimitMessage(
    { resetAtMs, limitType: 'quota' },
    nowMs
  );
  assert.match(msgWithReset, /^NEWSDATA\.IO HEADLINE LIMIT REACHED\. TRY AGAIN AT .+\.$/);

  const msgWithoutReset = formatNewsdataRateLimitMessage(
    { resetAtMs: null, limitType: 'unknown' },
    nowMs
  );
  assert.equal(
    msgWithoutReset,
    'NEWSDATA.IO USAGE LIMIT REACHED. RESET TIME UNAVAILABLE.'
  );
});

test('getTickerEmptyStateMessage enforces message priority', () => {
  const configured: ConfiguredNewsSources = {
    nyt: true,
    news: true,
    newsdata: true,
  };
  const allDisabled = {
    nyt: false,
    news: false,
    newsdata: false,
    yahoo: false,
  };
  const onlyNewsdata = {
    nyt: false,
    news: false,
    newsdata: true,
    yahoo: false,
  };

  // 1. All sources disabled takes priority even if rate-limit error exists
  assert.deepEqual(
    getTickerEmptyStateMessage({
      loading: false,
      enabledSources: allDisabled,
      configuredSources: configured,
      sourceErrors: { newsdata: { code: 'rate_limit', resetAtMs: null } },
    }),
    {
      message: 'CLICK A NEWS SOURCE TO SEE LATEST HEADLINES.',
      isAllDisabled: true,
    }
  );

  // 2. Rate-limited enabled source takes priority over generic API-key warning
  assert.deepEqual(
    getTickerEmptyStateMessage({
      loading: false,
      enabledSources: onlyNewsdata,
      configuredSources: configured,
      sourceErrors: { newsdata: { code: 'rate_limit', resetAtMs: null } },
    }),
    {
      message: 'NEWSDATA.IO USAGE LIMIT REACHED. RESET TIME UNAVAILABLE.',
      isAllDisabled: false,
    }
  );

  // 3. Generic fallback when no rate-limit error and sources are enabled
  assert.deepEqual(
    getTickerEmptyStateMessage({
      loading: false,
      enabledSources: onlyNewsdata,
      configuredSources: configured,
    }),
    {
      message: 'NO LIVE NEWS HEADLINES AVAILABLE — CHECK NEWS API KEYS IN SETT.',
      isAllDisabled: false,
    }
  );
});
