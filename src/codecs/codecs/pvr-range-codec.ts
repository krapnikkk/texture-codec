import type {
  DecodedPixelFormat,
  TextureChannelType,
} from '../../core/index';
import { assertTextureDimensions, checkedMultiply } from '../../core/index';
import { PVR_RANGE_CERTIFIED_FORMATS } from '../../core/index';

export type PVRRangeFormat = (typeof PVR_RANGE_CERTIFIED_FORMATS)[number];

export interface PVRRangeDecodedLevel {
  pixelFormat: DecodedPixelFormat;
  channelType: TextureChannelType;
  data: Float32Array;
}

/**
 * Encode one linear HDR level using Arm's pinned RGBM reference quantizer.
 * The minimum multiplier byte is 1, matching the externally certified Tacent
 * corpus and avoiding a zero multiplier that downstream compressors may clamp.
 */
export function encodePVRRGBMLevel(
  data: Float32Array,
  width: number,
  height: number,
  maxRange: number
): Uint8Array {
  if (!Number.isFinite(maxRange) || maxRange < 1) {
    throw new Error(`Invalid PVR RGBM max range: ${maxRange}`);
  }

  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    'PVR RGBM source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR RGBM source sample count');
  if (data.length !== expectedSamples) {
    throw new Error(
      `PVR RGBM source size mismatch: expected ${expectedSamples} samples, got ${data.length}`
    );
  }

  const output = new Uint8Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = data[offset + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR RGBM source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      if (value < 0 || value > maxRange) {
        throw new Error(
          `PVR RGBM source RGB sample must be within 0..${maxRange} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
    }

    const red = Math.fround(data[offset] / maxRange);
    const green = Math.fround(data[offset + 1] / maxRange);
    const blue = Math.fround(data[offset + 2] / maxRange);
    const maximum = Math.max(red, green, blue);

    const multiplierByte = Math.max(
      1,
      Math.min(255, Math.ceil(Math.fround(maximum * 255)))
    );
    const multiplier = Math.fround(multiplierByte / 255);
    output[offset] = Math.trunc(
      Math.fround(Math.min(1, Math.fround(red / multiplier)) * 255)
    );
    output[offset + 1] = Math.trunc(
      Math.fround(Math.min(1, Math.fround(green / multiplier)) * 255)
    );
    output[offset + 2] = Math.trunc(
      Math.fround(Math.min(1, Math.fround(blue / multiplier)) * 255)
    );
    output[offset + 3] = multiplierByte;
  }

  return output;
}

/**
 * Encode one linear HDR level using the LinearToRGBD transform pinned from
 * Three.js r92 (commit 6697b233c419bde826fcde50697929dbf860f367).
 *
 * The upstream shader returns normalized floats. This CPU implementation
 * makes the render-target boundary explicit by rounding each component to the
 * nearest 8-bit UNORM value. Black uses D=255, matching the upstream formula's
 * saturated maxRange / 0 result while preserving an exact black decode.
 */
export function encodePVRRGBDLevel(
  data: Float32Array,
  width: number,
  height: number,
  maxRange: number
): Uint8Array {
  if (!Number.isFinite(maxRange) || maxRange < 1) {
    throw new Error(`Invalid PVR RGBD max range: ${maxRange}`);
  }

  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    'PVR RGBD source'
  );
  const expectedSamples = checkedMultiply(texels, 4, 'PVR RGBD source sample count');
  if (data.length !== expectedSamples) {
    throw new Error(
      `PVR RGBD source size mismatch: expected ${expectedSamples} samples, got ${data.length}`
    );
  }

  const output = new Uint8Array(expectedSamples);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    let maximum = 0;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = data[offset + channel];
      if (!Number.isFinite(value)) {
        throw new Error(
          `PVR RGBD source contains a non-finite RGB sample at texel=${texel}, channel=${channel}`
        );
      }
      if (value < 0 || value > maxRange) {
        throw new Error(
          `PVR RGBD source RGB sample must be within 0..${maxRange} at texel=${texel}, channel=${channel}: ${value}`
        );
      }
      maximum = Math.max(maximum, value);
    }

    const divisorByte = maximum === 0
      ? 255
      : Math.min(255, Math.max(1, Math.floor(Math.fround(maxRange / maximum))));
    const divisor = Math.fround(divisorByte / 255);
    const inverseRangeScale = Math.fround(255 / maxRange);
    const scale = Math.fround(divisor * inverseRangeScale);
    for (let channel = 0; channel < 3; channel += 1) {
      const normalized = Math.fround(data[offset + channel] * scale);
      output[offset + channel] = Math.max(
        0,
        Math.min(255, Math.round(Math.fround(normalized * 255)))
      );
    }
    output[offset + 3] = divisorByte;
  }

  return output;
}

export function decodePVRRangeSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  format: PVRRangeFormat,
  maxRange: number
): PVRRangeDecodedLevel {
  if (!Number.isFinite(maxRange) || maxRange < 1) {
    throw new Error(`Invalid PVR ${format} max range: ${maxRange}`);
  }

  const texelsPerSlice = checkedMultiply(width, height, `PVR ${format} slice texel count`);
  const expectedSliceBytes = checkedMultiply(
    texelsPerSlice,
    4,
    `PVR ${format} slice byte length`
  );
  for (const payload of payloads) {
    if (payload.byteLength !== expectedSliceBytes) {
      throw new Error(
        `PVR ${format} slice size mismatch: expected ${expectedSliceBytes} bytes, ` +
          `got ${payload.byteLength}`
      );
    }
  }

  const texelCount = checkedMultiply(
    texelsPerSlice,
    payloads.length,
    `PVR ${format} level texel count`
  );
  const output = new Float32Array(
    checkedMultiply(texelCount, 4, `PVR ${format} RGBA32F sample count`)
  );

  for (let slice = 0; slice < payloads.length; slice += 1) {
    const payload = payloads[slice];
    for (let texel = 0; texel < texelsPerSlice; texel += 1) {
      const inputOffset = texel * 4;
      const outputOffset = (slice * texelsPerSlice + texel) * 4;
      let red = Math.fround(payload[inputOffset] / 255);
      let green = Math.fround(payload[inputOffset + 1] / 255);
      let blue = Math.fround(payload[inputOffset + 2] / 255);
      const rangeChannel = Math.fround(payload[inputOffset + 3] / 255);

      if (format === 'RGBM') {
        const multiplier = Math.fround(rangeChannel * maxRange);
        red = Math.fround(red * multiplier);
        green = Math.fround(green * multiplier);
        blue = Math.fround(blue * multiplier);
      } else if (rangeChannel === 0) {
        red = 0;
        green = 0;
        blue = 0;
      } else {
        const divisor = Math.fround(Math.fround(maxRange / 255) / rangeChannel);
        red = Math.fround(red * divisor);
        green = Math.fround(green * divisor);
        blue = Math.fround(blue * divisor);
      }

      if (!Number.isFinite(red) || !Number.isFinite(green) || !Number.isFinite(blue)) {
        throw new Error(
          `PVR ${format} decode produced a non-finite sample at ` +
            `slice=${slice}, texel=${texel}`
        );
      }
      output[outputOffset] = red;
      output[outputOffset + 1] = green;
      output[outputOffset + 2] = blue;
      output[outputOffset + 3] = 1;
    }
  }

  return {
    pixelFormat: 'rgba32f',
    channelType: 'float',
    data: output,
  };
}
