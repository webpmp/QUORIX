import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { comparePngBuffers } from '../scripts/lib/pixelDiff.ts';

function makeSolidPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

describe('comparePngBuffers', () => {
  it('returns 0 for identical solid #00ff00 images', () => {
    const a = makeSolidPng(10, 10, 0, 255, 0);
    const b = makeSolidPng(10, 10, 0, 255, 0);
    assert.equal(comparePngBuffers(a, b).diffCount, 0);
  });

  it('catches #00ff00 vs #00dd00 across all pixels', () => {
    const a = makeSolidPng(10, 10, 0, 255, 0);
    const b = makeSolidPng(10, 10, 0, 221, 0);
    assert.equal(comparePngBuffers(a, b).diffCount, 100);
  });

  it('catches a 1px change as exactly 1', () => {
    const a = makeSolidPng(10, 10, 0, 255, 0);
    const pngB = PNG.sync.read(a);
    pngB.data[0] = 255;
    const b = PNG.sync.write(pngB);
    assert.equal(comparePngBuffers(a, b).diffCount, 1);
  });
});
