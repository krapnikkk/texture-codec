/**
 * RAW 格式处理器（未压缩格式）
 *
 * 支持的格式：
 * - 8-bit: R8, RG8, RGB8, RGBA8
 * - 16-bit: R16, RG16, RGB16, RGBA16
 * - 16-bit Float: R16F, RG16F, RGB16F, RGBA16F
 * - 32-bit Float: R32F, RG32F, RGB32F, RGBA32F
 *
 * 注意：这不是真正的"压缩"，而是格式转换
 */

import type {
  ICompressor,
  CompressOptions,
  CompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';

const rawFloatBitScratchBuffer = new ArrayBuffer(Float32Array.BYTES_PER_ELEMENT);
const rawFloat32BitScratch = new Float32Array(rawFloatBitScratchBuffer);
const rawInt32BitScratch = new Int32Array(rawFloatBitScratchBuffer);

export class RAWCompressor implements ICompressor {
  readonly algorithmName = 'RAW';

  readonly supportedFormats = [
    // 8-bit formats
    'R8',
    'RG8',
    'RGB8',
    'RGBA8',
    // 16-bit formats
    'R16',
    'RG16',
    'RGB16',
    'RGBA16',
    // 16-bit float formats
    'R16F',
    'RG16F',
    'RGB16F',
    'RGBA16F',
    // 32-bit float formats
    'R32F',
    'RG32F',
    'RGB32F',
    'RGBA32F',
  ];

  async compress(
    imageData: ImageData,
    options: CompressOptions = {}
  ): Promise<CompressionResult> {
    const format = options.format || 'RGBA8';

    // 验证格式支持
    if (!this.supportedFormats.includes(format)) {
      throw new Error(`Unsupported RAW format: ${format}`);
    }

    const { width, height, data } = imageData;

    // 未压缩格式只需格式转换
    const convertedData = this.convertFormat(data, format);

    return {
      data: convertedData,
      width,
      height,
      format,
    };
  }

  /**
   * 将 RGBA8 转换为指定格式
   */
  private convertFormat(rgba8: Uint8Array, targetFormat: string): Uint8Array {
    switch (targetFormat) {
      // 8-bit formats
      case 'R8':
        return this.rgba8ToR8(rgba8);
      case 'RG8':
        return this.rgba8ToRg8(rgba8);
      case 'RGB8':
        return this.rgba8ToRgb8(rgba8);
      case 'RGBA8':
        return rgba8;

      // 16-bit formats
      case 'R16':
        return this.rgba8ToR16(rgba8);
      case 'RG16':
        return this.rgba8ToRg16(rgba8);
      case 'RGB16':
        return this.rgba8ToRgb16(rgba8);
      case 'RGBA16':
        return this.rgba8ToRgba16(rgba8);

      // 16-bit float formats
      case 'R16F':
        return this.rgba8ToR16F(rgba8);
      case 'RG16F':
        return this.rgba8ToRg16F(rgba8);
      case 'RGB16F':
        return this.rgba8ToRgb16F(rgba8);
      case 'RGBA16F':
        return this.rgba8ToRgba16F(rgba8);

      // 32-bit float formats
      case 'R32F':
        return this.rgba8ToR32F(rgba8);
      case 'RG32F':
        return this.rgba8ToRg32F(rgba8);
      case 'RGB32F':
        return this.rgba8ToRgb32F(rgba8);
      case 'RGBA32F':
        return this.rgba8ToRgba32F(rgba8);

      default:
        throw new Error(`Unsupported conversion to format: ${targetFormat}`);
    }
  }

  // ========== 8-bit 格式转换 ==========

  private rgba8ToR8(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const r8 = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      r8[i] = rgba8[i * 4]; // R channel
    }
    return r8;
  }

  private rgba8ToRg8(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const rg8 = new Uint8Array(pixelCount * 2);
    for (let i = 0; i < pixelCount; i++) {
      rg8[i * 2] = rgba8[i * 4]; // R
      rg8[i * 2 + 1] = rgba8[i * 4 + 1]; // G
    }
    return rg8;
  }

  private rgba8ToRgb8(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const rgb8 = new Uint8Array(pixelCount * 3);
    for (let i = 0; i < pixelCount; i++) {
      rgb8[i * 3] = rgba8[i * 4]; // R
      rgb8[i * 3 + 1] = rgba8[i * 4 + 1]; // G
      rgb8[i * 3 + 2] = rgba8[i * 4 + 2]; // B
    }
    return rgb8;
  }

  // ========== 16-bit 格式转换 ==========

  private rgba8ToR16(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const value = (rgba8[i * 4] / 255) * 65535;
      view.setUint16(i * 2, value, true); // little-endian
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRg16(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 4);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const r = (rgba8[i * 4] / 255) * 65535;
      const g = (rgba8[i * 4 + 1] / 255) * 65535;
      view.setUint16(i * 4, r, true);
      view.setUint16(i * 4 + 2, g, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgb16(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 6);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const r = (rgba8[i * 4] / 255) * 65535;
      const g = (rgba8[i * 4 + 1] / 255) * 65535;
      const b = (rgba8[i * 4 + 2] / 255) * 65535;
      view.setUint16(i * 6, r, true);
      view.setUint16(i * 6 + 2, g, true);
      view.setUint16(i * 6 + 4, b, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgba16(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 8);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        const value = (rgba8[i * 4 + c] / 255) * 65535;
        view.setUint16(i * 8 + c * 2, value, true);
      }
    }
    return new Uint8Array(buffer);
  }

  // ========== 16-bit Float 格式转换 ==========

  private rgba8ToR16F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const value = rgba8[i * 4] / 255;
      const float16 = this.float32ToFloat16(value);
      view.setUint16(i * 2, float16, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRg16F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 4);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const r = this.float32ToFloat16(rgba8[i * 4] / 255);
      const g = this.float32ToFloat16(rgba8[i * 4 + 1] / 255);
      view.setUint16(i * 4, r, true);
      view.setUint16(i * 4 + 2, g, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgb16F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 6);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      const r = this.float32ToFloat16(rgba8[i * 4] / 255);
      const g = this.float32ToFloat16(rgba8[i * 4 + 1] / 255);
      const b = this.float32ToFloat16(rgba8[i * 4 + 2] / 255);
      view.setUint16(i * 6, r, true);
      view.setUint16(i * 6 + 2, g, true);
      view.setUint16(i * 6 + 4, b, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgba16F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 8);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        const value = this.float32ToFloat16(rgba8[i * 4 + c] / 255);
        view.setUint16(i * 8 + c * 2, value, true);
      }
    }
    return new Uint8Array(buffer);
  }

  // ========== 32-bit Float 格式转换 ==========

  private rgba8ToR32F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 4);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      view.setFloat32(i * 4, rgba8[i * 4] / 255, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRg32F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 8);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      view.setFloat32(i * 8, rgba8[i * 4] / 255, true);
      view.setFloat32(i * 8 + 4, rgba8[i * 4 + 1] / 255, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgb32F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 12);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      view.setFloat32(i * 12, rgba8[i * 4] / 255, true);
      view.setFloat32(i * 12 + 4, rgba8[i * 4 + 1] / 255, true);
      view.setFloat32(i * 12 + 8, rgba8[i * 4 + 2] / 255, true);
    }
    return new Uint8Array(buffer);
  }

  private rgba8ToRgba32F(rgba8: Uint8Array): Uint8Array {
    const pixelCount = rgba8.length / 4;
    const buffer = new ArrayBuffer(pixelCount * 16);
    const view = new DataView(buffer);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        view.setFloat32(i * 16 + c * 4, rgba8[i * 4 + c] / 255, true);
      }
    }
    return new Uint8Array(buffer);
  }

  // ========== 辅助方法 ==========

  /**
   * 将 Float32 转换为 Float16（IEEE 754 半精度）
   */
  private float32ToFloat16(value: number): number {
    rawFloat32BitScratch[0] = value;
    const f = rawInt32BitScratch[0];

    const sign = (f >> 16) & 0x8000;
    let exponent = ((f >> 23) & 0xff) - 127;
    let mantissa = f & 0x7fffff;

    if (exponent === 128) {
      return sign | 0x7c00 | (mantissa ? 0x0200 : 0);
    }

    if (exponent > 15) {
      return sign | 0x7c00;
    }

    if (exponent > -15) {
      exponent += 15;
      mantissa >>= 13;
      return sign | (exponent << 10) | mantissa;
    }

    if (exponent > -25) {
      mantissa |= 0x800000;
      const shift = -14 - exponent;
      mantissa >>= shift;
      return sign | mantissa;
    }

    return sign;
  }
}

// 默认导出实例（用于注册表自动注册）
export default new RAWCompressor();
