import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANR_QUERY_RE,
  MACRO_QUERY_RE,
  isAnalystQuery,
  shouldRouteToNews,
} from '../src/utils/qiQueryClassifier';
import { buildQiDataPlan } from '../src/server/qiData/index';

test('analyst classifier matches analyst/consensus/buy-advice queries and does not route to news', () => {
  const analystCases = [
    'aapl analyst ratings',
    'aapl consensus',
    'AAPL consensus',
    'analyst rating for mu',
    'should i buy nvda',
    'is MU a buy',
  ];

  for (const q of analystCases) {
    assert.equal(isAnalystQuery(q), true, `Expected isAnalystQuery("${q}") === true`);
    assert.equal(ANR_QUERY_RE.test(q), true, `Expected ANR_QUERY_RE.test("${q}") === true`);
    assert.equal(shouldRouteToNews(q), false, `Expected shouldRouteToNews("${q}") === false`);
    const plan = buildQiDataPlan(q, ['AAPL']);
    assert.ok(plan.includes('analyst'), `Expected analyst in plan for "${q}", got ${plan.join(',')}`);
  }
});

test('bare rating(s) with resolved ticker routes to analyst, except esg/credit/sovereign', () => {
  assert.equal(isAnalystQuery('aapl rating', ['AAPL']), true);
  assert.equal(isAnalystQuery('nvda ratings', ['NVDA']), true);
  assert.equal(isAnalystQuery("what's the rating on msft", ['MSFT']), true);
  assert.equal(isAnalystQuery('esg rating of tesla', ['TSLA']), false);
  assert.equal(isAnalystQuery('sovereign rating of italy', []), false);
});

test('negative cases: credit/esg/sovereign ratings and non-financial upgrades do not trigger analyst intent', () => {
  const negativeCases = [
    'credit rating of Tesla',
    "moody's rating for the US",
    'esg rating of tesla',
    'sovereign rating of italy',
    'sovereign rating of france',
    'outlook for japan',
    'upgrade my plan',
  ];
  for (const q of negativeCases) {
    assert.equal(isAnalystQuery(q), false, `Expected isAnalystQuery("${q}") === false`);
    assert.equal(ANR_QUERY_RE.test(q), false, `Expected ANR_QUERY_RE.test("${q}") === false`);
  }
});

test('macro queries do not trigger analyst intent and route to macro when no ticker', () => {
  const macroCases = ['what is the fed funds rate', 'what are cpi and gdp'];
  for (const q of macroCases) {
    assert.equal(isAnalystQuery(q), false, `Expected isAnalystQuery("${q}") === false`);
    assert.equal(MACRO_QUERY_RE.test(q), true, `Expected MACRO_QUERY_RE.test("${q}") === true`);
    assert.deepEqual(buildQiDataPlan(q, []), ['macro']);
  }
});
