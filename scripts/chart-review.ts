import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { comparePngBuffers } from './lib/pixelDiff';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

function stitchSideBySide(leftBuf: Buffer, rightBuf: Buffer, gapPx = 8): Buffer {
  const left = PNG.sync.read(leftBuf);
  const right = PNG.sync.read(rightBuf);
  const width = left.width + gapPx + right.width;
  const height = Math.max(left.height, right.height);
  const out = new PNG({ width, height, fill: true });

  // Fill background #09090b
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 9;
    out.data[i + 1] = 9;
    out.data[i + 2] = 11;
    out.data[i + 3] = 255;
  }

  PNG.bitblt(left, out, 0, 0, left.width, left.height, 0, 0);
  PNG.bitblt(right, out, 0, 0, right.width, right.height, left.width + gapPx, 0);
  return PNG.sync.write(out);
}

async function main() {
  const stage = parseArg('stage', '3.1');
  const beforeDir = path.resolve('docs/chart-polish/phase2/final');
  const afterDir = path.resolve('docs/chart-polish/phase2/diff');
  const outDir = path.resolve('docs/chart-polish/phase3', stage);
  fs.mkdirSync(outDir, { recursive: true });

  const manifestPath = path.join(afterDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json at ${manifestPath}; run chart:diff first`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const manifestTime = new Date(manifest.generatedAt).getTime();

  const states = fs
    .readdirSync(afterDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'regions')
    .map((d) => d.name);

  for (const state of states) {
    const beforePath = path.join(afterDir, state, 'baseline.png');
    const afterPath = path.join(afterDir, state, 'current.png');
    if (!fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
      console.log(`${state}: skipped (missing baseline.png or current.png)`);
      continue;
    }
    const bStat = fs.statSync(beforePath);
    const aStat = fs.statSync(afterPath);
    if (bStat.mtimeMs < manifestTime - 600000 || aStat.mtimeMs < manifestTime - 600000) {
      console.log(`${state}: skipped (PNGs older than manifest ${manifest.generatedAt})`);
      continue;
    }
    const bBuf = fs.readFileSync(beforePath);
    const aBuf = fs.readFileSync(afterPath);
    const { diffCount } = comparePngBuffers(bBuf, aBuf, { mask: true });
    const stitched = stitchSideBySide(bBuf, aBuf, 8);
    const outPath = path.join(outDir, `${state}-before-after.png`);
    fs.writeFileSync(outPath, stitched);
    console.log(`${state}: ${diffCount} differing pixels -> ${stage}/${state}-before-after.png (captured ${aStat.mtime.toISOString()})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
