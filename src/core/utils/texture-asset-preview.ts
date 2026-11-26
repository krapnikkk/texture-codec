import type { TextureAsset, TextureLevel } from '../types/texture-asset';
import { flipRgbaColumns, flipRgbaRows } from './flip-image-data';
import { checkedMultiply } from './texture-limits';

export interface TextureAssetSlicePreview {
  width: number;
  height: number;
  data: Uint8Array;
  sourceDepthSlice: number;
}

interface TextureAssetSlicePreviewOptions {
  flipY?: boolean;
}

function toUnorm8(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 255);
}

function toSnorm8(value: number): number {
  return Math.round((Math.max(-1, Math.min(1, value)) * 0.5 + 0.5) * 255);
}

function convertSliceToRgba8(
  asset: TextureAsset,
  level: TextureLevel,
  sampleOffset: number,
  sampleCount: number
): Uint8Array {
  const end = sampleOffset + sampleCount;
  const source = level.data.subarray(sampleOffset, end);
  if (source.length !== sampleCount) {
    throw new Error(
      `Texture asset slice is truncated: expected ${sampleCount} samples, got ${source.length}`
    );
  }

  if (source instanceof Uint8Array) {
    return source.slice();
  }

  const output = new Uint8Array(sampleCount);
  if (source instanceof Uint16Array) {
    for (let index = 0; index < source.length; index += 1) {
      output[index] = asset.channelType === 'uint'
        ? source[index] >>> 8
        : Math.round(source[index] / 257);
    }
    return output;
  }

  if (source instanceof Uint32Array) {
    for (let index = 0; index < source.length; index += 1) {
      output[index] = asset.channelType === 'uint'
        ? source[index] >>> 24
        : Number((BigInt(source[index]) * 255n + 0x7fffffffn) / 0xffffffffn);
    }
    return output;
  }

  if (asset.channelType === 'snorm') {
    for (let offset = 0; offset < source.length; offset += 4) {
      const red = toSnorm8(source[offset]);
      output[offset] = red;
      if (asset.pixelFormat === 'ETC2_R11_SIGNED') {
        output[offset + 1] = red;
        output[offset + 2] = 0;
      } else if (asset.pixelFormat === 'BC4_SIGNED') {
        output[offset + 1] = red;
        output[offset + 2] = red;
      } else {
        output[offset + 1] = toSnorm8(source[offset + 1]);
        output[offset + 2] = 0;
      }
      output[offset + 3] = 255;
    }
    return output;
  }

  for (let index = 0; index < source.length; index += 1) {
    if (!Number.isFinite(source[index])) {
      throw new Error(`Texture asset contains a non-finite sample at index ${index}`);
    }
    output[index] = toUnorm8(source[index]);
  }
  return output;
}

function unpremultiplyRgba8(data: Uint8Array): Uint8Array {
  const output = data.slice();
  for (let offset = 0; offset < output.length; offset += 4) {
    const alpha = output[offset + 3];
    if (alpha === 0) {
      output[offset] = 0;
      output[offset + 1] = 0;
      output[offset + 2] = 0;
      continue;
    }
    output[offset] = Math.min(255, Math.round((output[offset] * 255) / alpha));
    output[offset + 1] = Math.min(255, Math.round((output[offset + 1] * 255) / alpha));
    output[offset + 2] = Math.min(255, Math.round((output[offset + 2] * 255) / alpha));
  }
  return output;
}

function hasOrientationAxis(orientation: string | undefined, axis: string): boolean {
  return orientation?.split(',').some((entry) => entry.trim() === axis) ?? false;
}

export function buildTextureAssetSlicePreview(
  asset: TextureAsset,
  level: TextureLevel,
  depthSlice: number,
  options: TextureAssetSlicePreviewOptions = {}
): TextureAssetSlicePreview {
  if (!Number.isSafeInteger(depthSlice) || depthSlice < 0 || depthSlice >= level.depth) {
    throw new Error(
      `Texture asset depth slice is out of range: ${depthSlice} (depth=${level.depth})`
    );
  }
  const texelCount = checkedMultiply(level.width, level.height, 'Texture asset slice texel count');
  const sampleCount = checkedMultiply(texelCount, 4, 'Texture asset slice sample count');
  const expectedSamples = checkedMultiply(sampleCount, level.depth, 'Texture asset level sample count');
  if (level.data.length !== expectedSamples) {
    throw new Error(
      `Texture asset level size mismatch: expected ${expectedSamples} samples, got ${level.data.length}`
    );
  }

  const sourceDepthSlice = hasOrientationAxis(asset.orientation, 'R=o')
    ? level.depth - 1 - depthSlice
    : depthSlice;
  let output = convertSliceToRgba8(
    asset,
    level,
    sourceDepthSlice * sampleCount,
    sampleCount
  );
  if (asset.alphaMode === 'premultiplied') {
    output = unpremultiplyRgba8(output);
  }
  if (hasOrientationAxis(asset.orientation, 'S=l')) {
    output = flipRgbaColumns(output, level.width, level.height);
  }
  if (hasOrientationAxis(asset.orientation, 'T=u')) {
    output = flipRgbaRows(output, level.width, level.height);
  }
  if (options.flipY) {
    output = flipRgbaRows(output, level.width, level.height);
  }

  return {
    width: level.width,
    height: level.height,
    data: output,
    sourceDepthSlice,
  };
}
