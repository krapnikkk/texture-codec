import type { SourceImageData } from '../../../core/index';
import type { Uint16LuminanceLevel, Uint16RLevel, Uint16RgLevel, Uint32RgLevel } from './model';
import { PVRChannelType, PVRPixelFormat, PVRProtocol } from '../../../core/index';
import { assertTextureDimensions, checkedMultiply } from '../../../core/index';

export function createL16BaseLevel(source: SourceImageData): Uint16LuminanceLevel {
  if (source.pixelFormat !== 'rgba16' || !(source.data instanceof Uint16Array)) {
    throw new Error('PVR L16 encode requires rgba16 source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR L16 encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR L16 encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint16Array.BYTES_PER_ELEMENT * 4,
    'PVR L16 source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR L16 source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR L16 source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint16Array(texels);
  for (let texel = 0; texel < texels; texel += 1) {
    const sourceOffset = texel * 4;
    const luminance = source.data[sourceOffset];
    const green = source.data[sourceOffset + 1];
    const blue = source.data[sourceOffset + 2];
    const alpha = source.data[sourceOffset + 3];
    if (luminance !== green || luminance !== blue || alpha !== 0xffff) {
      throw new Error(
        `PVR L16 encode requires R=G=B and A=65535 at texel=${texel}, got ${luminance}/${green}/${blue}/${alpha}`
      );
    }
    data[texel] = luminance;
  }
  return { width: source.width, height: source.height, data };
}

export function downsampleL16(source: Uint16LuminanceLevel): Uint16LuminanceLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Uint16Array.BYTES_PER_ELEMENT,
    'PVR L16 mip level'
  );
  const data = new Uint16Array(texels);
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      let sum = 0;
      let totalWeight = 0;
      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          sum += source.data[sourceY * source.width + sourceX] * weight;
          totalWeight += weight;
        }
      }
      data[y * width + x] = Math.round(sum / totalWeight);
    }
  }
  return { width, height, data };
}

export function generateL16MipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint16LuminanceLevel[] {
  const levels = [createL16BaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleL16(levels.at(-1)!));
  }
  return levels;
}

export function packL16Level(level: Uint16LuminanceLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.L16,
    PVRChannelType.USHORT_NORM
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(sample * Uint16Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}

export function packL16AssetLevel(level: {
  width: number;
  height: number;
  depth: number;
  data: Uint16Array;
}): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.L16,
    PVRChannelType.USHORT_NORM
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR L16 asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    view.setUint16(
      texel * Uint16Array.BYTES_PER_ELEMENT,
      level.data[texel * 4],
      true
    );
  }
  return output;
}

export function createL32BaseLevel(source: SourceImageData): Uint32RgLevel {
  if (source.pixelFormat !== 'rgba32u' || !(source.data instanceof Uint32Array)) {
    throw new Error('PVR L32 encode requires rgba32u source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR L32 encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR L32 encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint32Array.BYTES_PER_ELEMENT * 4,
    'PVR L32 source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR L32 source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR L32 source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint32Array(checkedMultiply(texels, 2, 'PVR L32 working sample count'));
  for (let texel = 0; texel < texels; texel += 1) {
    const sourceOffset = texel * 4;
    const luminance = source.data[sourceOffset];
    if (
      source.data[sourceOffset + 1] !== luminance ||
      source.data[sourceOffset + 2] !== luminance ||
      source.data[sourceOffset + 3] !== 0xffffffff
    ) {
      throw new Error(
        `PVR L32 encode requires R=G=B and A=4294967295 at texel=${texel}, got ${source.data[sourceOffset]}/${source.data[sourceOffset + 1]}/${source.data[sourceOffset + 2]}/${source.data[sourceOffset + 3]}`
      );
    }
    data[texel * 2] = luminance;
  }
  return { width: source.width, height: source.height, data };
}

export function generateL32MipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint32RgLevel[] {
  const levels = [createL32BaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleRg32Uint(levels.at(-1)!));
  }
  return levels;
}

export function packL32Level(level: Uint32RgLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.L32,
    PVRChannelType.UINT_NORM
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 2; texel += 1) {
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      level.data[texel * 2],
      true
    );
  }
  return output;
}

export function packL32AssetLevel(level: {
  width: number;
  height: number;
  depth: number;
  data: Uint32Array;
}): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.L32,
    PVRChannelType.UINT_NORM
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR L32 asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      level.data[texel * 4],
      true
    );
  }
  return output;
}

export function createR16UintBaseLevel(source: SourceImageData): Uint16RLevel {
  if (source.pixelFormat !== 'rgba16' || !(source.data instanceof Uint16Array)) {
    throw new Error('PVR R16_UINT encode requires rgba16 source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR R16_UINT encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR R16_UINT encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint16Array.BYTES_PER_ELEMENT * 4,
    'PVR R16_UINT source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR R16_UINT source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR R16_UINT source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint16Array(texels);
  for (let texel = 0; texel < texels; texel += 1) {
    const sourceOffset = texel * 4;
    if (
      source.data[sourceOffset + 1] !== 0 ||
      source.data[sourceOffset + 2] !== 0 ||
      source.data[sourceOffset + 3] !== 0xffff
    ) {
      throw new Error(
        `PVR R16_UINT encode requires G=0/B=0/A=65535 at texel=${texel}, got G=${source.data[sourceOffset + 1]}/B=${source.data[sourceOffset + 2]}/A=${source.data[sourceOffset + 3]}`
      );
    }
    data[texel] = source.data[sourceOffset];
  }
  return { width: source.width, height: source.height, data };
}

export function downsampleR16Uint(source: Uint16RLevel): Uint16RLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Uint16Array.BYTES_PER_ELEMENT,
    'PVR R16_UINT mip level'
  );
  const data = new Uint16Array(texels);
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      let sum = 0;
      let totalWeight = 0;
      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          sum += source.data[sourceY * source.width + sourceX] * weight;
          totalWeight += weight;
        }
      }
      data[y * width + x] = Math.round(sum / totalWeight);
    }
  }
  return { width, height, data };
}

export function generateR16UintMipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint16RLevel[] {
  const levels = [createR16UintBaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleR16Uint(levels.at(-1)!));
  }
  return levels;
}

export function packR16UintLevel(level: Uint16RLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.R16F,
    PVRChannelType.USHORT
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(sample * Uint16Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}

export function packR16UintAssetLevel(level: {
  width: number;
  height: number;
  depth: number;
  data: Uint16Array;
}): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.R16F,
    PVRChannelType.USHORT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR R16_UINT asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    view.setUint16(
      texel * Uint16Array.BYTES_PER_ELEMENT,
      level.data[texel * 4],
      true
    );
  }
  return output;
}

export function createRg16UintBaseLevel(source: SourceImageData): Uint16RgLevel {
  if (source.pixelFormat !== 'rgba16' || !(source.data instanceof Uint16Array)) {
    throw new Error('PVR RG16_UINT encode requires rgba16 source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR RG16_UINT encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR RG16_UINT encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint16Array.BYTES_PER_ELEMENT * 4,
    'PVR RG16_UINT source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR RG16_UINT source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR RG16_UINT source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint16Array(checkedMultiply(texels, 2, 'PVR RG16_UINT sample count'));
  for (let texel = 0; texel < texels; texel += 1) {
    data[texel * 2] = source.data[texel * 4];
    data[texel * 2 + 1] = source.data[texel * 4 + 1];
  }
  return { width: source.width, height: source.height, data };
}

export function downsampleRg16Uint(source: Uint16RgLevel): Uint16RgLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Uint16Array.BYTES_PER_ELEMENT * 2,
    'PVR RG16_UINT mip level'
  );
  const data = new Uint16Array(
    checkedMultiply(texels, 2, 'PVR RG16_UINT mip sample count')
  );
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      const sums = [0, 0];
      let totalWeight = 0;
      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 2;
          sums[0] += source.data[sourceOffset] * weight;
          sums[1] += source.data[sourceOffset + 1] * weight;
          totalWeight += weight;
        }
      }
      const outputOffset = (y * width + x) * 2;
      data[outputOffset] = Math.round(sums[0] / totalWeight);
      data[outputOffset + 1] = Math.round(sums[1] / totalWeight);
    }
  }
  return { width, height, data };
}

export function generateRg16UintMipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint16RgLevel[] {
  const levels = [createRg16UintBaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleRg16Uint(levels.at(-1)!));
  }
  return levels;
}

export function packRg16UintLevel(level: Uint16RgLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG16F,
    PVRChannelType.USHORT
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(sample * Uint16Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}

export function packRg16UintAssetLevel(
  level: { width: number; height: number; depth: number; data: Uint16Array; }
): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG16F,
    PVRChannelType.USHORT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR RG16_UINT asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    const sourceOffset = texel * 4;
    const targetOffset = texel * 2;
    view.setUint16(
      targetOffset * Uint16Array.BYTES_PER_ELEMENT,
      level.data[sourceOffset],
      true
    );
    view.setUint16(
      (targetOffset + 1) * Uint16Array.BYTES_PER_ELEMENT,
      level.data[sourceOffset + 1],
      true
    );
  }
  return output;
}

export function packRg32UintAssetLevel(
  level: { width: number; height: number; depth: number; data: Uint32Array; }
): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG32F,
    PVRChannelType.UINT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR RG32_UINT asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    const sourceOffset = texel * 4;
    const targetOffset = texel * 2;
    view.setUint32(
      targetOffset * Uint32Array.BYTES_PER_ELEMENT,
      level.data[sourceOffset],
      true
    );
    view.setUint32(
      (targetOffset + 1) * Uint32Array.BYTES_PER_ELEMENT,
      level.data[sourceOffset + 1],
      true
    );
  }
  return output;
}

export function createR32UintBaseLevel(source: SourceImageData): Uint32RgLevel {
  if (source.pixelFormat !== 'rgba32u' || !(source.data instanceof Uint32Array)) {
    throw new Error('PVR R32_UINT encode requires rgba32u source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR R32_UINT encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR R32_UINT encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint32Array.BYTES_PER_ELEMENT * 4,
    'PVR R32_UINT source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR R32_UINT source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR R32_UINT source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint32Array(checkedMultiply(texels, 2, 'PVR R32_UINT working sample count'));
  for (let texel = 0; texel < texels; texel += 1) {
    const sourceOffset = texel * 4;
    if (
      source.data[sourceOffset + 1] !== 0 ||
      source.data[sourceOffset + 2] !== 0 ||
      source.data[sourceOffset + 3] !== 0xffffffff
    ) {
      throw new Error(
        `PVR R32_UINT encode requires G=0/B=0/A=4294967295 at texel=${texel}, got G=${source.data[sourceOffset + 1]}/B=${source.data[sourceOffset + 2]}/A=${source.data[sourceOffset + 3]}`
      );
    }
    data[texel * 2] = source.data[sourceOffset];
  }
  return { width: source.width, height: source.height, data };
}

export function generateR32UintMipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint32RgLevel[] {
  const levels = [createR32UintBaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleRg32Uint(levels.at(-1)!));
  }
  return levels;
}

export function packR32UintLevel(level: Uint32RgLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.R32F,
    PVRChannelType.UINT
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 2; texel += 1) {
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      level.data[texel * 2],
      true
    );
  }
  return output;
}

export function packR32UintAssetLevel(level: {
  width: number;
  height: number;
  depth: number;
  data: Uint32Array;
}): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.R32F,
    PVRChannelType.UINT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth,
    'PVR R32_UINT asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      level.data[texel * 4],
      true
    );
  }
  return output;
}

export function createRg32UintBaseLevel(source: SourceImageData): Uint32RgLevel {
  if (source.pixelFormat !== 'rgba32u' || !(source.data instanceof Uint32Array)) {
    throw new Error('PVR RG32_UINT encode requires rgba32u source input');
  }
  if (source.dynamicRange !== 'sdr') {
    throw new Error('PVR RG32_UINT encode requires explicit SDR source semantics');
  }
  if (source.colorSpace !== 'linear') {
    throw new Error('PVR RG32_UINT encode requires explicit linear source color space');
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Uint32Array.BYTES_PER_ELEMENT * 4,
    'PVR RG32_UINT source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR RG32_UINT source sample count');
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR RG32_UINT source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Uint32Array(checkedMultiply(texels, 2, 'PVR RG32_UINT sample count'));
  for (let texel = 0; texel < texels; texel += 1) {
    data[texel * 2] = source.data[texel * 4];
    data[texel * 2 + 1] = source.data[texel * 4 + 1];
  }
  return { width: source.width, height: source.height, data };
}

export function exactUint32AreaAverage(
  source: Uint32RgLevel,
  targetWidth: number,
  targetHeight: number,
  targetX: number,
  targetY: number,
  channel: number
): number {
  const sourceWidth = BigInt(source.width);
  const sourceHeight = BigInt(source.height);
  const outputWidth = BigInt(targetWidth);
  const outputHeight = BigInt(targetHeight);
  const left = BigInt(targetX) * sourceWidth;
  const right = BigInt(targetX + 1) * sourceWidth;
  const top = BigInt(targetY) * sourceHeight;
  const bottom = BigInt(targetY + 1) * sourceHeight;
  const firstSourceX = Number(left / outputWidth);
  const lastSourceX = Number((right + outputWidth - 1n) / outputWidth);
  const firstSourceY = Number(top / outputHeight);
  const lastSourceY = Number((bottom + outputHeight - 1n) / outputHeight);
  let weightedSum = 0n;
  let totalWeight = 0n;

  for (let sourceY = firstSourceY; sourceY < lastSourceY; sourceY += 1) {
    const sourcePixelTop = BigInt(sourceY) * outputHeight;
    const sourcePixelBottom = BigInt(sourceY + 1) * outputHeight;
    const overlapY =
      (bottom < sourcePixelBottom ? bottom : sourcePixelBottom) -
      (top > sourcePixelTop ? top : sourcePixelTop);
    for (let sourceX = firstSourceX; sourceX < lastSourceX; sourceX += 1) {
      const sourcePixelLeft = BigInt(sourceX) * outputWidth;
      const sourcePixelRight = BigInt(sourceX + 1) * outputWidth;
      const overlapX =
        (right < sourcePixelRight ? right : sourcePixelRight) -
        (left > sourcePixelLeft ? left : sourcePixelLeft);
      const weight = overlapX * overlapY;
      const sourceOffset = (sourceY * source.width + sourceX) * 2 + channel;
      weightedSum += BigInt(source.data[sourceOffset]) * weight;
      totalWeight += weight;
    }
  }

  return Number((weightedSum * 2n + totalWeight) / (totalWeight * 2n));
}

export function roundUint32AreaAverage(
  approximate: number,
  source: Uint32RgLevel,
  targetWidth: number,
  targetHeight: number,
  targetX: number,
  targetY: number,
  channel: number
): number {
  if (source.width % targetWidth === 0 && source.height % targetHeight === 0) {
    return Math.round(approximate);
  }
  const fraction = approximate - Math.floor(approximate);
  if (Math.abs(fraction - 0.5) > 0.000_01) {
    return Math.round(approximate);
  }
  return exactUint32AreaAverage(
    source,
    targetWidth,
    targetHeight,
    targetX,
    targetY,
    channel
  );
}

export function downsampleRg32Uint(source: Uint32RgLevel): Uint32RgLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Uint32Array.BYTES_PER_ELEMENT * 2,
    'PVR RG32_UINT mip level'
  );
  const data = new Uint32Array(
    checkedMultiply(texels, 2, 'PVR RG32_UINT mip sample count')
  );
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      const sums = [0, 0];
      let totalWeight = 0;
      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 2;
          sums[0] += source.data[sourceOffset] * weight;
          sums[1] += source.data[sourceOffset + 1] * weight;
          totalWeight += weight;
        }
      }
      const outputOffset = (y * width + x) * 2;
      data[outputOffset] = roundUint32AreaAverage(
        sums[0] / totalWeight,
        source,
        width,
        height,
        x,
        y,
        0
      );
      data[outputOffset + 1] = roundUint32AreaAverage(
        sums[1] / totalWeight,
        source,
        width,
        height,
        x,
        y,
        1
      );
    }
  }
  return { width, height, data };
}

export function generateRg32UintMipChain(
  source: SourceImageData,
  generateMipmaps: boolean
): Uint32RgLevel[] {
  const levels = [createRg32UintBaseLevel(source)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleRg32Uint(levels.at(-1)!));
  }
  return levels;
}

export function packRg32UintLevel(level: Uint32RgLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG32F,
    PVRChannelType.UINT
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint32(sample * Uint32Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}
