import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface PixelDiffResult {
  diffCount: number;
  diffPngBuffer: Buffer;
  width: number;
  height: number;
}

export function maskChartPng(png: PNG): void {
  const { width, height, data } = png;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (y < 36 || x >= width - 40) {
        const idx = (y * width + x) * 4;
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
  }
}

export function comparePngBuffers(
  buf1: Buffer,
  buf2: Buffer,
  options: { mask?: boolean } = {},
): PixelDiffResult {
  const img1 = PNG.sync.read(buf1);
  const img2 = PNG.sync.read(buf2);
  const width = Math.min(img1.width, img2.width);
  const height = Math.min(img1.height, img2.height);

  if (options.mask) {
    maskChartPng(img1);
    maskChartPng(img2);
  }

  const diff = new PNG({ width, height });
  const diffCount = pixelmatch(img1.data, img2.data, diff.data, width, height, {
    threshold: 0,
    includeAA: true,
  });

  return {
    diffCount,
    diffPngBuffer: PNG.sync.write(diff),
    width,
    height,
  };
}
