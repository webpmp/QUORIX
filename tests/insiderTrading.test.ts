import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  classifyInsiderTransaction,
  formatInsiderPrice,
  formatInsiderShares,
  formatInsiderValue,
  mergeInsiderTransactionsWithFilings,
  sanitizeSecSourceUrl,
  isInsiderTradingEligible,
} from '../src/utils/insiderTrading';
import { InsiderTradingPanel } from '../src/components/InsiderTradingPanel';
import type { InsiderTradingResponse } from '../src/types';
import {
  getInsiderTradingByTicker,
  sanitizeInsiderTickerInput,
  clearThreeSpreadCache,
  ThreeSpreadError,
} from '../src/server/threeSpreadService';
import { app } from '../server';

describe('Insider Trading Utilities', () => {
  it('classifies documented SEC Form 4 transaction codes without guessing unknown codes', () => {
    assert.deepEqual(classifyInsiderTransaction('P', 'A'), {
      code: 'P',
      label: 'Purchase',
      category: 'purchase',
    });
    assert.deepEqual(classifyInsiderTransaction('S', 'D'), {
      code: 'S',
      label: 'Sale',
      category: 'sale',
    });
    assert.deepEqual(classifyInsiderTransaction('A', 'A'), {
      code: 'A',
      label: 'Grant / Award',
      category: 'grant',
    });
    assert.deepEqual(classifyInsiderTransaction('M', 'A'), {
      code: 'M',
      label: 'Option Exercise',
      category: 'exercise',
    });
    assert.deepEqual(classifyInsiderTransaction('F', 'D'), {
      code: 'F',
      label: 'Tax Withholding',
      category: 'tax',
    });
    assert.deepEqual(classifyInsiderTransaction('G', 'D'), {
      code: 'G',
      label: 'Gift',
      category: 'gift',
    });
    assert.deepEqual(classifyInsiderTransaction('Q', null), {
      code: 'Q',
      label: 'Code Q',
      category: 'other',
    });
  });

  it('sanitizes API-provided SEC source_url values and rejects unsafe schemes', () => {
    const valid =
      'https://www.sec.gov/Archives/edgar/data/320193/000112760224031337/0001127602-24-031337-index.htm';
    assert.equal(sanitizeSecSourceUrl(valid), valid);
    assert.equal(sanitizeSecSourceUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeSecSourceUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeSecSourceUrl(''), null);
    assert.equal(sanitizeSecSourceUrl(null), null);
  });

  it('joins /v1/insiders/transactions rows with /v1/insiders filings by filing_id and sorts newest first', () => {
    const filings = [
      {
        filing_id: '0000320193_0001127602-24-031337',
        form_type: '4',
        period_of_report: '2024-03-15',
        accepted_time: '2024-03-17T16:30:00',
        filer_name: 'Cook Timothy D.',
        issuer_name: 'Apple Inc.',
        accession_num: '0001127602-24-031337',
        source_url:
          'https://www.sec.gov/Archives/edgar/data/320193/000112760224031337/0001127602-24-031337-index.htm',
      },
      {
        filing_id: '0000320193_0001127602-24-039999',
        form_type: '4',
        period_of_report: '2024-05-02',
        accepted_time: '2024-05-03T18:05:00',
        filer_name: 'Maestri Luca',
        issuer_name: 'Apple Inc.',
        accession_num: '0001127602-24-039999',
        source_url:
          'https://www.sec.gov/Archives/edgar/data/320193/000112760224039999/0001127602-24-039999-index.htm',
      },
    ];

    const transactions = [
      {
        transaction_kind: 'nonderiv',
        filing_id: '0000320193_0001127602-24-031337',
        record_index: 0,
        security_title: 'Common Stock',
        transaction_date: '2024-03-15',
        transaction_code: 'S',
        transaction_acquired_disposed_code: 'D',
        transaction_shares: '12000',
        transaction_price_per_share: '172.50',
        transaction_total_value: '2070000.00',
        filer_name: 'Cook Timothy D.',
      },
      {
        transaction_kind: 'nonderiv',
        filing_id: '0000320193_0001127602-24-039999',
        record_index: 0,
        security_title: 'Common Stock',
        transaction_date: '2024-05-02',
        transaction_code: 'P',
        transaction_acquired_disposed_code: 'A',
        transaction_shares: '5000',
        transaction_price_per_share: '180.00',
        transaction_total_value: '900000.00',
        filer_name: 'Maestri Luca',
      },
    ];

    const merged = mergeInsiderTransactionsWithFilings(transactions, filings);
    assert.equal(merged.dataMode, 'transactions');
    assert.equal(merged.issuerName, 'Apple Inc.');
    assert.equal(merged.records.length, 2);
    // Newest transaction date first
    assert.equal(merged.records[0].insiderName, 'Maestri Luca');
    assert.equal(merged.records[0].transactionCategory, 'purchase');
    assert.equal(merged.records[0].formType, '4');
    assert.equal(
      merged.records[0].sourceUrl,
      'https://www.sec.gov/Archives/edgar/data/320193/000112760224039999/0001127602-24-039999-index.htm'
    );
    assert.equal(merged.records[1].insiderName, 'Cook Timothy D.');
    assert.equal(merged.records[1].transactionCategory, 'sale');
    assert.equal(formatInsiderShares(merged.records[1].shares), '12,000');
    assert.equal(formatInsiderPrice(merged.records[1].price), '$172.50');
    assert.equal(formatInsiderValue(merged.records[1].totalValue), '$2.07M');
  });

  it('deduplicates dual-CIK EDGAR copies sharing the same accession number and record_index', () => {
    const filings = [
      {
        filing_id: '1780525_0001140361-26-044952',
        form_type: '4',
        accepted_time: '2026-11-18T18:30:00',
        accession_num: '0001140361-26-044952',
        source_url: 'https://www.sec.gov/Archives/edgar/data/1780525/000114036126044952/0001140361-26-044952-index.htm',
      },
    ];
    const transactions = [
      {
        filing_id: '1780525_0001140361-26-044952',
        record_index: 0,
        transaction_date: '2026-11-17',
        transaction_code: 'S',
        transaction_shares: '2398',
        transaction_price_per_share: '352.77',
        filer_name: 'Newstead Jennifer',
      },
      {
        filing_id: '320193_0001140361-26-044952',
        record_index: 0,
        transaction_date: '2026-11-17',
        transaction_code: 'S',
        transaction_shares: '2398',
        transaction_price_per_share: '352.77',
        filer_name: 'Newstead Jennifer',
      },
      {
        filing_id: '1780525_0001140361-26-044952',
        record_index: 1,
        transaction_date: '2026-11-17',
        transaction_code: 'G',
        transaction_shares: '500',
        transaction_price_per_share: '0',
        filer_name: 'Newstead Jennifer',
      },
    ];
    const merged = mergeInsiderTransactionsWithFilings(transactions, filings);
    assert.equal(merged.records.length, 2);
    assert.equal(merged.records[0].recordIndex, 0);
    assert.equal(merged.records[1].recordIndex, 1);
  });

  it('falls back cleanly to filing-summary records when no transaction rows are present', () => {
    const merged = mergeInsiderTransactionsWithFilings([], [
      {
        filing_id: '0001750001_0001750001-24-009912',
        form_type: '3',
        period_of_report: '2024-03-15',
        accepted_time: '2024-03-17T16:30:00',
        filer_name: 'Jane Doe',
        issuer_name: 'Nova Robotics Inc.',
        accession_num: '0001750001-24-009912',
        source_url:
          'https://www.sec.gov/Archives/edgar/data/1750001/000175000124009912/0001750001-24-009912-index.htm',
      },
    ]);
    assert.equal(merged.dataMode, 'filings');
    assert.equal(merged.records.length, 1);
    assert.equal(merged.records[0].transactionLabel, 'Form 3 Filing');
    assert.equal(merged.records[0].shares, null);
  });
});

describe('InsiderTradingPanel SSR States', () => {
  let prevThreeSpreadKey: string | undefined;
  before(() => {
    prevThreeSpreadKey = process.env.THREESPREAD_API_KEY;
    process.env.THREESPREAD_API_KEY = 'test-3spread-key';
  });
  after(() => {
    if (prevThreeSpreadKey === undefined) delete process.env.THREESPREAD_API_KEY;
    else process.env.THREESPREAD_API_KEY = prevThreeSpreadKey;
  });
  it('renders populated insider trading table with clickable SEC source_url links opening in new tab', () => {
    const payload: InsiderTradingResponse = {
      success: true,
      provider: '3spread',
      ticker: 'AAPL',
      issuerName: 'Apple Inc.',
      limit: 20,
      offset: 0,
      hasMore: true,
      windowStart: '2024-11-22',
      windowEnd: '2026-11-22',
      dataMode: 'transactions',
      fetchedAt: '2026-11-22T12:00:00.000Z',
      records: [
        {
          id: 'f1:0',
          filingId: 'f1',
          recordIndex: 0,
          date: '2026-10-02',
          filingDate: '2026-10-03',
          insiderName: 'Cook Timothy D.',
          transactionCode: 'S',
          transactionLabel: 'Sale',
          transactionCategory: 'sale',
          acquiredDisposed: 'D',
          securityTitle: 'Common Stock',
          shares: 12000,
          price: 172.5,
          totalValue: 2070000,
          sharesFollowing: 248500,
          directOrIndirect: 'D',
          formType: '4',
          accessionNum: '0001127602-26-031337',
          sourceUrl:
            'https://www.sec.gov/Archives/edgar/data/320193/000112760226031337/0001127602-26-031337-index.htm',
          isAmendment: false,
        },
        {
          id: 'f2:0',
          filingId: 'f2',
          recordIndex: 0,
          date: '2026-09-15',
          filingDate: '2026-09-16',
          insiderName: 'Arthur D. Levinson',
          transactionCode: 'P',
          transactionLabel: 'Purchase',
          transactionCategory: 'purchase',
          acquiredDisposed: 'A',
          securityTitle: 'Common Stock',
          shares: 5000,
          price: 180,
          totalValue: 900000,
          sharesFollowing: 4500000,
          directOrIndirect: 'D',
          formType: '4',
          accessionNum: '0001127602-26-021111',
          sourceUrl: null,
          isAmendment: false,
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'AAPL',
        initialResponse: payload,
        disableAutoFetch: true,
      })
    );

    assert.ok(html.includes('INSIDER TRADING'));
    assert.ok(html.includes('Cook Timothy D.'));
    assert.ok(html.includes('Arthur D. Levinson'));
    assert.ok(html.includes('$2.07M'));
    assert.ok(html.includes('target="_blank"'));
    assert.ok(html.includes('rel="noopener noreferrer"'));
    assert.ok(
      html.includes(
        'https://www.sec.gov/Archives/edgar/data/320193/000112760226031337/0001127602-26-031337-index.htm'
      )
    );
    assert.ok(html.includes('NEXT'));
  });

  it('renders exact empty-state message when ticker has no insider trading records', () => {
    const emptyPayload: InsiderTradingResponse = {
      success: true,
      provider: '3spread',
      ticker: 'BTC',
      issuerName: null,
      records: [],
      limit: 20,
      offset: 0,
      hasMore: false,
      windowStart: '2024-11-22',
      windowEnd: '2026-11-22',
      dataMode: 'transactions',
      fetchedAt: '2026-11-22T12:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'BTC',
        initialResponse: emptyPayload,
        disableAutoFetch: true,
      })
    );
    assert.ok(html.includes('NO INSIDER TRADING RECORDS'));
  });

  it('renders loading, missing-key, and API error states cleanly without leaking secrets', () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'NVDA',
        initialLoading: true,
        disableAutoFetch: true,
      })
    );
    assert.ok(loadingHtml.includes('RETRIEVING INSIDER TRADING RECORDS FOR NVDA'));

    const missingKeyHtml = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'NVDA',
        initialResponse: {
          success: false,
          provider: '3spread',
          requiresKey: true,
          ticker: 'NVDA',
          issuerName: null,
          records: [],
          limit: 20,
          offset: 0,
          hasMore: false,
          windowStart: null,
          windowEnd: null,
          dataMode: 'transactions',
          fetchedAt: null,
          error: 'THREESPREAD_API_KEY required',
        },
        disableAutoFetch: true,
      })
    );
    assert.ok(missingKeyHtml.includes('3spread API Configuration Required'));
    assert.ok(missingKeyHtml.includes('THREESPREAD_API_KEY'));

    const errorHtml = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'NVDA',
        initialResponse: {
          success: false,
          provider: '3spread',
          ticker: 'NVDA',
          issuerName: null,
          records: [],
          limit: 20,
          offset: 0,
          hasMore: false,
          windowStart: null,
          windowEnd: null,
          dataMode: 'transactions',
          fetchedAt: null,
          error: '3spread API rate limit reached. Please wait a moment and retry.',
        },
        disableAutoFetch: true,
      })
    );
    assert.ok(errorHtml.includes('3spread API rate limit reached'));
  });

  it('never displays stale records from a previously selected ticker', () => {
    const aaplPayload: InsiderTradingResponse = {
      success: true,
      provider: '3spread',
      ticker: 'AAPL',
      issuerName: 'Apple Inc.',
      records: [
        {
          id: 'f1:0',
          filingId: 'f1',
          recordIndex: 0,
          date: '2026-10-02',
          filingDate: '2026-10-03',
          insiderName: 'Cook Timothy D.',
          transactionCode: 'S',
          transactionLabel: 'Sale',
          transactionCategory: 'sale',
          acquiredDisposed: 'D',
          securityTitle: 'Common Stock',
          shares: 12000,
          price: 172.5,
          totalValue: 2070000,
          sharesFollowing: 248500,
          directOrIndirect: 'D',
          formType: '4',
          accessionNum: '0001127602-26-031337',
          sourceUrl: null,
          isAmendment: false,
        },
      ],
      limit: 20,
      offset: 0,
      hasMore: false,
      windowStart: '2024-11-22',
      windowEnd: '2026-11-22',
      dataMode: 'transactions',
      fetchedAt: '2026-11-22T12:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'MSFT',
        initialResponse: aaplPayload,
        disableAutoFetch: true,
      })
    );
    assert.ok(!html.includes('Cook Timothy D.'));
    assert.ok(html.includes('NO INSIDER TRADING RECORDS'));
  });

  it('sanitizeInsiderTickerInput normalizes tickers and converts dot classes to hyphens', () => {
    assert.equal(sanitizeInsiderTickerInput('aapl'), 'AAPL');
    assert.equal(sanitizeInsiderTickerInput('  brk.b  '), 'BRK-B');
    assert.equal(sanitizeInsiderTickerInput('bf.b'), 'BF-B');
    assert.equal(sanitizeInsiderTickerInput('brk-b'), 'BRK-B');
    assert.equal(sanitizeInsiderTickerInput('1ABC'), ''); // must start with letter
    assert.equal(sanitizeInsiderTickerInput('INVALID$TICKER'), ''); // rejected because $ is invalid character
    assert.equal(sanitizeInsiderTickerInput(''), '');
    assert.equal(sanitizeInsiderTickerInput(null), '');
  });

  it('retrieves insider transactions successfully using mocked provider responses', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: any) => {
        const urlStr = String(input?.url || input);
        if (urlStr.includes('/v1/insiders/transactions')) {
          return new Response(
            JSON.stringify({
              page: 1,
              page_size: 20,
              has_more: false,
              data: [
                {
                  filing_id: 'filing_001',
                  record_index: 0,
                  transaction_date: '2026-11-20',
                  transaction_code: 'P',
                  transaction_acquired_disposed_code: 'A',
                  transaction_shares: '5000',
                  transaction_price_per_share: '150.00',
                  transaction_total_value: '750000.00',
                  security_title: 'Common Stock',
                  filer_name: 'Jane Doe',
                  issuer_trading_symbol: 'AAPL',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (urlStr.includes('/v1/insiders?')) {
          return new Response(
            JSON.stringify({
              returned: 1,
              limit: 100,
              has_more: false,
              data: [
                {
                  filing_id: 'filing_001',
                  form_type: '4',
                  accepted_time: '2026-11-20T18:00:00',
                  filer_name: 'Jane Doe',
                  issuer_name: 'Apple Inc.',
                  accession_num: '0000320193-26-000001',
                  source_url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000001-index.htm',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        throw new Error('Unexpected URL: ' + urlStr);
      }) as any;

      const result = await getInsiderTradingByTicker({ ticker: 'AAPL', force: true });
      assert.equal(result.success, true);
      assert.equal(result.ticker, 'AAPL');
      assert.equal(result.issuerName, 'Apple Inc.');
      assert.equal(result.records.length, 1);
      assert.equal(result.records[0].insiderName, 'Jane Doe');
      assert.equal(result.records[0].shares, 5000);
      assert.equal(result.records[0].price, 150);
      assert.equal(result.records[0].totalValue, 750000);
      assert.equal(result.dataMode, 'transactions');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles empty results as a valid success response rather than failure', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: any) => {
        const urlStr = String(input?.url || input);
        if (urlStr.includes('/v1/insiders/transactions')) {
          return new Response(
            JSON.stringify({
              page: 1,
              page_size: 20,
              has_more: false,
              data: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (urlStr.includes('/v1/insiders?')) {
          return new Response(
            JSON.stringify({
              returned: 0,
              limit: 100,
              has_more: false,
              data: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        throw new Error('Unexpected URL: ' + urlStr);
      }) as any;

      const result = await getInsiderTradingByTicker({ ticker: 'EMPTY', force: true });
      assert.equal(result.success, true);
      assert.equal(result.records.length, 0);
      assert.equal(result.ticker, 'EMPTY');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles 422 provider response gracefully as an empty record set', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: any) => {
        return new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request validation failed with 1 error(s)',
            },
          }),
          { status: 422, headers: { 'content-type': 'application/json' } }
        );
      }) as any;

      const result = await getInsiderTradingByTicker({ ticker: 'UNKNOWNXYZ', force: true });
      assert.equal(result.success, true);
      assert.equal(result.records.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles 401 authentication failure and surfaces provider error code', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({
            error: {
              code: 'HTTP_401',
              message: 'Missing or invalid credentials',
            },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        );
      }) as any;

      await assert.rejects(
        async () => {
          await getInsiderTradingByTicker({ ticker: 'AAPL', force: true });
        },
        (err: any) => {
          assert.ok(err instanceof ThreeSpreadError);
          assert.equal(err.status, 401);
          assert.equal(err.requiresKey, true);
          assert.equal(err.providerCode, 'HTTP_401');
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles 429 rate limit response correctly', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({
            error: {
              code: 'RATE_LIMIT',
              message: 'Too many requests',
            },
          }),
          { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } }
        );
      }) as any;

      await assert.rejects(
        async () => {
          await getInsiderTradingByTicker({ ticker: 'AAPL', force: true });
        },
        (err: any) => {
          assert.ok(err instanceof ThreeSpreadError);
          assert.equal(err.status, 429);
          assert.equal(err.rateLimited, true);
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects invalid ticker input before calling provider', async () => {
    await assert.rejects(
      async () => {
        await getInsiderTradingByTicker({ ticker: '12345', force: true });
      },
      (err: any) => {
        assert.ok(err instanceof ThreeSpreadError);
        assert.equal(err.status, 400);
        assert.equal(err.providerCode, 'INVALID_TICKER');
        return true;
      }
    );
  });

  it('handles network connectivity failure', async () => {
    clearThreeSpreadCache();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        throw new TypeError('fetch failed');
      }) as any;

      await assert.rejects(
        async () => {
          await getInsiderTradingByTicker({ ticker: 'AAPL', force: true });
        },
        (err: any) => {
          assert.ok(err instanceof ThreeSpreadError);
          assert.equal(err.status, 502);
          assert.match(err.message, /Unable to reach 3spread API/);
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('Express route GET /api/insiders returns diagnostic error and redacts secrets', async () => {
    clearThreeSpreadCache();
    const server = app.listen(0);
    const port = (server.address() as any).port;
    const originalFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async (input: any, init?: any) => {
        const urlStr = String(input?.url || input);
        if (urlStr.includes('localhost:') || urlStr.includes('127.0.0.1:')) {
          return originalFetch(input, init);
        }
        // Return a mock 401 with a secret-like token embedded
        return new Response(
          JSON.stringify({
            error: {
              code: 'UNAUTHORIZED_ACCESS',
              message: 'Invalid key sk_live_secret1234567890abcdef',
            },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        );
      }) as any;

      const res = await originalFetch(`http://localhost:${port}/api/insiders?ticker=AAPL&force=true`);
      assert.equal(res.status, 401);
      const json = await res.json();
      assert.equal(json.success, false);
      assert.equal(json.provider, '3spread');
      assert.equal(json.requiresKey, true);
      // Ensure the secret is never exposed in user-facing json response
      assert.doesNotMatch(JSON.stringify(json), /sk_live_secret/);
    } finally {
      globalThis.fetch = originalFetch;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('isInsiderTradingEligible', () => {
  it('marks individual publicly traded company stocks as eligible', () => {
    assert.equal(isInsiderTradingEligible('AAPL', 'EQUITY'), true);
    assert.equal(isInsiderTradingEligible('BRK.B', 'EQUITY'), true);
  });

  it('marks market indices as ineligible', () => {
    assert.equal(isInsiderTradingEligible('IXIC', 'INDEX'), false);
    assert.equal(isInsiderTradingEligible('SPX', 'INDEX'), false);
    assert.equal(isInsiderTradingEligible('DJI', 'INDEX'), false);
    assert.equal(isInsiderTradingEligible('IXIC', null), false);
    assert.equal(isInsiderTradingEligible('SPX', 'UNKNOWN'), false);
    assert.equal(isInsiderTradingEligible('^GSPC', null), false);
  });

  it('marks ETFs and mutual funds as ineligible', () => {
    assert.equal(isInsiderTradingEligible('SPY', 'ETF'), false);
    assert.equal(isInsiderTradingEligible('QQQ', 'ETF'), false);
    assert.equal(isInsiderTradingEligible('VFIAX', 'MUTUALFUND'), false);
    assert.equal(isInsiderTradingEligible('FXAIX', 'MUTUALFUND'), false);
  });

  it('does not flash section into view while metadata is pending (null/undefined)', () => {
    assert.equal(isInsiderTradingEligible('SPY', null), false);
    assert.equal(isInsiderTradingEligible('AAPL', null), false);
    assert.equal(isInsiderTradingEligible('AAPL', undefined), false);
  });

  it('keeps eligible stocks eligible when metadata API fails (UNKNOWN)', () => {
    assert.equal(isInsiderTradingEligible('AAPL', 'UNKNOWN'), true);
    assert.equal(isInsiderTradingEligible('IXIC', 'UNKNOWN'), false);
  });
});
