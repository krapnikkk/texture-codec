/**
 * BCN (Block Compression / DXT) 压缩器
 *
 * 支持的格式：
 * - BC1 (DXT1): RGB/RGBA 1-bit Alpha (4x4 块，4 bpp 或 8 bpp)
 * - BC2 (DXT3): RGBA 显式 Alpha (4x4 块，8 bpp)
 * - BC3 (DXT5): RGBA 插值 Alpha (4x4 块，8 bpp)
 * - BC4: 单通道 (4x4 块，4 bpp)
 * - BC5: 双通道 (4x4 块，8 bpp)
 * - BC6H: HDR RGB (4x4 块，8 bpp)
 * - BC7: 高质量 RGBA (4x4 块，8 bpp)
 *
 * 主要用于桌面平台（Windows、DirectX）
 */

import type {
  ICompressor,
  CompressOptions,
  CompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';
import {
  type BCNModuleType,
} from '../wasm/local-wasm-loader';
import { BCN_FORMATS } from '../../core/index';
import {
  assertSupportedFormat,
  assertWasmAllocation,
  getBCNModule,
  wrapCodecError,
} from '../wasm/codec-runtime';
import { calculateBlockCount } from '../../core/index';

// Cached BCN module initialization
let bcnModule: BCNModuleType | null = null;
let bcnInitialized = false;

function assertChannelIndex(channel: number, label: string): void {
  if (!Number.isInteger(channel) || channel < 0 || channel > 3) {
    throw new Error(`${label} must be an RGBA channel index between 0 and 3, got ${channel}`);
  }
}

function prepareBc4Source(data: Uint8Array, channel: number): Uint8Array {
  const prepared = new Uint8Array(data);
  for (let offset = 0; offset < prepared.length; offset += 4) {
    const value = data[offset + channel];
    // The frozen WASM wrapper converts RGB to grayscale before BC4 encoding.
    // Replicating the selected channel into RGB preserves the requested value.
    prepared[offset] = value;
    prepared[offset + 1] = value;
    prepared[offset + 2] = value;
  }
  return prepared;
}

function prepareBc6hFloatRgba(
  width: number,
  height: number,
  rgba8Data: Uint8Array,
  floatRgbData?: Float32Array,
  floatRgbaData?: Float32Array
): { width: number; height: number; data: Float32Array } {
  const paddedWidth = Math.max(4, Math.ceil(width / 4) * 4);
  const paddedHeight = Math.max(4, Math.ceil(height / 4) * 4);

  if (floatRgbaData instanceof Float32Array) {
    const expectedFloatCount = width * height * 4;
    if (!Number.isSafeInteger(expectedFloatCount) || floatRgbaData.length !== expectedFloatCount) {
      throw new Error(
        `Invalid BC6H float RGBA length: expected ${expectedFloatCount}, got ${floatRgbaData.length}`
      );
    }
    if (paddedWidth === width && paddedHeight === height) {
      return { width, height, data: floatRgbaData };
    }
    const padded = new Float32Array(paddedWidth * paddedHeight * 4);
    for (let y = 0; y < paddedHeight; y += 1) {
      const sy = Math.min(y, height - 1);
      for (let x = 0; x < paddedWidth; x += 1) {
        const sx = Math.min(x, width - 1);
        const srcOffset = (sy * width + sx) * 4;
        const dstOffset = (y * paddedWidth + x) * 4;
        padded[dstOffset] = floatRgbaData[srcOffset];
        padded[dstOffset + 1] = floatRgbaData[srcOffset + 1];
        padded[dstOffset + 2] = floatRgbaData[srcOffset + 2];
        padded[dstOffset + 3] = 1.0;
      }
    }
    return { width: paddedWidth, height: paddedHeight, data: padded };
  }

  if (floatRgbData instanceof Float32Array) {
    const expectedFloatCount = width * height * 3;
    if (!Number.isSafeInteger(expectedFloatCount) || floatRgbData.length !== expectedFloatCount) {
      throw new Error(
        `Invalid BC6H float RGB length: expected ${expectedFloatCount}, got ${floatRgbData.length}`
      );
    }
    const padded = new Float32Array(paddedWidth * paddedHeight * 4);
    for (let y = 0; y < paddedHeight; y += 1) {
      const sy = Math.min(y, height - 1);
      for (let x = 0; x < paddedWidth; x += 1) {
        const sx = Math.min(x, width - 1);
        const srcOffset = (sy * width + sx) * 3;
        const dstOffset = (y * paddedWidth + x) * 4;
        padded[dstOffset] = floatRgbData[srcOffset];
        padded[dstOffset + 1] = floatRgbData[srcOffset + 1];
        padded[dstOffset + 2] = floatRgbData[srcOffset + 2];
        padded[dstOffset + 3] = 1.0;
      }
    }
    return { width: paddedWidth, height: paddedHeight, data: padded };
  }

  const padded = new Float32Array(paddedWidth * paddedHeight * 4);
  for (let y = 0; y < paddedHeight; y += 1) {
    const sy = Math.min(y, height - 1);
    for (let x = 0; x < paddedWidth; x += 1) {
      const sx = Math.min(x, width - 1);
      const srcOffset = (sy * width + sx) * 4;
      const dstOffset = (y * paddedWidth + x) * 4;
      padded[dstOffset] = rgba8Data[srcOffset] / 255;
      padded[dstOffset + 1] = rgba8Data[srcOffset + 1] / 255;
      padded[dstOffset + 2] = rgba8Data[srcOffset + 2] / 255;
      padded[dstOffset + 3] = 1.0;
    }
  }
  return { width: paddedWidth, height: paddedHeight, data: padded };
}

async function ensureBCNInitialized(): Promise<BCNModuleType> {
  if (!bcnInitialized || !bcnModule) {
    bcnModule = await getBCNModule();

    // Initialize rgbcx with ideal mode for BC1
    const idealMode = bcnModule._get_bc1_ideal_mode();
    bcnModule._init(idealMode);

    // Initialize BC7 encoder
    bcnModule._init_bc7();

    bcnInitialized = true;
  }

  return bcnModule;
}

export class BCNCompressor implements ICompressor {
  readonly algorithmName = 'BCN';

  readonly supportedFormats = [...BCN_FORMATS];

  async compress(
    imageData: ImageData,
    options: CompressOptions = {}
  ): Promise<CompressionResult> {
    const format = options.format || 'BC1';

    // 验证格式支持
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    const { width, height, data } = imageData;
    const floatRgbData = options.floatRgbData;
    const floatRgbaData = options.floatRgbaData;
    const bc4Channel = options.channel ?? 0;
    const bc5Channels: [number, number] = Array.isArray(options.channels)
      ? [Number(options.channels[0]), Number(options.channels[1])]
      : [0, 1];

    if (format === 'BC4') {
      assertChannelIndex(bc4Channel, 'BC4 channel');
    }
    if (format === 'BC5') {
      assertChannelIndex(bc5Channels[0], 'BC5 first channel');
      assertChannelIndex(bc5Channels[1], 'BC5 second channel');
    }
    const sourceData = format === 'BC4' ? prepareBc4Source(data, bc4Channel) : data;

    if (format === 'BC1') {
      for (let offset = 3; offset < data.length; offset += 4) {
        if (data[offset] !== 255) {
          throw new Error(
            'BC1 encode cannot preserve transparent source alpha with the current rgbcx WASM wrapper; use BC2 or BC3'
          );
        }
      }
    }

    // 初始化 BCN 模块
    const module = await ensureBCNInitialized();

    // 计算压缩后的大小
    const compressedSize = this.calculateCompressedSize(width, height, format);

    // 分配 WASM 内存
    const usesFloatRgbSource = format === 'BC6H' && floatRgbData instanceof Float32Array;
    const usesFloatRgbaSource = format === 'BC6H' && floatRgbaData instanceof Float32Array;
    const usesTypedFloatSource = usesFloatRgbSource || usesFloatRgbaSource;
    if (options.bc6hSigned === true && !usesFloatRgbaSource) {
      throw new Error('BC6H signed mode requires a typed float RGBA source');
    }
    let srcPtr = 0;
    let dstPtr = 0;

    try {
      if (!usesTypedFloatSource) {
        srcPtr = module._malloc(sourceData.length);
        assertWasmAllocation(srcPtr, sourceData.length, 'BCN source');
      }
      dstPtr = module._malloc(compressedSize);
      assertWasmAllocation(dstPtr, compressedSize, 'BCN compressed output');

      // 复制源数据到 WASM 内存
      if (!usesTypedFloatSource) {
        module.HEAPU8.set(sourceData, srcPtr);
      }

      // 获取质量级别
      const qualityLevel = this.getQualityLevel(format, options.quality);

      // 根据格式进行压缩
      switch (format) {
        case 'BC1': {
          const allow3Color = options.allow3Color ?? true;
          // rgbcx's final flag only substitutes transparent selectors for dark
          // RGB texels; it does not read source alpha and is unsafe for RGBA.
          const useTransparent = false;
          module._encode_bc1_image(
            qualityLevel,
            dstPtr,
            srcPtr,
            width,
            height,
            allow3Color,
            useTransparent
          );
          break;
        }

        case 'BC2': {
          module._encode_bc2_image(qualityLevel, dstPtr, srcPtr, width, height);
          break;
        }

        case 'BC3': {
          module._encode_bc3_image(qualityLevel, dstPtr, srcPtr, width, height);
          break;
        }

        case 'BC4': {
          module._encode_bc4_image(dstPtr, srcPtr, width, height, 0);
          break;
        }

        case 'BC5': {
          const [chan0, chan1] = bc5Channels;
          module._encode_bc5_image(dstPtr, srcPtr, width, height, chan0, chan1);
          break;
        }

        case 'BC6H': {
          const signed = options.bc6hSigned === true;
          const prepared = prepareBc6hFloatRgba(
            width,
            height,
            sourceData,
            floatRgbData,
            floatRgbaData
          );
          const floatPtr = module._malloc(prepared.data.byteLength);
          assertWasmAllocation(floatPtr, prepared.data.byteLength, 'BC6H float RGBA source');
          try {
            const heapF32 =
              (module as unknown as { HEAPF32?: Float32Array }).HEAPF32 ??
              new Float32Array(module.HEAPU8.buffer);
            heapF32.set(prepared.data, floatPtr / Float32Array.BYTES_PER_ELEMENT);
            const encoded = signed
              ? module._tco_bcn_encode_bc6h_sfloat_rgba32f(
                  dstPtr,
                  compressedSize,
                  floatPtr,
                  prepared.data.length,
                  prepared.width,
                  prepared.height
                )
              : module._tco_bcn_encode_bc6h_ufloat_rgba32f(
                  dstPtr,
                  compressedSize,
                  floatPtr,
                  prepared.data.length,
                  prepared.width,
                  prepared.height
                );
            if (encoded !== 1) {
              throw new Error(
                `BC6H ${signed ? 'signed' : 'unsigned'} typed encode rejected dimensions or non-finite/out-of-range RGB samples`
              );
            }
          } finally {
            module._free(floatPtr);
          }
          break;
        }

        case 'BC7': {
          const bc7Quality = Math.min(4, Math.max(0, qualityLevel));
          module._encode_bc7_image(dstPtr, srcPtr, width, height, bc7Quality);
          break;
        }

        default:
          throw new Error(`unknown BCN variant: ${format}`);
      }

      // 从 WASM 内存复制结果
      const result = new Uint8Array(compressedSize);
      result.set(module.HEAPU8.subarray(dstPtr, dstPtr + compressedSize));

      return {
        data: result,
        width,
        height,
        format,
        blockSize: { width: 4, height: 4 },
      };
    } catch (error) {
      return wrapCodecError(this.algorithmName, 'compress', error);
    } finally {
      // 释放内存
      if (srcPtr !== 0) {
        module._free(srcPtr);
      }
      if (dstPtr !== 0) {
        module._free(dstPtr);
      }
    }
  }

  /**
   * 获取质量级别
   */
  private getQualityLevel(format: string, quality?: string): number {
    if (format === 'BC7') {
      // BC7: 0-4
      switch (quality) {
        case 'low':
        case 'fast':
          return 0;
        case 'medium':
          return 2;
        case 'high':
          return 3;
        case 'best':
          return 4;
        default:
          return 2;
      }
    } else {
      // BC1-BC5: 0-18
      switch (quality) {
        case 'low':
        case 'fast':
          return 6;
        case 'medium':
          return 12;
        case 'high':
          return 15;
        case 'best':
          return 18;
        default:
          return 12;
      }
    }
  }

  /**
   * 计算压缩后的大小
   */
  private calculateCompressedSize(width: number, height: number, format: string): number {
    const blocksWide = calculateBlockCount(width, 4);
    const blocksHigh = calculateBlockCount(height, 4);

    // BC1, BC4: 8 bytes per block (4 bpp)
    // BC2, BC3, BC5, BC6H, BC7: 16 bytes per block (8 bpp)
    const bytesPerBlock = (format === 'BC1' || format === 'BC4') ? 8 : 16;

    return blocksWide * blocksHigh * bytesPerBlock;
  }

/**
   * 获取 BCN 格式的比特率
   */
  getBitsPerPixel(format: string): number {
    switch (format) {
      case 'BC1':
      case 'BC4':
        return 4; // 4 bpp

      case 'BC2':
      case 'BC3':
      case 'BC5':
      case 'BC6H':
      case 'BC7':
        return 8; // 8 bpp

      default:
        return 0;
    }
  }
}

// 默认导出实例（用于注册表自动注册）
export default new BCNCompressor();
