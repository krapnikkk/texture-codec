import type { SourceImageData } from '../types/texture';
import {
  assertAllocationByteLength,
  assertTextureDimensions,
  checkedMultiply,
} from './texture-limits';

const SOURCE_PIXEL_LAYOUTS = {
  rgba8: { constructor: Uint8Array, bytesPerSample: 1 },
  rgba16: { constructor: Uint16Array, bytesPerSample: 2 },
  rgba32f: { constructor: Float32Array, bytesPerSample: 4 },
  rgba32u: { constructor: Uint32Array, bytesPerSample: 4 },
} as const;

export function assertSourceImageDataLayout(source: SourceImageData, label = 'Source image'): void {
  const layout = SOURCE_PIXEL_LAYOUTS[source.pixelFormat];
  const { texels } = assertTextureDimensions(
    source.width,
    source.height,
    1,
    layout.bytesPerSample * 4,
    label
  );
  const expectedSamples = checkedMultiply(texels, 4, `${label} sample count`);
  if (!(source.data instanceof layout.constructor) || source.data.length !== expectedSamples) {
    throw new Error(
      `${label} ${source.pixelFormat} layout mismatch: expected ${expectedSamples} samples in ` +
        `${layout.constructor.name}, got ${source.data.length} samples in ${source.data.constructor.name}`
    );
  }
}

export function normalizeHdrFloatPixelsToRgba32f(
  data: Float32Array,
  width: number,
  height: number,
  label = 'HDR source image'
): Float32Array {
  const { texels } = assertTextureDimensions(width, height, 1, 16, label);
  assertAllocationByteLength(data.byteLength, `${label} pixels`);
  const rgbSamples = checkedMultiply(texels, 3, `${label} RGB sample count`);
  const rgbaSamples = checkedMultiply(texels, 4, `${label} RGBA sample count`);
  if (data.length === rgbaSamples) {
    return data;
  }
  if (data.length !== rgbSamples) {
    throw new Error(
      `${label} pixel layout mismatch: expected ${rgbSamples} RGB or ${rgbaSamples} RGBA samples, ` +
        `got ${data.length}`
    );
  }

  const rgba = new Float32Array(rgbaSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    const rgbOffset = texel * 3;
    const rgbaOffset = texel * 4;
    rgba[rgbaOffset] = data[rgbOffset];
    rgba[rgbaOffset + 1] = data[rgbOffset + 1];
    rgba[rgbaOffset + 2] = data[rgbOffset + 2];
    rgba[rgbaOffset + 3] = 1;
  }
  return rgba;
}
