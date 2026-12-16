import test from 'node:test';
import assert from 'node:assert/strict';
import { isAskResponseComplete, ORIENTATION_VIEWPORTS, parseArgs } from '../scripts/capture-screenshots';

test('parseArgs defaults to landscape (1440x900) when orientation is omitted', () => {
  const parsed = parseArgs(['--screen=SETT']);
  assert.equal(parsed.screenId, 'SETT');
  assert.equal(parsed.orientation, 'landscape');
  assert.deepEqual(ORIENTATION_VIEWPORTS[parsed.orientation], { width: 1440, height: 900 });
});

test('parseArgs supports portrait (1200x1600) and landscape (1440x900)', () => {
  const portrait = parseArgs(['--screen=NEWS', '--orientation=portrait']);
  assert.equal(portrait.screenId, 'NEWS');
  assert.equal(portrait.orientation, 'portrait');
  assert.deepEqual(ORIENTATION_VIEWPORTS[portrait.orientation], { width: 1200, height: 1600 });

  const landscape = parseArgs(['--orientation=landscape']);
  assert.equal(landscape.screenId, undefined);
  assert.equal(landscape.orientation, 'landscape');
  assert.deepEqual(ORIENTATION_VIEWPORTS[landscape.orientation], { width: 1440, height: 900 });
});

test('parseArgs rejects invalid orientation values', () => {
  assert.throws(
    () => parseArgs(['--orientation=square']),
    /Invalid orientation "square"\. Supported values: portrait, landscape\./
  );
});

test('isAskResponseComplete requires completed provenance and no loading indicators', () => {
  const longAnswer = 'Apple Inc. financial and valuation overview. '.repeat(10) + 'GEMINI · gemini-2.5-flash';

  assert.equal(
    isAskResponseComplete({
      bodyText: longAnswer,
      initialLength: 100,
      spinnerCount: 0,
      pulseCount: 0,
    }),
    true
  );

  assert.equal(
    isAskResponseComplete({
      bodyText: longAnswer,
      initialLength: 100,
      spinnerCount: 0,
      pulseCount: 1,
    }),
    false
  );

  assert.equal(
    isAskResponseComplete({
      bodyText: 'Analyzing Apple financials... '.repeat(10),
      initialLength: 100,
      spinnerCount: 1,
      pulseCount: 0,
    }),
    false
  );
});
