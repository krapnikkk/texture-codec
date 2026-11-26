import type { Float32RLevel, Float32RgLevel, Float32RgbaLevel } from './model';
import type { SourceImageData } from '../../../core/index';
import { MAX_FINITE_FLOAT16 } from './policy';
import { PVRChannelType, PVRPixelFormat, PVRProtocol } from '../../../core/index';
import { assertTextureDimensions, checkedMultiply } from '../../../core/index';
import { float32ToFloat16Bits } from '../../../core/index';

export function createFloat32RgBaseLevel(
  source: SourceImageData,
  format: 'RG16F' | 'RG32F'
): Float32RgLevel {
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error(`PVR ${format} encode requires rgba32f source input`);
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

  const rg = new Float32Array(checkedMultiply(texels, 2, `PVR ${format} sample count`));
  for (let texel = 0; texel < texels; texel += 1) {
    for (let channel = 0; channel < 2; channel += 1) {
      const value = source.data[texel * 4 + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${format} source contains a non-finite sample at texel=${texel}, channel=${channel}`
        );
      }
      if (format === 'RG16F' && Math.abs(value) > MAX_FINITE_FLOAT16) {
        throw new Error(
          `PVR RG16F source sample exceeds the finite float16 range at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      rg[texel * 2 + channel] = value;
    }
    if (
      format === 'RG32F' &&
      (source.data[texel * 4 + 2] !== 0 || source.data[texel * 4 + 3] !== 1)
    ) {
      throw new Error(
        `PVR RG32F encode requires logical B=0 and opaque alpha at texel=${texel}`
      );
    }
  }
  return { width: source.width, height: source.height, data: rg };
}

export function createFloat32RBaseLevel(
  source: SourceImageData,
  format: 'R16F' | 'R32F'
): Float32RLevel {
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error(`PVR ${format} encode requires rgba32f source input`);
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

  const red = new Float32Array(texels);
  for (let texel = 0; texel < texels; texel += 1) {
    const value = source.data[texel * 4];
    if (!Number.isFinite(value)) {
      throw new Error(`PVR ${format} source contains a non-finite sample at texel=${texel}`);
    }
    if (format === 'R16F' && Math.abs(value) > MAX_FINITE_FLOAT16) {
      throw new Error(
        `PVR R16F source sample exceeds the finite float16 range at texel=${texel}: ${value}`
      );
    }
    if (
      source.data[texel * 4 + 1] !== 0 ||
      source.data[texel * 4 + 2] !== 0 ||
      source.data[texel * 4 + 3] !== 1
    ) {
      throw new Error(
        `PVR ${format} encode requires logical G=0, B=0, and opaque alpha at texel=${texel}`
      );
    }
    red[texel] = value;
  }
  return { width: source.width, height: source.height, data: red };
}

export function downsampleFloat32R(source: Float32RLevel): Float32RLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT,
    'PVR single-channel float mip level'
  );
  const data = new Float32Array(texels);
  const scaleX = source.width / width;
  const scaleY = source.height / height;
  for (let y = 0; y < height; y += 1) {
    const top = y * scaleY;
    const bottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const left = x * scaleX;
      const right = (x + 1) * scaleX;
      let sum = 0;
      let weightSum = 0;
      for (let sourceY = Math.floor(top); sourceY < Math.ceil(bottom); sourceY += 1) {
        const overlapY = Math.min(bottom, sourceY + 1) - Math.max(top, sourceY);
        for (let sourceX = Math.floor(left); sourceX < Math.ceil(right); sourceX += 1) {
          const overlapX = Math.min(right, sourceX + 1) - Math.max(left, sourceX);
          const weight = overlapX * overlapY;
          sum += source.data[sourceY * source.width + sourceX] * weight;
          weightSum += weight;
        }
      }
      data[y * width + x] = sum / weightSum;
    }
  }
  return { width, height, data };
}

export function generateFloat32RMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: 'R16F' | 'R32F'
): Float32RLevel[] {
  const levels = [createFloat32RBaseLevel(source, format)];
  while (generateMipmaps && (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)) {
    levels.push(downsampleFloat32R(levels.at(-1)!));
  }
  return levels;
}

export function packR16fLevel(level: Float32RLevel): Uint8Array {
  const output = new Uint8Array(level.data.length * Uint16Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(sample * Uint16Array.BYTES_PER_ELEMENT, float32ToFloat16Bits(level.data[sample]), true);
  }
  return output;
}

export function packR16fAssetLevel(
  level: Float32RgbaLevel & { depth?: number; }
): Uint8Array {
  const texels = level.data.length / 4;
  const output = new Uint8Array(texels * Uint16Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < texels; texel += 1) {
    view.setUint16(
      texel * Uint16Array.BYTES_PER_ELEMENT,
      float32ToFloat16Bits(level.data[texel * 4]),
      true
    );
  }
  return output;
}

export function packR32fLevel(level: Float32RLevel): Uint8Array {
  const output = new Uint8Array(level.data.length * Float32Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setFloat32(sample * Float32Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}

export function packR32fAssetLevel(
  level: Float32RgbaLevel & { depth?: number; }
): Uint8Array {
  const texels = level.data.length / 4;
  const output = new Uint8Array(texels * Float32Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < texels; texel += 1) {
    view.setFloat32(
      texel * Float32Array.BYTES_PER_ELEMENT,
      level.data[texel * 4],
      true
    );
  }
  return output;
}

export function downsampleFloat32Rg(source: Float32RgLevel): Float32RgLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(width, height, 1, 8, 'PVR RG16F mip level');
  const data = new Float32Array(checkedMultiply(texels, 2, 'PVR RG16F mip sample count'));
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      let totalWeight = 0;
      let red = 0;
      let green = 0;

      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 2;
          red += source.data[sourceOffset] * weight;
          green += source.data[sourceOffset + 1] * weight;
          totalWeight += weight;
        }
      }

      const outputOffset = (y * width + x) * 2;
      data[outputOffset] = red / totalWeight;
      data[outputOffset + 1] = green / totalWeight;
    }
  }

  return { width, height, data };
}

export function generateFloat32RgMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  format: 'RG16F' | 'RG32F'
): Float32RgLevel[] {
  const levels = [createFloat32RgBaseLevel(source, format)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleFloat32Rg(levels.at(-1)!));
  }
  return levels;
}

export function packRg16fLevel(level: Float32RgLevel): Uint8Array {
  const expectedBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG16F,
    PVRChannelType.FLOAT
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(sample * 2, float32ToFloat16Bits(level.data[sample]), true);
  }
  return output;
}

export function packRg16fAssetLevel(
  level: Float32RgbaLevel & { depth?: number; }
): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RG16F,
    PVRChannelType.FLOAT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth ?? 1,
    'PVR RG16F asset level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    const sourceOffset = texel * 4;
    const targetOffset = texel * 2;
    view.setUint16(
      targetOffset * Uint16Array.BYTES_PER_ELEMENT,
      float32ToFloat16Bits(level.data[sourceOffset]),
      true
    );
    view.setUint16(
      (targetOffset + 1) * Uint16Array.BYTES_PER_ELEMENT,
      float32ToFloat16Bits(level.data[sourceOffset + 1]),
      true
    );
  }
  return output;
}

export function packRg32fLevel(level: Float32RgLevel): Uint8Array {
  const output = new Uint8Array(level.data.length * Float32Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setFloat32(sample * Float32Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}

export function packRg32fAssetLevel(
  level: Float32RgbaLevel & { depth?: number; }
): Uint8Array {
  const texels = level.data.length / 4;
  const output = new Uint8Array(texels * 2 * Float32Array.BYTES_PER_ELEMENT);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < texels; texel += 1) {
    const targetOffset = texel * 2 * Float32Array.BYTES_PER_ELEMENT;
    view.setFloat32(targetOffset, level.data[texel * 4], true);
    view.setFloat32(
      targetOffset + Float32Array.BYTES_PER_ELEMENT,
      level.data[texel * 4 + 1],
      true
    );
  }
  return output;
}

export function createRgba32fBaseLevel(
  source: SourceImageData,
  targetFormat: 'RGB16F' | 'RGB32F' | 'RGBA16F' | 'RGBA32F' = 'RGBA32F'
): Float32RgbaLevel {
  if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
    throw new Error(`PVR ${targetFormat} encode requires rgba32f source input`);
  }
  if (source.dynamicRange !== 'hdr') {
    throw new Error(`PVR ${targetFormat} encode requires explicit HDR source semantics`);
  }
  if (source.colorSpace !== 'linear') {
    throw new Error(`PVR ${targetFormat} encode requires explicit linear source color space`);
  }

  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${targetFormat} source`
  );
  const expectedSamples = checkedMultiply(
    texels,
    4,
    `PVR ${targetFormat} source sample count`
  );
  if (source.data.length !== expectedSamples) {
    throw new Error(
      `PVR ${targetFormat} source size mismatch: expected ${expectedSamples} samples, got ${source.data.length}`
    );
  }

  const data = new Float32Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    for (let channel = 0; channel < 4; channel += 1) {
      const value = source.data[offset + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR ${targetFormat} source contains a non-finite sample at texel=${texel}, channel=${channel}`
        );
      }
      if (
        (targetFormat === 'RGB16F' || targetFormat === 'RGBA16F') &&
        Math.abs(value) > MAX_FINITE_FLOAT16
      ) {
        throw new Error(
          `PVR ${targetFormat} source sample exceeds the finite float16 range at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      if (channel === 3 && (value < 0 || value > 1)) {
        throw new Error(
          `PVR ${targetFormat} source alpha must be within 0..1 at texel=${texel}: ${value}`
        );
      }
      if ((targetFormat === 'RGB16F' || targetFormat === 'RGB32F') && channel === 3 && value !== 1) {
        throw new Error(
          `PVR ${targetFormat} encode requires opaque alpha at texel=${texel}: ${value}`
        );
      }
      data[offset + channel] = value;
    }
  }
  return { width: source.width, height: source.height, data };
}

export function downsampleRgba32fStraight(source: Float32RgbaLevel): Float32RgbaLevel {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    'PVR RGBA32F mip level'
  );
  const data = new Float32Array(
    checkedMultiply(texels, 4, 'PVR RGBA32F mip sample count')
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
      let alphaWeight = 0;

      for (let sourceY = Math.floor(sourceTop); sourceY < Math.ceil(sourceBottom); sourceY += 1) {
        const overlapY = Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = Math.floor(sourceLeft); sourceX < Math.ceil(sourceRight); sourceX += 1) {
          const overlapX = Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 4;
          const weightedAlpha = weight * source.data[sourceOffset + 3];
          for (let channel = 0; channel < 3; channel += 1) {
            sums[channel] += source.data[sourceOffset + channel] * weightedAlpha;
          }
          alphaWeight += weightedAlpha;
          totalWeight += weight;
        }
      }

      const outputOffset = (y * width + x) * 4;
      if (alphaWeight > 0) {
        for (let channel = 0; channel < 3; channel += 1) {
          data[outputOffset + channel] = sums[channel] / alphaWeight;
        }
      }
      data[outputOffset + 3] = alphaWeight / totalWeight;
    }
  }

  return { width, height, data };
}

export function generateRgba32fMipChain(
  source: SourceImageData,
  generateMipmaps: boolean,
  targetFormat: 'RGB16F' | 'RGB32F' | 'RGBA16F' | 'RGBA32F' = 'RGBA32F'
): Float32RgbaLevel[] {
  const levels = [createRgba32fBaseLevel(source, targetFormat)];
  while (
    generateMipmaps &&
    (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1)
  ) {
    levels.push(downsampleRgba32fStraight(levels.at(-1)!));
  }
  return levels;
}

export function packRgb16fLevel(level: Float32RgbaLevel & { depth?: number; }): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RGB16F,
    PVRChannelType.FLOAT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth ?? 1,
    'PVR RGB16F level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      view.setUint16(
        (texel * 3 + channel) * Uint16Array.BYTES_PER_ELEMENT,
        float32ToFloat16Bits(level.data[texel * 4 + channel]),
        true
      );
    }
  }
  return output;
}

export function packRgb32fLevel(level: Float32RgbaLevel & { depth?: number; }): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RGB32F,
    PVRChannelType.FLOAT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth ?? 1,
    'PVR RGB32F level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < level.data.length / 4; texel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      view.setFloat32(
        (texel * 3 + channel) * Float32Array.BYTES_PER_ELEMENT,
        level.data[texel * 4 + channel],
        true
      );
    }
  }
  return output;
}

export function packRgba16fLevel(level: Float32RgbaLevel & { depth?: number; }): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RGBA16F,
    PVRChannelType.FLOAT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth ?? 1,
    'PVR RGBA16F level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setUint16(
      sample * Uint16Array.BYTES_PER_ELEMENT,
      float32ToFloat16Bits(level.data[sample]),
      true
    );
  }
  return output;
}

export function packRgba32fLevel(level: Float32RgbaLevel & { depth?: number; }): Uint8Array {
  const sliceBytes = PVRProtocol.calculateSurfaceByteLength(
    level.width,
    level.height,
    PVRPixelFormat.RGBA32F,
    PVRChannelType.FLOAT
  );
  const expectedBytes = checkedMultiply(
    sliceBytes,
    level.depth ?? 1,
    'PVR RGBA32F level byte length'
  );
  const output = new Uint8Array(expectedBytes);
  const view = new DataView(output.buffer);
  for (let sample = 0; sample < level.data.length; sample += 1) {
    view.setFloat32(sample * Float32Array.BYTES_PER_ELEMENT, level.data[sample], true);
  }
  return output;
}
