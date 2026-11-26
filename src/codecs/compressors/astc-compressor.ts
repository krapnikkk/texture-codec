/**
 * ASTC (Adaptive Scalable Texture Compression) 压缩器
 *
 * 支持的块大小：
 * - 4x4, 5x4, 5x5, 6x5, 6x6, 8x5, 8x6, 8x8
 * - 10x5, 10x6, 10x8, 10x10, 12x10, 12x12
 *
 * 特点：
 * - 块大小可变（影响压缩率和质量）
 * - 支持 LDR 和 HDR
 * - 支持 RGBA 通道
 */

import type {
  ICompressor,
  CompressOptions,
  CompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';
import {
  type ASTCBlockSize as BlockSize,
  type ASTCQualityPreset as QualityPreset,
} from '../wasm/local-wasm-loader';
import { ASTC_FORMATS, ASTC_3D_FORMATS } from '../../core/index';
import {
  assertSupportedFormat,
  getASTCModule,
  wrapCodecError,
} from '../wasm/codec-runtime';
import { calculateBitsPerPixel } from '../../core/index';

export class ASTCCompressor implements ICompressor {
  readonly algorithmName = 'ASTC';

  readonly supportedFormats = [...ASTC_FORMATS, ...ASTC_3D_FORMATS];

  async compress(
    imageData: ImageData,
    options: CompressOptions = {}
  ): Promise<CompressionResult> {
    const format = options.format || '6x6';

    // 验证块大小
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    const { width, height, data } = imageData;

    // 解析块大小
    const blockParts = format.split('x').map(Number);
    const blockWidth = blockParts[0];
    const blockHeight = blockParts[1];
    const blockDepth = blockParts[2] ?? 1;
    const depthOption = Number(options.depth ?? 1);
    const depth = Number.isFinite(depthOption) && depthOption > 0 ? Math.round(depthOption) : 1;

    if (blockDepth > 1 && depth === 1) {
      throw new Error(`ASTC 3D format (${format}) requires depth > 1`);
    }

    const expectedInputSize = width * height * depth * 4;
    if (data.length !== expectedInputSize) {
      throw new Error(
        `[ASTC] Invalid RGBA data size for ${width}x${height}x${depth}. Expected ${expectedInputSize}, got ${data.length}`
      );
    }

    // 加载 ASTC WASM 模块
    const module = await getASTCModule();

    // Map quality option to WASM quality preset
    const quality = this.getQualityPreset(options.quality);

    // Create block size string
    const blockSize = format as BlockSize;

    // 压缩 RGBA 数据到 ASTC
    try {
      if (depth > 1 && !module.compressVolume) {
        throw new Error(
          '[ASTC] compressVolume is not available in current WASM build. Rebuild astc wasm bindings with 3D API export.'
        );
      }

      const result =
        depth > 1
          ? module.compressVolume!(data, width, height, depth, blockSize, quality)
          : module.compressImage(data, width, height, blockSize, quality);

      if (!result.success || !result.data) {
        throw new Error(result.error || 'native module returned unsuccessful result');
      }

      return {
        data: result.data,
        width,
        height,
        format,
        blockSize: { width: blockWidth, height: blockHeight },
        metadata: {
          originalWidth: width,
          originalHeight: height,
          depth,
          blockDepth,
        },
      };
    } catch (error) {
      wrapCodecError(this.algorithmName, 'compress', error);
    }
  }

  /**
   * Map quality string to WASM quality preset
   */
  private getQualityPreset(quality?: string): QualityPreset {
    switch (quality) {
      case 'fastest':
        return 'fastest';
      case 'low':
      case 'fast':
        return 'fast';
      case 'medium':
        return 'medium';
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

/**
   * 获取块大小对应的比特率
   */
  getBitsPerPixel(blockSize: string): number {
    const [blockWidth, blockHeight] = blockSize.split('x').map(Number);
    return calculateBitsPerPixel(blockWidth, blockHeight);
  }
}

// 默认导出实例（用于注册表自动注册）
export default new ASTCCompressor();
