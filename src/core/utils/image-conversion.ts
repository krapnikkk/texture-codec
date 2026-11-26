/**
 * 图像数据转换工具函数
 *
 * 提供常见的图像格式转换功能，被 compressors 和 decompressors 共享使用
 */

// Conversion helpers are synchronous, so one module-local 4-byte scratch can
// safely serve every sample without creating millions of short-lived views.
const floatBitScratchBuffer = new ArrayBuffer(Float32Array.BYTES_PER_ELEMENT);
const float32BitScratch = new Float32Array(floatBitScratchBuffer);
const uint32BitScratch = new Uint32Array(floatBitScratchBuffer);

/**
 * 将 RGBA 数据转换为 RGB
 * @param rgba - RGBA 图像数据
 * @returns RGB 图像数据
 */
export function rgbaToRgb(rgba: Uint8Array): Uint8Array {
  const pixelCount = rgba.length / 4;
  const rgb = new Uint8Array(pixelCount * 3);

  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i]; // R
    rgb[j + 1] = rgba[i + 1]; // G
    rgb[j + 2] = rgba[i + 2]; // B
  }

  return rgb;
}

/**
 * 将 RGB 数据转换为 RGBA
 * @param rgb - RGB 图像数据
 * @param alpha - Alpha 值 (默认 255)
 * @returns RGBA 图像数据
 */
export function rgbToRgba(rgb: Uint8Array, alpha: number = 255): Uint8Array {
  const pixelCount = rgb.length / 3;
  const rgba = new Uint8Array(pixelCount * 4);

  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    rgba[j] = rgb[i]; // R
    rgba[j + 1] = rgb[i + 1]; // G
    rgba[j + 2] = rgb[i + 2]; // B
    rgba[j + 3] = alpha; // A
  }

  return rgba;
}

/**
 * 提取单个通道数据
 * @param rgba - RGBA 图像数据
 * @param channel - 通道索引 (0=R, 1=G, 2=B, 3=A)
 * @returns 单通道数据
 */
export function extractChannel(rgba: Uint8Array, channel: number): Uint8Array {
  const pixelCount = rgba.length / 4;
  const channelData = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    channelData[i] = rgba[i * 4 + channel];
  }

  return channelData;
}

/**
 * 提取 RG 双通道数据
 * @param rgba - RGBA 图像数据
 * @returns RG 双通道数据
 */
export function extractRGChannels(rgba: Uint8Array): Uint8Array {
  const pixelCount = rgba.length / 4;
  const rgData = new Uint8Array(pixelCount * 2);

  for (let i = 0; i < pixelCount; i++) {
    rgData[i * 2] = rgba[i * 4]; // R
    rgData[i * 2 + 1] = rgba[i * 4 + 1]; // G
  }

  return rgData;
}

/**
 * 将 16-bit 单通道数据转换为 RGBA8
 * @param r16Data - 16-bit R 通道数据
 * @returns RGBA8 图像数据
 */
export function r16ToRgba(r16Data: Uint8Array): Uint8Array {
  const pixelCount = r16Data.length / 2;
  const rgba = new Uint8Array(pixelCount * 4);
  const view = new DataView(r16Data.buffer, r16Data.byteOffset, r16Data.byteLength);

  for (let i = 0; i < pixelCount; i++) {
    // ETCPACK emits PGM-compatible 16-bit samples in big-endian byte order.
    const value16 = view.getUint16(i * 2, false);
    // Convert 16-bit to 8-bit (simple downscale)
    const value8 = Math.floor(value16 / 257); // 257 = 65535 / 255

    rgba[i * 4] = value8; // R
    rgba[i * 4 + 1] = value8; // G (duplicate for grayscale)
    rgba[i * 4 + 2] = value8; // B (duplicate for grayscale)
    rgba[i * 4 + 3] = 255; // A
  }

  return rgba;
}

/**
 * 将 16-bit 双通道数据转换为 RGBA8
 * @param rg16Data - 16-bit RG 双通道数据
 * @returns RGBA8 图像数据
 */
export function rg16ToRgba(rg16Data: Uint8Array): Uint8Array {
  const pixelCount = rg16Data.length / 4; // 每个像素 4 字节 (R16 + G16)
  const rgba = new Uint8Array(pixelCount * 4);
  const view = new DataView(rg16Data.buffer, rg16Data.byteOffset, rg16Data.byteLength);

  for (let i = 0; i < pixelCount; i++) {
    // ETCPACK emits both PGM-compatible channels in big-endian byte order.
    const r16 = view.getUint16(i * 4, false);
    const g16 = view.getUint16(i * 4 + 2, false);

    // Convert 16-bit to 8-bit (simple downscale)
    const r8 = Math.floor(r16 / 257); // 257 = 65535 / 255
    const g8 = Math.floor(g16 / 257);

    rgba[i * 4] = r8; // R
    rgba[i * 4 + 1] = g8; // G
    rgba[i * 4 + 2] = 0; // B (not used in normal maps)
    rgba[i * 4 + 3] = 255; // A
  }

  return rgba;
}

/**
 * 将 RGBA uint8 转换为 float RGB（用于 BC6H 等 HDR 格式）
 * @param rgbaData - RGBA uint8 数据
 * @param width - 图像宽度
 * @param height - 图像高度
 * @returns Float32Array RGB 数据 [0-1]
 */
export function convertToFloatRGB(
  rgbaData: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const pixelCount = width * height;
  const floatData = new Float32Array(pixelCount * 3);

  for (let i = 0; i < pixelCount; i++) {
    const rgbaIdx = i * 4;
    const rgbIdx = i * 3;

    // 将 uint8 [0-255] 转换为 float [0-1]
    floatData[rgbIdx + 0] = rgbaData[rgbaIdx + 0] / 255.0;
    floatData[rgbIdx + 1] = rgbaData[rgbaIdx + 1] / 255.0;
    floatData[rgbIdx + 2] = rgbaData[rgbaIdx + 2] / 255.0;
  }

  return floatData;
}

export function convertFloatRgbaToFloatRgb(
  rgbaData: Float32Array,
  width: number,
  height: number
): Float32Array {
  const pixelCount = width * height;
  const floatData = new Float32Array(pixelCount * 3);

  for (let i = 0; i < pixelCount; i++) {
    const rgbaIdx = i * 4;
    const rgbIdx = i * 3;
    floatData[rgbIdx + 0] = rgbaData[rgbaIdx + 0];
    floatData[rgbIdx + 1] = rgbaData[rgbaIdx + 1];
    floatData[rgbIdx + 2] = rgbaData[rgbaIdx + 2];
  }

  return floatData;
}

export function convertRgba8ToFloatRgba(
  rgbaData: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const pixelCount = width * height;
  const floatData = new Float32Array(pixelCount * 4);

  for (let i = 0; i < pixelCount; i++) {
    const rgbaIdx = i * 4;
    floatData[rgbaIdx + 0] = rgbaData[rgbaIdx + 0] / 255.0;
    floatData[rgbaIdx + 1] = rgbaData[rgbaIdx + 1] / 255.0;
    floatData[rgbaIdx + 2] = rgbaData[rgbaIdx + 2] / 255.0;
    floatData[rgbaIdx + 3] = rgbaData[rgbaIdx + 3] / 255.0;
  }

  return floatData;
}

// IEEE 754 half-float pack/unpack helpers for HDR container paths.
export function float32ToFloat16Bits(value: number): number {
  if (Number.isNaN(value)) {
    return 0x7e00;
  }

  if (value === Infinity) {
    return 0x7c00;
  }

  if (value === -Infinity) {
    return 0xfc00;
  }

  float32BitScratch[0] = value;

  const bits = uint32BitScratch[0];
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff;
  const mantissa = bits & 0x7fffff;

  if (exponent === 0) {
    return sign;
  }

  if (exponent === 0xff) {
    return sign | (mantissa ? 0x7e00 : 0x7c00);
  }

  let halfExponent = exponent - 127 + 15;

  if (halfExponent >= 0x1f) {
    return sign | 0x7c00;
  }

  if (halfExponent <= 0) {
    if (halfExponent < -10) {
      return sign;
    }

    let subnormalMantissa = (mantissa | 0x800000) >> (1 - halfExponent);
    if (subnormalMantissa & 0x00001000) {
      subnormalMantissa += 0x00002000;
    }
    return sign | (subnormalMantissa >> 13);
  }

  let roundedMantissa = mantissa;
  if (roundedMantissa & 0x00001000) {
    roundedMantissa += 0x00002000;
    if (roundedMantissa & 0x00800000) {
      roundedMantissa = 0;
      halfExponent += 1;
      if (halfExponent >= 0x1f) {
        return sign | 0x7c00;
      }
    }
  }

  return sign | (halfExponent << 10) | (roundedMantissa >> 13);
}

export function float16BitsToFloat32(bits: number): number {
  const sign = (bits & 0x8000) << 16;
  let exponent = (bits >>> 10) & 0x1f;
  let mantissa = bits & 0x03ff;

  if (exponent === 0) {
    if (mantissa === 0) {
      uint32BitScratch[0] = sign;
      return float32BitScratch[0];
    }

    exponent = 1;
    while ((mantissa & 0x0400) === 0) {
      mantissa <<= 1;
      exponent -= 1;
    }
    mantissa &= 0x03ff;
    exponent = exponent + (127 - 15);
    uint32BitScratch[0] = sign | (exponent << 23) | (mantissa << 13);
    return float32BitScratch[0];
  }

  if (exponent === 0x1f) {
    uint32BitScratch[0] = sign | 0x7f800000 | (mantissa << 13);
    return float32BitScratch[0];
  }

  exponent = exponent + (127 - 15);
  uint32BitScratch[0] = sign | (exponent << 23) | (mantissa << 13);
  return float32BitScratch[0];
}

export function packFloat32RgbaToFloat16Bytes(
  rgbaData: Float32Array,
  width: number,
  height: number
): Uint8Array {
  const pixelCount = width * height;
  const expectedLength = pixelCount * 4;
  if (rgbaData.length !== expectedLength) {
    throw new Error(
      `Float32 RGBA length mismatch: expected=${expectedLength}, actual=${rgbaData.length}`
    );
  }

  const output = new Uint8Array(expectedLength * 2);
  const view = new DataView(output.buffer);
  for (let i = 0; i < rgbaData.length; i += 1) {
    view.setUint16(i * 2, float32ToFloat16Bits(rgbaData[i]), true);
  }
  return output;
}

export function unpackFloat16RgbaBytesToFloat32(
  rgba16Data: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const pixelCount = width * height;
  const expectedLength = pixelCount * 4 * 2;
  if (rgba16Data.length !== expectedLength) {
    throw new Error(
      `Float16 RGBA byte length mismatch: expected=${expectedLength}, actual=${rgba16Data.length}`
    );
  }

  const output = new Float32Array(pixelCount * 4);
  const view = new DataView(rgba16Data.buffer, rgba16Data.byteOffset, rgba16Data.byteLength);
  for (let i = 0; i < output.length; i += 1) {
    output[i] = float16BitsToFloat32(view.getUint16(i * 2, true));
  }
  return output;
}
