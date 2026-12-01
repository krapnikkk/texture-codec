/**
 * RAW 格式解码器（未压缩格式）
 *
 * 支持的格式：
 * - 8-bit: R8, RG8, RGB8, RGBA8
 * - 16-bit: R16, RG16, RGB16, RGBA16
 * - 16-bit Float: R16F, RG16F, RGB16F, RGBA16F
 * - 32-bit Float: R32F, RG32F, RGB32F, RGBA32F
 *
 * 注意：这不是真正的"解压"，而是格式转换到 RGBA8
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';

export class RAWDecompressor implements IDecompressor {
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

  async decompress(
    data: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    // 验证格式支持
    if (!this.supportedFormats.includes(format)) {
      throw new Error(`Unsupported RAW format: ${format}`);
    }

    // 未压缩格式只需格式转换
    const rgbaData = this.convertToRGBA8(data, format, width, height);

    return {
      data: rgbaData,
      width,
      height,
      channels: 4,
    };
  }

  /**
   * 将指定格式转换为 RGBA8
   */
  private convertToRGBA8(
    data: Uint8Array,
    format: string,
    width: number,
    height: number
  ): Uint8Array {
    const pixelCount = width * height;

    switch (format) {
      // 8-bit formats
      case 'R8':
        return this.r8ToRgba8(data, pixelCount);
      case 'RG8':
        return this.rg8ToRgba8(data, pixelCount);
      case 'RGB8':
        return this.rgb8ToRgba8(data, pixelCount);
      case 'RGBA8':
        return data;

      // 16-bit formats
      case 'R16':
        return this.r16ToRgba8(data, pixelCount);
      case 'RG16':
        return this.rg16ToRgba8(data, pixelCount);
      case 'RGB16':
        return this.rgb16ToRgba8(data, pixelCount);
      case 'RGBA16':
        return this.rgba16ToRgba8(data, pixelCount);

      // 16-bit float formats
      case 'R16F':
        return this.r16fToRgba8(data, pixelCount);
      case 'RG16F':
        return this.rg16fToRgba8(data, pixelCount);
      case 'RGB16F':
        return this.rgb16fToRgba8(data, pixelCount);
      case 'RGBA16F':
        return this.rgba16fToRgba8(data, pixelCount);

      // 32-bit float formats
      case 'R32F':
        return this.r32fToRgba8(data, pixelCount);
      case 'RG32F':
        return this.rg32fToRgba8(data, pixelCount);
      case 'RGB32F':
        return this.rgb32fToRgba8(data, pixelCount);
      case 'RGBA32F':
        return this.rgba32fToRgba8(data, pixelCount);

      default:
        throw new Error(`Unsupported conversion from format: ${format}`);
    }
  }

  // ========== 8-bit 格式转换 ==========

  private r8ToRgba8(r8: Uint8Array, pixelCount: number): Uint8Array {
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const value = r8[i];
      rgba[i * 4] = value; // R
      rgba[i * 4 + 1] = 0; // G
      rgba[i * 4 + 2] = 0; // B
      rgba[i * 4 + 3] = 255; // A
    }
    return rgba;
  }

  private rg8ToRgba8(rg8: Uint8Array, pixelCount: number): Uint8Array {
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      rgba[i * 4] = rg8[i * 2]; // R
      rgba[i * 4 + 1] = rg8[i * 2 + 1]; // G
      rgba[i * 4 + 2] = 0; // B
      rgba[i * 4 + 3] = 255; // A
    }
    return rgba;
  }

  private rgb8ToRgba8(rgb8: Uint8Array, pixelCount: number): Uint8Array {
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      rgba[i * 4] = rgb8[i * 3]; // R
      rgba[i * 4 + 1] = rgb8[i * 3 + 1]; // G
      rgba[i * 4 + 2] = rgb8[i * 3 + 2]; // B
      rgba[i * 4 + 3] = 255; // A
    }
    return rgba;
  }

  // ========== 16-bit 格式转换 ==========

  private r16ToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const value = Math.round((view.getUint16(i * 2, true) / 65535) * 255);
      rgba[i * 4] = value;
      rgba[i * 4 + 1] = 0;
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rg16ToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round((view.getUint16(i * 4, true) / 65535) * 255);
      const g = Math.round((view.getUint16(i * 4 + 2, true) / 65535) * 255);
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgb16ToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round((view.getUint16(i * 6, true) / 65535) * 255);
      const g = Math.round((view.getUint16(i * 6 + 2, true) / 65535) * 255);
      const b = Math.round((view.getUint16(i * 6 + 4, true) / 65535) * 255);
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgba16ToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        const value = Math.round(
          (view.getUint16(i * 8 + c * 2, true) / 65535) * 255
        );
        rgba[i * 4 + c] = value;
      }
    }
    return rgba;
  }

  // ========== 16-bit Float 格式转换 ==========

  private r16fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const float16 = view.getUint16(i * 2, true);
      const value = Math.round(this.float16ToFloat32(float16) * 255);
      rgba[i * 4] = Math.max(0, Math.min(255, value));
      rgba[i * 4 + 1] = 0;
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rg16fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round(
        this.float16ToFloat32(view.getUint16(i * 4, true)) * 255
      );
      const g = Math.round(
        this.float16ToFloat32(view.getUint16(i * 4 + 2, true)) * 255
      );
      rgba[i * 4] = Math.max(0, Math.min(255, r));
      rgba[i * 4 + 1] = Math.max(0, Math.min(255, g));
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgb16fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round(
        this.float16ToFloat32(view.getUint16(i * 6, true)) * 255
      );
      const g = Math.round(
        this.float16ToFloat32(view.getUint16(i * 6 + 2, true)) * 255
      );
      const b = Math.round(
        this.float16ToFloat32(view.getUint16(i * 6 + 4, true)) * 255
      );
      rgba[i * 4] = Math.max(0, Math.min(255, r));
      rgba[i * 4 + 1] = Math.max(0, Math.min(255, g));
      rgba[i * 4 + 2] = Math.max(0, Math.min(255, b));
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgba16fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        const float16 = view.getUint16(i * 8 + c * 2, true);
        const value = Math.round(this.float16ToFloat32(float16) * 255);
        rgba[i * 4 + c] = Math.max(0, Math.min(255, value));
      }
    }
    return rgba;
  }

  // ========== 32-bit Float 格式转换 ==========

  private r32fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const value = Math.round(view.getFloat32(i * 4, true) * 255);
      rgba[i * 4] = Math.max(0, Math.min(255, value));
      rgba[i * 4 + 1] = 0;
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rg32fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round(view.getFloat32(i * 8, true) * 255);
      const g = Math.round(view.getFloat32(i * 8 + 4, true) * 255);
      rgba[i * 4] = Math.max(0, Math.min(255, r));
      rgba[i * 4 + 1] = Math.max(0, Math.min(255, g));
      rgba[i * 4 + 2] = 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgb32fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const r = Math.round(view.getFloat32(i * 12, true) * 255);
      const g = Math.round(view.getFloat32(i * 12 + 4, true) * 255);
      const b = Math.round(view.getFloat32(i * 12 + 8, true) * 255);
      rgba[i * 4] = Math.max(0, Math.min(255, r));
      rgba[i * 4 + 1] = Math.max(0, Math.min(255, g));
      rgba[i * 4 + 2] = Math.max(0, Math.min(255, b));
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }

  private rgba32fToRgba8(data: Uint8Array, pixelCount: number): Uint8Array {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      for (let c = 0; c < 4; c++) {
        const value = Math.round(view.getFloat32(i * 16 + c * 4, true) * 255);
        rgba[i * 4 + c] = Math.max(0, Math.min(255, value));
      }
    }
    return rgba;
  }

  // ========== 辅助方法 ==========

  /**
   * 将 Float16 转换为 Float32（IEEE 754 半精度）
   */
  private float16ToFloat32(h: number): number {
    const s = (h & 0x8000) >> 15;
    const e = (h & 0x7c00) >> 10;
    const m = h & 0x03ff;

    if (e === 0) {
      // Subnormal or zero
      return (s ? -1 : 1) * Math.pow(2, -14) * (m / 1024);
    } else if (e === 0x1f) {
      // Infinity or NaN
      return m ? NaN : s ? -Infinity : Infinity;
    }

    // Normalized
    return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + m / 1024);
  }
}

// 默认导出实例（用于注册表自动注册）
export default /*#__PURE__*/ new RAWDecompressor();
