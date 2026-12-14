import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Header from '../src/components/Header';
import TickerTape from '../src/components/TickerTape';

export function formatLocalTimeWithZoneHelper(date: Date, explicitTimeZone?: string): string {
  let tzAbbr = 'LOC';
  try {
    const opts: Intl.DateTimeFormatOptions = { timeZoneName: 'short' };
    if (explicitTimeZone) opts.timeZone = explicitTimeZone;
    const parts = new Intl.DateTimeFormat('en-US', opts).formatToParts(date);
    const found = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (found) tzAbbr = found;
  } catch {
    // fallback
  }
  const timeStr = date.toLocaleTimeString('en-GB', {
    timeZone: explicitTimeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${tzAbbr} ${timeStr}`;
}

test('Top Status Bar: Header does not display decorative CONNECTED status', () => {
  const html = renderToStaticMarkup(
    React.createElement(Header, {
      currentCommand: '',
      onCommandChange: () => {},
      onCommandSubmit: () => {},
      activeScreen: 'GP',
    })
  );

  assert.ok(!html.includes('CONNECTED'), 'Header must not display decorative CONNECTED status');
});

test('Ticker Tape: WORLD CLOCKS mode renders every world clock label with an HH:MM time', () => {
  const html = renderToStaticMarkup(
    React.createElement(TickerTape, { stocks: {}, mode: 'WORLD_CLOCKS' })
  );

  assert.ok(html.includes('>WORLD CLOCKS</button>'), 'Badge must read WORLD CLOCKS');
  for (const label of ['NYC', 'LON', 'TYO', 'HKG', 'FRA', 'CHI', 'SHA', 'SYD']) {
    assert.ok(html.includes(`>${label}</span>`), `World clock ${label} must be rendered`);
  }
  const times = html.match(/>\d{2}:\d{2}<\/span>/g) ?? [];
  assert.equal(times.length, 8, 'Each of the 8 world clocks must show an HH:MM time');
});

test('Ticker Tape: INDEX TAPE mode does not render world clocks', () => {
  const html = renderToStaticMarkup(
    React.createElement(TickerTape, { stocks: {}, mode: 'INDEX_TAPE' })
  );

  assert.ok(!html.includes('>WORLD CLOCKS</button>'), 'INDEX TAPE mode must not show the WORLD CLOCKS badge');
  assert.ok(html.includes('>INDEX TAPE</button>'), 'INDEX TAPE mode must show the INDEX TAPE badge');
  assert.ok(!html.includes('>TYO</span>'), 'INDEX TAPE mode must not render world clocks');
});

test('Timezone Formatting: Correctly detects PST in winter and PDT in summer for Pacific time', () => {
  const winterDate = new Date('2026-11-26T20:30:11-08:00');
  const summerDate = new Date('2026-07-01T12:00:00-07:00');

  const winterFormatted = formatLocalTimeWithZoneHelper(winterDate, 'America/Los_Angeles');
  assert.equal(winterFormatted, 'PST 20:30:11');

  const summerFormatted = formatLocalTimeWithZoneHelper(summerDate, 'America/Los_Angeles');
  assert.equal(summerFormatted, 'PDT 12:00:00');
});

test('Timezone Formatting: Automatically supports other local timezones (e.g. EST/EDT)', () => {
  const winterDate = new Date('2026-01-15T15:45:30Z');
  const summerDate = new Date('2026-07-15T15:45:30Z');

  const winterNY = formatLocalTimeWithZoneHelper(winterDate, 'America/New_York');
  assert.equal(winterNY, 'EST 10:45:30');

  const summerNY = formatLocalTimeWithZoneHelper(summerDate, 'America/New_York');
  assert.equal(summerNY, 'EDT 11:45:30');
});
