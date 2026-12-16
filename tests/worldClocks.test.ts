import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import TickerTape from '../src/components/TickerTape';
import { WORLD_CLOCKS, formatClockTime } from '../src/components/worldClockUtils';

test('WORLD_CLOCKS preserves the eight cities and timezones in exact order', () => {
  assert.deepEqual(WORLD_CLOCKS, [
    { label: 'NYC', timeZone: 'America/New_York' },
    { label: 'LON', timeZone: 'Europe/London' },
    { label: 'TYO', timeZone: 'Asia/Tokyo' },
    { label: 'HKG', timeZone: 'Asia/Hong_Kong' },
    { label: 'FRA', timeZone: 'Europe/Berlin' },
    { label: 'CHI', timeZone: 'America/Chicago' },
    { label: 'SHA', timeZone: 'Asia/Shanghai' },
    { label: 'SYD', timeZone: 'Australia/Sydney' },
  ]);
});

test('formatClockTime formats timezone-aware time across date boundaries', () => {
  const utcMidnight = new Date('2026-01-15T00:00:00.000Z');
  assert.equal(formatClockTime(utcMidnight, 'Europe/London'), '00:00');
  assert.equal(formatClockTime(utcMidnight, 'America/New_York'), '19:00');
  assert.equal(formatClockTime(utcMidnight, 'Asia/Tokyo'), '09:00');
});

test('TickerTape renders all 8 grayscale landmarks in WORLD_CLOCKS mode and preserves INDEX_TAPE mode', () => {
  const clocksHtml = renderToStaticMarkup(
    React.createElement(TickerTape, { stocks: {}, mode: 'WORLD_CLOCKS' })
  );
  assert.match(clocksHtml, />WORLD CLOCKS</);
  for (const { label } of WORLD_CLOCKS) {
    assert.ok(clocksHtml.includes(`>${label}<`), `Expected city ${label} in WORLD_CLOCKS`);
  }
  const svgMatches = clocksHtml.match(/<svg[^>]*aria-hidden="true"/g) ?? [];
  assert.equal(svgMatches.length, 8);
  assert.doesNotMatch(clocksHtml, /data-phase=/);

  const tapeHtml = renderToStaticMarkup(
    React.createElement(TickerTape, { stocks: {}, mode: 'INDEX_TAPE' })
  );
  assert.doesNotMatch(tapeHtml, />WORLD CLOCKS</);
});
