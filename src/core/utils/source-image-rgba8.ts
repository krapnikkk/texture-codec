import type { ImageData as TextureImageData, SourceImageData } from '../types/texture';
import { rgbToRgba } from './image-conversion';
import { assertSourceImageDataLayout } from './source-image-layout';
import { assertAllocationByteLength, assertTextureDimensions } from './texture-limits';

export const HDR_TONE_MAPPING_MODES = ['aces', 'reinhard', 'neutral', 'agx'] as const;
export type HdrToneMappingMode = (typeof HDR_TONE_MAPPING_MODES)[number];

export const DEFAULT_HDR_TONE_MAPPING: HdrToneMappingMode = 'neutral';
export const DEFAULT_HDR_EXPOSURE = 1;

export interface HdrToneMapParams {
  hdrData: Float32Array;
  width: number;
  height: number;
  toneMapping: HdrToneMappingMode;
  exposure: number;
  sourceColorSpace?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Converts linear RGBA32F pixels into display-ready 8-bit RGB (3 bytes/pixel)
 * or RGBA (4 bytes/pixel) bytes.
 */
export type HdrToneMapper = (params: HdrToneMapParams) => Uint8Array | Promise<Uint8Array>;

export interface SourceImageToRgba8Options {
  toneMapping?: HdrToneMappingMode;
  exposure?: number;
  toneMapper?: HdrToneMapper;
  yieldBeforeToneMap?: () => Promise<void>;
}

// External HDR loaders such as hdrify name Rec.709-primaries linear light
// `linear-rec709`; the codec layer calls the same encoding `linear`. Wider
// gamuts keep their explicit identifier so containers that cannot store them
// reject them instead of relabeling them.
export function toSourceColorSpace(colorSpace: string): string {
  return colorSpace === 'linear-rec709' ? 'linear' : colorSpace;
}

export function toHdrifyColorSpace(sourceColorSpace: string | undefined): string | undefined {
  return sourceColorSpace === 'linear' ? 'linear-rec709' : sourceColorSpace;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function linearToSrgbByte(value: number): number {
  const clamped = clamp01(value);
  const srgb =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(clamp01(srgb) * 255);
}

function toneMapAcesChannel(x: number): number {
  return clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
}

function toneMapReinhardChannel(x: number): number {
  return clamp01(x / (1 + x));
}

// Khronos PBR Neutral tone mapper.
function toneMapKhronosNeutral(r: number, g: number, b: number): [number, number, number] {
  const startCompression = 0.8 - 0.04;
  const desaturation = 0.15;
  const x = Math.min(r, g, b);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  let tr = r - offset;
  let tg = g - offset;
  let tb = b - offset;

  const peak = Math.max(tr, tg, tb);
  if (peak < startCompression) {
    return [clamp01(tr), clamp01(tg), clamp01(tb)];
  }

  const d = 1 - startCompression;
  const newPeak = 1 - (d * d) / (peak + d - startCompression);
  const scale = newPeak / peak;
  tr *= scale;
  tg *= scale;
  tb *= scale;

  const gDesat = 1 - 1 / (desaturation * (peak - newPeak) + 1);
  return [
    clamp01(tr + (newPeak - tr) * gDesat),
    clamp01(tg + (newPeak - tg) * gDesat),
    clamp01(tb + (newPeak - tb) * gDesat),
  ];
}

// Minimal AgX approximation (inset matrix -> log2 sigmoid -> outset matrix).
function agxDefaultContrastApprox(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 -
    40.14 * x4 * x +
    31.96 * x4 -
    6.868 * x2 * x +
    0.4298 * x2 +
    0.1191 * x -
    0.00232
  );
}

function toneMapAgx(r: number, g: number, b: number): [number, number, number] {
  const ir = 0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b;
  const ig = 0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b;
  const ib = 0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b;

  const minEv = -12.47393;
  const maxEv = 4.026069;
  const span = maxEv - minEv;

  const lr = clamp01((Math.log2(Math.max(ir, 1e-10)) - minEv) / span);
  const lg = clamp01((Math.log2(Math.max(ig, 1e-10)) - minEv) / span);
  const lb = clamp01((Math.log2(Math.max(ib, 1e-10)) - minEv) / span);

  const cr = agxDefaultContrastApprox(lr);
  const cg = agxDefaultContrastApprox(lg);
  const cb = agxDefaultContrastApprox(lb);

  const or = 1.19687900512017 * cr - 0.0980208811401368 * cg - 0.0990297440797205 * cb;
  const og = -0.0528968517574562 * cr + 1.15190312990417 * cg - 0.0989611768448433 * cb;
  const ob = -0.0529716355144438 * cr - 0.0980434501171241 * cg + 1.15107367264116 * cb;

  return [
    clamp01(Math.pow(clamp01(or), 2.2)),
    clamp01(Math.pow(clamp01(og), 2.2)),
    clamp01(Math.pow(clamp01(ob), 2.2)),
  ];
}

/**
 * Pure zero-dependency built-in HDR (linear RGBA32F) to sRGB RGBA8 tone mapper.
 * Callers can override this by supplying `options.toneMapper`.
 */
export function defaultHdrToneMapper(params: HdrToneMapParams): Uint8Array {
  const { hdrData, width, height, toneMapping } = params;
  const exposure = Number.isFinite(params.exposure) ? Math.max(0, params.exposure) : DEFAULT_HDR_EXPOSURE;
  const pixelCount = width * height;
  const rgba = new Uint8Array(pixelCount * 4);

  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const rawR = hdrData[offset];
    const rawG = hdrData[offset + 1];
    const rawB = hdrData[offset + 2];
    const rawA = hdrData[offset + 3];

    const r = Number.isFinite(rawR) && rawR > 0 ? rawR * exposure : 0;
    const g = Number.isFinite(rawG) && rawG > 0 ? rawG * exposure : 0;
    const b = Number.isFinite(rawB) && rawB > 0 ? rawB * exposure : 0;

    let tr: number;
    let tg: number;
    let tb: number;
    if (toneMapping === 'aces') {
      tr = toneMapAcesChannel(r);
      tg = toneMapAcesChannel(g);
      tb = toneMapAcesChannel(b);
    } else if (toneMapping === 'reinhard') {
      tr = toneMapReinhardChannel(r);
      tg = toneMapReinhardChannel(g);
      tb = toneMapReinhardChannel(b);
    } else if (toneMapping === 'agx') {
      [tr, tg, tb] = toneMapAgx(r, g, b);
    } else {
      [tr, tg, tb] = toneMapKhronosNeutral(r, g, b);
    }

    rgba[offset] = linearToSrgbByte(tr);
    rgba[offset + 1] = linearToSrgbByte(tg);
    rgba[offset + 2] = linearToSrgbByte(tb);
    rgba[offset + 3] = Number.isFinite(rawA) ? Math.round(clamp01(rawA) * 255) : 255;
  }

  return rgba;
}

export async function sourceImageDataToRgba8(
  sourceImageData: SourceImageData,
  options: SourceImageToRgba8Options = {}
): Promise<TextureImageData> {
  assertSourceImageDataLayout(sourceImageData);
  const { texels, decodedBytes } = assertTextureDimensions(
    sourceImageData.width,
    sourceImageData.height,
    1,
    4,
    'Source image'
  );
  assertAllocationByteLength(sourceImageData.data.byteLength, 'Source image pixels');

  if (sourceImageData.pixelFormat === 'rgba8' && sourceImageData.data instanceof Uint8Array) {
    if (sourceImageData.data.byteLength !== decodedBytes) {
      throw new Error(
        `RGBA8 source size mismatch: expected ${decodedBytes} bytes, got ${sourceImageData.data.byteLength}`
      );
    }
    return {
      width: sourceImageData.width,
      height: sourceImageData.height,
      data: sourceImageData.data,
    };
  }

  if (sourceImageData.pixelFormat !== 'rgba32f' || !(sourceImageData.data instanceof Float32Array)) {
    throw new Error(`Unsupported source pixel format: ${sourceImageData.pixelFormat}`);
  }

  const toneMapper = options.toneMapper ?? defaultHdrToneMapper;
  if (options.yieldBeforeToneMap) {
    await options.yieldBeforeToneMap();
  }

  const mapped = await toneMapper({
    hdrData: sourceImageData.data,
    width: sourceImageData.width,
    height: sourceImageData.height,
    toneMapping: options.toneMapping ?? DEFAULT_HDR_TONE_MAPPING,
    exposure: options.exposure ?? DEFAULT_HDR_EXPOSURE,
    sourceColorSpace: sourceImageData.colorSpace,
    metadata: sourceImageData.metadata,
  });

  if (mapped.byteLength === decodedBytes) {
    return {
      width: sourceImageData.width,
      height: sourceImageData.height,
      data: mapped,
    };
  }

  const expectedRgbBytes = texels * 3;
  if (mapped.byteLength !== expectedRgbBytes) {
    throw new Error(
      `Tone mapper output size mismatch: expected ${expectedRgbBytes} (RGB) or ${decodedBytes} (RGBA) bytes, got ${mapped.byteLength}`
    );
  }

  return {
    width: sourceImageData.width,
    height: sourceImageData.height,
    data: rgbToRgba(mapped),
  };
}
