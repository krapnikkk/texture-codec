import type { CompressOptions } from '../../../core/index';
import type { Float32RgbaLevel } from './model';
import type { PVRAstcHdrQuality } from '../../codecs/pvr-astc-hdr-codec';
import type { PVRBC6HEncodeFormat, PVRPackedFloatEncodeFormat, PVRRangeAssetFormat, PVRSignedSourceEncodeFormat } from './policy';
import type { SourceImageData } from '../../../core/index';
import type { TextureAsset } from '../../../core/index';
import { MAX_FINITE_B10_UFLOAT, MAX_FINITE_FLOAT16, MAX_FINITE_R11_UFLOAT, MAX_RGB9E5_VALUE } from './policy';
import { PVRChannelType, PVRPixelFormat, PVRProtocol } from '../../../core/index';
import { PVR_BC6H_SFLOAT_ENCODE_FORMATS, PVR_RANGE_SOURCE_ENCODE_FORMATS } from '../../../core/index';
import { assertTextureDimensions, checkedMultiply } from '../../../core/index';
import { compressByFormat } from '../../codecs/codec-service';

export function createPackedFloatBaseLevel(
  source: SourceImageData,
  format: PVRPackedFloatEncodeFormat
): Float32RgbaLevel {
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error(`PVR ${format} encode requires rgba32f source input`);
  }
  if (source.dynamicRange !== 'hdr') {
    throw new Error(`PVR ${format} encode requires explicit HDR source semantics`);
  }
  if (source.colorSpace !== 'linear') {
    throw new Error(`PVR ${format} encode requires explicit linear source color space`);
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${format} source`
  );
  const expectedSamples = checkedMultiply(texels, 4, `PVR ${format} source sample count`);
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ${format} source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const value = source.data[texel * 4 + channel];
      const maximum =
        format === 'RGB9E5_UFLOAT'
          ? MAX_RGB9E5_VALUE
          : channel === 2
            ? MAX_FINITE_B10_UFLOAT
            : MAX_FINITE_R11_UFLOAT;
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${format} source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      if (value < 0 || value > maximum) {
        throw new Error(
          `PVR ${format} source RGB sample must be within 0..${maximum} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      data[texel * 4 + channel] = value;
    }
    data[texel * 4 + 3] = 1;
  }
  return { width: source.width, height: source.height, data };
}

export function createRangeBaseLevel(
  source: SourceImageData,
  format: (typeof PVR_RANGE_SOURCE_ENCODE_FORMATS)[number],
  maxRange: number
): Float32RgbaLevel {
  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${format} source`
  );
  const expectedSamples = checkedMultiply(texels, 4, `PVR ${format} source sample count`);
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ${format} source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const value = source.data[texel * 4 + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${format} source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      if (value < 0 || value > maxRange) {
        throw new Error(
          `PVR ${format} source RGB sample must be within 0..${maxRange} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      data[texel * 4 + channel] = value;
    }
    data[texel * 4 + 3] = 1;
  }
  return { width: source.width, height: source.height, data };
}

export function createBc6hBaseLevel(
  source: SourceImageData,
  format: PVRBC6HEncodeFormat
): Float32RgbaLevel {
  const signed = format === PVR_BC6H_SFLOAT_ENCODE_FORMATS[0];
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error(`PVR ${format} encode requires rgba32f source input`);
  }
  if (source.dynamicRange !== 'hdr') {
    throw new Error(`PVR ${format} encode requires explicit HDR source semantics`);
  }
  if (source.colorSpace !== 'linear') {
    throw new Error(`PVR ${format} encode requires explicit linear source color space`);
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${format} source`
  );
  const expectedSamples = checkedMultiply(texels, 4, `PVR ${format} source sample count`);
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ${format} source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const value = source.data[texel * 4 + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${format} source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      const minimum = signed ? -MAX_FINITE_FLOAT16 : 0;
      if (value < minimum || value > MAX_FINITE_FLOAT16) {
        throw new Error(
          `PVR ${format} source RGB sample must be within ${minimum}..${MAX_FINITE_FLOAT16} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      data[texel * 4 + channel] = value;
    }
    data[texel * 4 + 3] = 1;
  }

  return { width: source.width, height: source.height, data };
}

export function createAstcHdrBaseLevel(source: SourceImageData): Float32RgbaLevel {
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error('PVR ASTC_4x4 HDR encode requires rgba32f source input');
  }
  if (source.dynamicRange !== 'hdr') {
    throw new Error('PVR ASTC_4x4 HDR encode requires explicit HDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR ASTC_4x4 HDR encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    'PVR ASTC_4x4 HDR source'
  );
  const expectedSamples = checkedMultiply(
    texels,
    4,
    'PVR ASTC_4x4 HDR source sample count'
  );
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ASTC_4x4 HDR source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = source.data[offset + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ASTC_4x4 HDR source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      if (value < 0 || value > MAX_FINITE_FLOAT16) {
        throw new Error(
          `PVR ASTC_4x4 HDR source RGB sample must be within 0..${MAX_FINITE_FLOAT16} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      data[offset + channel] = value;
    }
    if (source.data[offset + 3] !== 1) {
      throw new Error(
        `PVR ASTC_4x4 HDR source requires alpha=1 at texel=${texel}, got ${source.data[offset + 3]}`
      );
    }
    data[offset + 3] = 1;
  }
  return { width: source.width, height: source.height, data };
}

export function generateAstcHdrMipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Float32RgbaLevel[] {
  const levels = [createAstcHdrBaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleOpaqueFloat32Rgb(levels.at(-1)!));
  }
  return levels;
}

export function getAstcHdrQuality(
  quality: CompressOptions['quality'] | undefined
): PVRAstcHdrQuality {
  switch (quality) {
    case 'fastest':
      return 'fastest';
    case 'low':
    case 'fast':
      return 'fast';
    case 'high':
    case 'thorough':
      return 'thorough';
    case 'verythorough':
      return 'verythorough';
    case 'best':
    case 'exhaustive':
      return 'exhaustive';
    default:
      return 'medium';
  }
}

export function downsampleOpaqueFloat32Rgb(source: Float32RgbaLevel): Float32RgbaLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    'PVR opaque float mip level'
  );
  const data = new Float32Array(
    checkedMultiply(texels, 4, 'PVR opaque float mip sample count')
  );
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      const sums = [0, 0, 0];
      let totalWeight = 0;

      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 4;
          for (let channel = 0; channel < 3; channel += 1) {
            sums[channel] += source.data[sourceOffset + channel] * weight;
          }
          totalWeight += weight;
        }
      }

      const outputOffset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        data[outputOffset + channel] = sums[channel] / totalWeight;
      }
      data[outputOffset + 3] = 1;
    }
  }

  return { width, height, data };
}

export function generateBc6hMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: PVRBC6HEncodeFormat
): Float32RgbaLevel[] {
  const levels = [createBc6hBaseLevel(source, format)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleOpaqueFloat32Rgb(levels.at(-1)!));
  }
  return levels;
}

export function generatePackedFloatMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: PVRPackedFloatEncodeFormat
): Float32RgbaLevel[] {
  const levels = [createPackedFloatBaseLevel(source, format)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleOpaqueFloat32Rgb(levels.at(-1)!));
  }
  return levels;
}

export function generateRangeMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: (typeof PVR_RANGE_SOURCE_ENCODE_FORMATS)[number],
  maxRange: number
): Float32RgbaLevel[] {
  const levels = [createRangeBaseLevel(source, format, maxRange)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleOpaqueFloat32Rgb(levels.at(-1)!));
  }
  return levels;
}

export function createSignedSnormBaseLevel(
  source: SourceImageData,
  format: PVRSignedSourceEncodeFormat
): Float32RgbaLevel {
  const channelCount =
    format === 'ETC2_R11_SIGNED' || format === 'BC4_SIGNED' ? 1 : 2;
  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${format} source`
  );
  const expectedSamples = checkedMultiply(texels, 4, `PVR ${format} source sample count`);
  if (!(source.data instanceof Float32Array) || source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ${format} source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const channelName = channel === 0 ? 'R' : 'G';
      const value = source.data[texel * 4 + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${format} source contains a non-finite ${channelName} sample at texel=${texel}`
        );
      }
      if (value < -1 || value > 1) {
        throw new Error(
          `PVR ${format} source ${channelName} sample must be within -1..1 at texel=${texel}: ${value}`
        );
      }
      data[texel * 4 + channel] = value;
    }
    data[texel * 4 + 3] = 1;
  }
  return { width: source.width, height: source.height, data };
}

export function generateSignedSnormMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: PVRSignedSourceEncodeFormat
): Float32RgbaLevel[] {
  const levels = [createSignedSnormBaseLevel(source, format)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleOpaqueFloat32Rgb(levels.at(-1)!));
  }
  return levels;
}

export function padBc6hLevel(level: Float32RgbaLevel): Float32RgbaLevel {
  const width = Math.ceil(level.width / 4) * 4;
  const height = Math.ceil(level.height / 4) * 4;
  if (width === level.width && height === level.height) {
    return level;
  }

  const data = new Float32Array(
    checkedMultiply(
      checkedMultiply(width, height, 'PVR BC6H padded texel count'),
      4,
      'PVR BC6H padded sample count'
    )
  );
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(x, level.width - 1);
      const sourceY = Math.min(y, level.height - 1);
      const sourceOffset = (sourceY * level.width + sourceX) * 4;
      const targetOffset = (y * width + x) * 4;
      data.set(level.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
    }
  }
  return { width, height, data };
}

export async function encodeBc6hLevel(
  level: Float32RgbaLevel,
  format: PVRBC6HEncodeFormat
): Promise<Uint8Array> {
  const padded = padBc6hLevel(level);
  const signed = format === PVR_BC6H_SFLOAT_ENCODE_FORMATS[0];
  const expectedPayloadBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.BC6H,
    signed ? PVRChannelType.FLOAT : PVRChannelType.UFLOAT
  );
  const result = await compressByFormat(
    { width: padded.width, height: padded.height, data: new Uint8Array(0) },
    { format: 'BC6H', floatRgbaData: padded.data, bc6hSigned: signed }
  );
  if (
    result.width !== padded.width ||
    result.height !== padded.height ||
    result.data.byteLength !== expectedPayloadBytes
  ) {
    throw new Error(
      `PVR ${format} payload mismatch: expected ${padded.width}x${padded.height}/${expectedPayloadBytes} bytes, got ${result.width}x${result.height}/${result.data.byteLength} bytes`
    );
  }
  return result.data;
}

export function getRangeAssetMaxRange(
  asset: TextureAsset,
  format: PVRRangeAssetFormat
): number {
  const maxRange = asset.metadata.maxRange;
  if (
    asset.metadata.maxRangeMetadataPresent !== true ||
    typeof maxRange !== 'number' ||
    !Number.isFinite(maxRange) ||
    maxRange < 1 ||
    Math.fround(maxRange) !== maxRange
  ) {
    throw new Error(
      `PVR ${format} asset encode requires finite Float32 max-range metadata >= 1, got ${String(maxRange)}`
    );
  }
  return maxRange;
}
