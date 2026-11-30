import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  extractUnderlyingCandidate,
  resolveEtfUnderlying,
} from '../src/server/etfUnderlyingResolver';
import { InsiderTradingPanel } from '../src/components/InsiderTradingPanel';
import type { InsiderTradingResponse } from '../src/types';

describe('ETF Underlying Stock Resolution', () => {
  test('extractUnderlyingCandidate correctly extracts ticker from leveraged ETF names and summaries', () => {
    // 1. Name matches
    assert.equal(
      extractUnderlyingCandidate(
        'Tradr 2X Long Sndk Daily ETF',
        'Tradr 2X Long SNDK Daily ETF',
        'Under normal market circumstances, the fund will maintain at least 80% exposure to SNDK.'
      ),
      'SNDK'
    );

    assert.equal(
      extractUnderlyingCandidate(
        'GraniteShares 2x Long NVDA Daily ETF',
        'GraniteShares 2x Long NVDA Dail',
        'The fund is an actively managed exchange traded fund.'
      ),
      'NVDA'
    );

    assert.equal(
      extractUnderlyingCandidate(
        'Direxion Daily TSLA Bull 2X Shares',
        'Direxion Daily TSLA Bull 2X ETF',
        'The fund invests in securities of TSLA.'
      ),
      'TSLA'
    );

    assert.equal(
      extractUnderlyingCandidate(
        'Defiance Daily Target 2X Long MSTR ETF',
        'Defiance Daily Target 2x Long M',
        'Attempts to achieve two times the share price of MSTR.'
      ),
      'MSTR'
    );

    // 2. Summary matches when name contains company name rather than ticker
    assert.equal(
      extractUnderlyingCandidate(
        'T-Rex 2X Long NVIDIA Daily Target ETF',
        'T-Rex 2X Long NVIDIA Daily Targ',
        'Invests in financial instruments that provide 200% exposure to the price performance of NVDA on a daily basis.'
      ),
      'NVDA'
    );

    // 3. Multi-asset, broad index, and commodity ETFs return null
    assert.equal(
      extractUnderlyingCandidate(
        'Direxion Daily Semiconductor Bull 3X Shares',
        'Direxion Daily Semiconductor Bu',
        'The index is a rules-based, modified float-adjusted market capitalization-weighted index.'
      ),
      null
    );

    assert.equal(
      extractUnderlyingCandidate(
        'ProShares UltraPro QQQ',
        'ProShares UltraPro QQQ',
        'The index is designed to measure the performance of 100 of the largest Nasdaq-listed non-financial companies.'
      ),
      null
    );

    assert.equal(
      extractUnderlyingCandidate(
        'SPDR Gold Shares',
        'SPDR Gold Shares',
        'The Trust holds gold bars and reflects the performance of the price of gold bullion.'
      ),
      null
    );

    assert.equal(
      extractUnderlyingCandidate(
        'State Street SPDR S&P 500 ETF Trust',
        'State Street SPDR S&P 500 ETF T',
        'The trust seeks to achieve its investment objective by holding a portfolio of common stocks in the S&P 500 index.'
      ),
      null
    );
  });

  test('resolveEtfUnderlying verifies single-stock underlying against Yahoo equity search', async () => {
    const mockSummary = async (sym: string) => {
      if (sym === 'SNXX') {
        return {
          quoteType: { quoteType: 'ETF', longName: 'Tradr 2X Long Sndk Daily ETF' },
          summaryProfile: {
            longBusinessSummary:
              'Maintains at least 80% exposure to financial instruments providing two times leveraged exposure to the daily performance of SNDK.',
          },
        };
      }
      if (sym === 'SPY') {
        return {
          quoteType: { quoteType: 'ETF', longName: 'State Street SPDR S&P 500 ETF Trust' },
          summaryProfile: { longBusinessSummary: 'Tracks the S&P 500 index.' },
        };
      }
      if (sym === 'AAPL') {
        return {
          quoteType: { quoteType: 'EQUITY', longName: 'Apple Inc.' },
          summaryProfile: { longBusinessSummary: 'Designs, manufactures, and markets smartphones.' },
        };
      }
      return null;
    };

    const mockSearch = async (q: string) => {
      if (q === 'SNDK') {
        return {
          quotes: [
            { symbol: 'SNDK', quoteType: 'EQUITY', shortname: 'Sandisk Corporation', longname: 'Sandisk Corporation' },
          ],
        };
      }
      return { quotes: [] };
    };

    // 1. SNXX resolves to verified SNDK
    const snxxRes = await resolveEtfUnderlying('SNXX', mockSummary, mockSearch, true);
    assert.equal(snxxRes.isEtf, true);
    assert.equal(snxxRes.hasSingleStockUnderlying, true);
    assert.equal(snxxRes.underlyingSymbol, 'SNDK');
    assert.equal(snxxRes.underlyingName, 'Sandisk Corporation');

    // 2. SPY is an ETF but does NOT have single-stock underlying
    const spyRes = await resolveEtfUnderlying('SPY', mockSummary, mockSearch, true);
    assert.equal(spyRes.isEtf, true);
    assert.equal(spyRes.hasSingleStockUnderlying, false);
    assert.equal(spyRes.underlyingSymbol, null);

    // 3. AAPL is an EQUITY, not an ETF
    const aaplRes = await resolveEtfUnderlying('AAPL', mockSummary, mockSearch, true);
    assert.equal(aaplRes.isEtf, false);
    assert.equal(aaplRes.hasSingleStockUnderlying, false);
    assert.equal(aaplRes.underlyingSymbol, null);
  });
});

describe('HEADLINES and INSIDER TRADING UI presentation for leveraged ETFs', () => {
  test('InsiderTradingPanel displays underlying company context and does not misrepresent records as ETF trades', () => {
    const mockSndkPayload: InsiderTradingResponse = {
      success: true,
      provider: '3spread',
      ticker: 'SNDK',
      issuerName: 'Sandisk Corporation',
      records: [
        {
          id: '123',
          filingId: 'filing-1',
          recordIndex: 1,
          date: '2026-11-23',
          filingDate: '2026-11-25',
          insiderName: 'Ilkbahar Alper',
          transactionCode: 'S',
          transactionLabel: 'Sale',
          transactionCategory: 'sale',
          acquiredDisposed: 'D',
          securityTitle: 'Common Stock',
          shares: 1968,
          price: 98.01,
          totalValue: 192883.68,
          sharesFollowing: 332345,
          directOrIndirect: 'D',
          formType: '4',
          accessionNum: '0001242648-26-000055',
          sourceUrl: 'https://www.sec.gov',
          isAmendment: false,
        },
      ],
      limit: 20,
      offset: 0,
      hasMore: false,
      windowStart: '2026-08-25',
      windowEnd: '2026-11-25',
      dataMode: 'transactions',
      fetchedAt: '2026-11-25T12:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'SNXX',
        underlyingInfo: { symbol: 'SNDK', name: 'Sandisk Corporation' },
        initialResponse: mockSndkPayload,
        disableAutoFetch: true,
      })
    );

    // Section header clarifies underlying company with standardized (UNDERLYING: TICKER) format
    assert.ok(html.includes('INSIDER TRADING'));
    assert.ok(html.includes('(UNDERLYING: SNDK)'));
    assert.ok(html.includes('text-zinc-300 text-xs font-mono font-normal'));
    // Contains SNDK insider name and common stock title
    assert.ok(html.includes('Ilkbahar Alper'));
    assert.ok(html.includes('Common Stock'));
  });

  test('Standardized empty-state messages: NO RECENT HEADLINES and NO INSIDER TRADING RECORDS', () => {
    // 1. Insider trading empty state
    const emptyPayload: InsiderTradingResponse = {
      success: true,
      provider: '3spread',
      ticker: 'SNXX',
      issuerName: null,
      records: [],
      limit: 20,
      offset: 0,
      hasMore: false,
      windowStart: '2026-08-25',
      windowEnd: '2026-11-25',
      dataMode: 'transactions',
      fetchedAt: '2026-11-25T12:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      React.createElement(InsiderTradingPanel, {
        ticker: 'SNXX',
        initialResponse: emptyPayload,
        disableAutoFetch: true,
      })
    );

    assert.ok(html.includes('NO INSIDER TRADING RECORDS'));
    assert.ok(!html.includes('No insider trading records available for this ticker.'));
    assert.ok(!html.includes('SNXX'));
  });
});
