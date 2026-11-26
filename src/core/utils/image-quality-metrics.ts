export interface RgbaPixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface RgbaFloatPixels {
  width: number;
  height: number;
  data: Float32Array;
}

export interface ImageQualityReport {
  /** Peak signal-to-noise ratio over R, G and B in dB. Infinity means identical pixels. */
  psnrRgb: number;
  /** PSNR of the alpha channel in dB, or null when both images are fully opaque. */
  psnrAlpha: number | null;
  /** Mean structural similarity of luma, 0..1. */
  ssim: number;
  /** Largest absolute difference found in any channel. */
  maxChannelDelta: number;
  /** Mean absolute RGB difference per channel. */
  meanAbsoluteError: number;
}

export interface PixelRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

function assertSameSize(a: RgbaPixels, b: RgbaPixels): void {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`Image sizes differ: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const expected = a.width * a.height * 4;
  if (a.data.length < expected || b.data.length < expected) {
    throw new Error('Image data is shorter than width * height * 4');
  }
}

function clampRegion(image: RgbaPixels, region?: PixelRegion): PixelRegion {
  if (!region) {
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const x = Math.max(0, Math.min(image.width, Math.floor(region.x)));
  const y = Math.max(0, Math.min(image.height, Math.floor(region.y)));
  return {
    x,
    y,
    width: Math.max(0, Math.min(image.width - x, Math.floor(region.width))),
    height: Math.max(0, Math.min(image.height - y, Math.floor(region.height))),
  };
}

export function mseToPsnr(mse: number): number {
  return mse <= 0 ? Number.POSITIVE_INFINITY : 10 * Math.log10((255 * 255) / mse);
}

/** PSNR over R, G and B, optionally limited to a region. */
export function computeRgbPsnr(a: RgbaPixels, b: RgbaPixels, region?: PixelRegion): number {
  assertSameSize(a, b);
  const area = clampRegion(a, region);
  let squaredError = 0;
  for (let y = area.y; y < area.y + area.height; y += 1) {
    let offset = (y * a.width + area.x) * 4;
    for (let x = 0; x < area.width; x += 1, offset += 4) {
      const dr = a.data[offset] - b.data[offset];
      const dg = a.data[offset + 1] - b.data[offset + 1];
      const db = a.data[offset + 2] - b.data[offset + 2];
      squaredError += dr * dr + dg * dg + db * db;
    }
  }
  const samples = area.width * area.height * 3;
  return samples === 0 ? Number.POSITIVE_INFINITY : mseToPsnr(squaredError / samples);
}

function luma(data: RgbaPixels['data'], offset: number): number {
  return 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
}

/**
 * Mean SSIM of luma using 8x8 windows with a stride of 4 pixels. This is the common
 * block-based approximation; it is fast enough for interactive use on 2048x2048 images.
 */
export function computeLumaSsim(a: RgbaPixels, b: RgbaPixels, region?: PixelRegion): number {
  assertSameSize(a, b);
  const area = clampRegion(a, region);
  const windowSize = Math.min(8, area.width, area.height);
  if (windowSize < 2) {
    return computeRgbPsnr(a, b, area) === Number.POSITIVE_INFINITY ? 1 : 0;
  }
  const stride = Math.max(1, Math.floor(windowSize / 2));
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const count = windowSize * windowSize;
  let total = 0;
  let windows = 0;

  for (let wy = area.y; wy + windowSize <= area.y + area.height; wy += stride) {
    for (let wx = area.x; wx + windowSize <= area.x + area.width; wx += stride) {
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      for (let y = wy; y < wy + windowSize; y += 1) {
        let offset = (y * a.width + wx) * 4;
        for (let x = 0; x < windowSize; x += 1, offset += 4) {
          const la = luma(a.data, offset);
          const lb = luma(b.data, offset);
          sumA += la;
          sumB += lb;
          sumAA += la * la;
          sumBB += lb * lb;
          sumAB += la * lb;
        }
      }
      const meanA = sumA / count;
      const meanB = sumB / count;
      const varianceA = Math.max(0, sumAA / count - meanA * meanA);
      const varianceB = Math.max(0, sumBB / count - meanB * meanB);
      const covariance = sumAB / count - meanA * meanB;
      total +=
        ((2 * meanA * meanB + c1) * (2 * covariance + c2)) /
        ((meanA * meanA + meanB * meanB + c1) * (varianceA + varianceB + c2));
      windows += 1;
    }
  }
  return windows === 0 ? 1 : total / windows;
}

export function compareRgbaImages(a: RgbaPixels, b: RgbaPixels): ImageQualityReport {
  assertSameSize(a, b);
  const pixels = a.width * a.height;
  let squaredRgb = 0;
  let squaredAlpha = 0;
  let absoluteRgb = 0;
  let maxChannelDelta = 0;
  let hasAlpha = false;

  for (let offset = 0; offset < pixels * 4; offset += 4) {
    const dr = a.data[offset] - b.data[offset];
    const dg = a.data[offset + 1] - b.data[offset + 1];
    const db = a.data[offset + 2] - b.data[offset + 2];
    const da = a.data[offset + 3] - b.data[offset + 3];
    if (a.data[offset + 3] !== 255 || b.data[offset + 3] !== 255) {
      hasAlpha = true;
    }
    squaredRgb += dr * dr + dg * dg + db * db;
    squaredAlpha += da * da;
    absoluteRgb += Math.abs(dr) + Math.abs(dg) + Math.abs(db);
    maxChannelDelta = Math.max(maxChannelDelta, Math.abs(dr), Math.abs(dg), Math.abs(db), Math.abs(da));
  }

  return {
    psnrRgb: pixels === 0 ? Number.POSITIVE_INFINITY : mseToPsnr(squaredRgb / (pixels * 3)),
    psnrAlpha: hasAlpha ? mseToPsnr(squaredAlpha / Math.max(1, pixels)) : null,
    ssim: computeLumaSsim(a, b),
    maxChannelDelta,
    meanAbsoluteError: pixels === 0 ? 0 : absoluteRgb / (pixels * 3),
  };
}

function encodeHdrLog(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.log2(1 + value);
}

function hdrLogLuma(data: Float32Array, offset: number, peak: number): number {
  const r = Math.max(0, Number.isFinite(data[offset]) ? data[offset] : 0);
  const g = Math.max(0, Number.isFinite(data[offset + 1]) ? data[offset + 1] : 0);
  const b = Math.max(0, Number.isFinite(data[offset + 2]) ? data[offset + 2] : 0);
  return encodeHdrLog(0.2126 * r + 0.7152 * g + 0.0722 * b) / peak;
}

function computeHdrLogLumaSsim(
  a: RgbaFloatPixels,
  b: RgbaFloatPixels,
  peak: number
): number {
  const windowSize = Math.min(8, a.width, a.height);
  if (windowSize < 2) {
    return 1;
  }
  const stride = Math.max(1, Math.floor(windowSize / 2));
  const c1 = 0.01 * 0.01;
  const c2 = 0.03 * 0.03;
  const count = windowSize * windowSize;
  let total = 0;
  let windows = 0;

  for (let wy = 0; wy + windowSize <= a.height; wy += stride) {
    for (let wx = 0; wx + windowSize <= a.width; wx += stride) {
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      for (let y = wy; y < wy + windowSize; y += 1) {
        let offset = (y * a.width + wx) * 4;
        for (let x = 0; x < windowSize; x += 1, offset += 4) {
          const la = hdrLogLuma(a.data, offset, peak);
          const lb = hdrLogLuma(b.data, offset, peak);
          sumA += la;
          sumB += lb;
          sumAA += la * la;
          sumBB += lb * lb;
          sumAB += la * lb;
        }
      }
      const meanA = sumA / count;
      const meanB = sumB / count;
      const varianceA = Math.max(0, sumAA / count - meanA * meanA);
      const varianceB = Math.max(0, sumBB / count - meanB * meanB);
      const covariance = sumAB / count - meanA * meanB;
      total +=
        ((2 * meanA * meanB + c1) * (2 * covariance + c2)) /
        ((meanA * meanA + meanB * meanB + c1) * (varianceA + varianceB + c2));
      windows += 1;
    }
  }

  return windows === 0 ? 1 : total / windows;
}

/**
 * Compares two linear HDR RGBA32F images in log2(1 + L) perceptual space for PSNR and SSIM,
 * while reporting maxChannelDelta and meanAbsoluteError in linear float units.
 */
export function compareHdrRgbaImages(
  a: RgbaFloatPixels,
  b: RgbaFloatPixels
): ImageQualityReport {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`HDR image sizes differ: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const pixels = a.width * a.height;
  const expected = pixels * 4;
  if (a.data.length < expected || b.data.length < expected) {
    throw new Error('HDR image data is shorter than width * height * 4');
  }

  let peakLog = 1;
  for (let offset = 0; offset < expected; offset += 4) {
    const lr = encodeHdrLog(a.data[offset]);
    const lg = encodeHdrLog(a.data[offset + 1]);
    const lb = encodeHdrLog(a.data[offset + 2]);
    if (lr > peakLog) peakLog = lr;
    if (lg > peakLog) peakLog = lg;
    if (lb > peakLog) peakLog = lb;
  }

  let squaredLogRgb = 0;
  let squaredAlpha = 0;
  let absoluteLinearRgb = 0;
  let maxChannelDelta = 0;
  let hasAlpha = false;

  for (let offset = 0; offset < expected; offset += 4) {
    const ar = Number.isFinite(a.data[offset]) ? a.data[offset] : 0;
    const ag = Number.isFinite(a.data[offset + 1]) ? a.data[offset + 1] : 0;
    const ab = Number.isFinite(a.data[offset + 2]) ? a.data[offset + 2] : 0;
    const aa = Number.isFinite(a.data[offset + 3]) ? a.data[offset + 3] : 1;

    const br = Number.isFinite(b.data[offset]) ? b.data[offset] : 0;
    const bg = Number.isFinite(b.data[offset + 1]) ? b.data[offset + 1] : 0;
    const bb = Number.isFinite(b.data[offset + 2]) ? b.data[offset + 2] : 0;
    const ba = Number.isFinite(b.data[offset + 3]) ? b.data[offset + 3] : 1;

    const drLog = encodeHdrLog(ar) - encodeHdrLog(br);
    const dgLog = encodeHdrLog(ag) - encodeHdrLog(bg);
    const dbLog = encodeHdrLog(ab) - encodeHdrLog(bb);
    squaredLogRgb += drLog * drLog + dgLog * dgLog + dbLog * dbLog;

    const dr = Math.abs(ar - br);
    const dg = Math.abs(ag - bg);
    const db = Math.abs(ab - bb);
    const da = Math.abs(aa - ba);
    if (Math.abs(aa - 1) > 1e-4 || Math.abs(ba - 1) > 1e-4) {
      hasAlpha = true;
    }
    squaredAlpha += da * da;
    absoluteLinearRgb += dr + dg + db;
    maxChannelDelta = Math.max(maxChannelDelta, dr, dg, db, da);
  }

  const mseLogRgb = pixels === 0 ? 0 : squaredLogRgb / (pixels * 3);
  const psnrRgb =
    mseLogRgb <= 0
      ? Number.POSITIVE_INFINITY
      : 10 * Math.log10((peakLog * peakLog) / mseLogRgb);
  const mseAlpha = pixels === 0 ? 0 : squaredAlpha / pixels;
  const psnrAlpha = !hasAlpha
    ? null
    : mseAlpha <= 0
      ? Number.POSITIVE_INFINITY
      : 10 * Math.log10(1 / mseAlpha);

  return {
    psnrRgb,
    psnrAlpha,
    ssim: pixels === 0 ? 1 : computeHdrLogLumaSsim(a, b, peakLog),
    maxChannelDelta,
    meanAbsoluteError: pixels === 0 ? 0 : absoluteLinearRgb / (pixels * 3),
  };
}
