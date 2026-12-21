import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const hiloPath = path.resolve(process.cwd(), 'src/components/HiloScreen.tsx');
const source = fs.readFileSync(hiloPath, 'utf8');

test('HiloScreen title uses standard Stock Screener h1 classes inside bordered wrapper', () => {
  assert.match(
    source,
    /<div className="shrink-0 border-b border-\[#333\] pb-2 mb-2 select-none">\s*<h1 className="text-white text-base font-bold uppercase tracking-wider block">\s*MARKET HIGHS &amp; LOWS\s*<\/h1>\s*<\/div>/,
  );
  assert.doesNotMatch(source, /text-md/);
});
