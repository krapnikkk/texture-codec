import type { PVRFormatInfo } from '../../core/index';
import { float16BitsToFloat32 } from '../../core/index';
import { checkedMultiply } from '../../core/index';

export type PVRPackedFloatFormat = 'B10G11R11_UFLOAT' | 'RGB9E5_UFLOAT';

export interface PVRPackedFloatDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'float';
  data: Float32Array;
}

const float32Value = new Float32Array(1);
const float32Bits = new Uint32Array(float32Value.buffer);

function roundShiftRightToEven(value: number, shift: number): number {
  const divisor = 2 ** shift;
  const quotient = Math.floor(value / divisor);
  const remainder = value - quotient * divisor;
  const midpoint = divisor / 2;
  return remainder > midpoint || (remainder === midpoint && quotient % 2 === 1)
    ? quotient + 1
    : quotient;
}

function encodeUnsignedMiniFloat(value: number, mantissaBits: 5 | 6): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`PVR B10G11R11_UFLOAT source sample must be finite and non-negative: ${value}`);
  }
  if (value === 0) {
    return 0;
  }

  float32Value[0] = value;
  const bits = float32Bits[0];
  const exponent = (bits >>> 23) & 0xff;
  if (exponent === 0) {
    return 0;
  }

  let targetExponent = exponent - 127 + 15;
  const significand = 0x800000 | (bits & 0x7fffff);
  if (targetExponent <= 0) {
    const roundedSubnormal = roundShiftRightToEven(
      significand,
      23 - mantissaBits + 1 - targetExponent
    );
    return Math.min(roundedSubnormal, 1 << mantissaBits);
  }

  let roundedSignificand = roundShiftRightToEven(significand, 23 - mantissaBits);
  if (roundedSignificand === 1 << (mantissaBits + 1)) {
    roundedSignificand = 1 << mantissaBits;
    targetExponent += 1;
  }
  if (targetExponent >= 0x1f) {
    throw new Error(
      `PVR B10G11R11_UFLOAT source sample rounds outside the finite range: ${value}`
    );
  }
  return (targetExponent << mantissaBits) | (roundedSignificand & ((1 << mantissaBits) - 1));
}

export function encodePVRB10G11R11Level(
  data: Float32Array,
  width: number,
  height: number
): Uint8Array {
  const texels = checkedMultiply(width, height, 'PVR B10G11R11_UFLOAT texel count');
  const expectedSamples = checkedMultiply(texels, 4, 'PVR B10G11R11_UFLOAT sample count');
  if (data.length !== expectedSamples) {
    throw new Error(
      `PVR B10G11R11_UFLOAT source size mismatch: expected ${expectedSamples} samples, got ${data.length}`
    );
  }
  const output = new Uint8Array(
    checkedMultiply(
      texels,
      Uint32Array.BYTES_PER_ELEMENT,
      'PVR B10G11R11_UFLOAT byte length'
    )
  );
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    const red = encodeUnsignedMiniFloat(data[offset], 6);
    const green = encodeUnsignedMiniFloat(data[offset + 1], 6);
    const blue = encodeUnsignedMiniFloat(data[offset + 2], 5);
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      red | (green << 11) | (blue << 22),
      true
    );
  }
  return output;
}

const MAX_RGB9E5_VALUE = 65_408;

function encodeRgb9e5Texel(red: number, green: number, blue: number): number {
  const values = [red, green, blue] as const;
  for (let channel = 0; channel < values.length; channel += 1) {
    const value = values[channel];
    if (!Number.isFinite(value) || value < 0 || value > MAX_RGB9E5_VALUE) {
      throw new Error(
        `PVR RGB9E5_UFLOAT source RGB sample must be finite and within 0..${MAX_RGB9E5_VALUE} at channel=${channel}: ${value}`
      );
    }
  }

  const maximum = Math.max(red, green, blue);
  let sharedExponent =
    Math.max(-16, maximum === 0 ? Number.NEGATIVE_INFINITY : Math.floor(Math.log2(maximum))) +
    16;
  let scale = 2 ** (sharedExponent - 15 - 9);

  // Khronos RGB9_E5 promotes the shared exponent when rounding the largest
  // mantissa would overflow its 9-bit field.
  if (Math.floor(maximum / scale + 0.5) === 0x200) {
    scale *= 2;
    sharedExponent += 1;
  }

  const redMantissa = Math.floor(red / scale + 0.5);
  const greenMantissa = Math.floor(green / scale + 0.5);
  const blueMantissa = Math.floor(blue / scale + 0.5);
  return (
    redMantissa |
    (greenMantissa << 9) |
    (blueMantissa << 18) |
    (sharedExponent << 27)
  ) >>> 0;
}

export function encodePVRRGB9E5Level(
  data: Float32Array,
  width: number,
  height: number
): Uint8Array {
  const texels = checkedMultiply(width, height, 'PVR RGB9E5_UFLOAT texel count');
  const expectedSamples = checkedMultiply(texels, 4, 'PVR RGB9E5_UFLOAT sample count');
  if (data.length !== expectedSamples) {
    throw new Error(
      `PVR RGB9E5_UFLOAT source size mismatch: expected ${expectedSamples} samples, got ${data.length}`
    );
  }
  const output = new Uint8Array(
    checkedMultiply(texels, Uint32Array.BYTES_PER_ELEMENT, 'PVR RGB9E5_UFLOAT byte length')
  );
  const view = new DataView(output.buffer);
  for (let texel = 0; texel < texels; texel += 1) {
    const offset = texel * 4;
    view.setUint32(
      texel * Uint32Array.BYTES_PER_ELEMENT,
      encodeRgb9e5Texel(data[offset], data[offset + 1], data[offset + 2]),
      true
    );
  }
  return output;
}

function decodeB10G11R11(raw: number): readonly [number, number, number] {
  const blue = float16BitsToFloat32((raw >>> 17) & 0x7fe0);
  const green = float16BitsToFloat32((raw >>> 7) & 0x7ff0);
  const red = float16BitsToFloat32((raw << 4) & 0x7ff0);
  return [red, green, blue];
}

function decodeRgb9e5(raw: number): readonly [number, number, number] {
  const scale = 2 ** (((raw >>> 27) & 0x1f) - 15 - 9);
  return [
    (raw & 0x1ff) * scale,
    ((raw >>> 9) & 0x1ff) * scale,
    ((raw >>> 18) & 0x1ff) * scale,
  ];
}

export function decodePVRPackedFloatSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  formatInfo: PVRFormatInfo
): PVRPackedFloatDecodedLevel {
  const format = formatInfo.name as PVRPackedFloatFormat;
  if (format !== 'B10G11R11_UFLOAT' && format !== 'RGB9E5_UFLOAT') {
    throw new Error(`Unsupported PVR packed float format: ${formatInfo.name}`);
  }

  const texelsPerSlice = checkedMultiply(width, height, 'PVR packed float slice texel count');
  const expectedSliceBytes = checkedMultiply(
    texelsPerSlice,
    Uint32Array.BYTES_PER_ELEMENT,
    'PVR packed float slice byte length'
  );
  const output = new Float32Array(
    checkedMultiply(
      checkedMultiply(texelsPerSlice, payloads.length, 'PVR packed float texel count'),
      4,
      'PVR packed float RGBA sample count'
    )
  );

  for (let slice = 0; slice < payloads.length; slice += 1) {
    const payload = payloads[slice];
    if (payload.byteLength !== expectedSliceBytes) {
      throw new Error(
        `PVR packed float slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
      );
    }
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    for (let texel = 0; texel < texelsPerSlice; texel += 1) {
      const raw = view.getUint32(texel * Uint32Array.BYTES_PER_ELEMENT, true);
      const [red, green, blue] =
        format === 'B10G11R11_UFLOAT' ? decodeB10G11R11(raw) : decodeRgb9e5(raw);
      if (![red, green, blue].every(Number.isFinite)) {
        throw new Error(
          `PVR ${format} payload contains a non-finite sample at slice=${slice}, texel=${texel}`
        );
      }
      const outputOffset = (slice * texelsPerSlice + texel) * 4;
      output[outputOffset] = red;
      output[outputOffset + 1] = green;
      output[outputOffset + 2] = blue;
      output[outputOffset + 3] = 1;
    }
  }

  return { pixelFormat: 'rgba32f', channelType: 'float', data: output };
}

export function convertPVRPackedFloatLevelToRGBA8(
  level: PVRPackedFloatDecodedLevel
): Uint8Array {
  const output = new Uint8Array(level.data.length);
  for (let index = 0; index < level.data.length; index += 1) {
    output[index] = Math.round(Math.max(0, Math.min(1, level.data[index])) * 255);
  }
  return output;
}
