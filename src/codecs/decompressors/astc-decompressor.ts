/**
 * ASTC (Adaptive Scalable Texture Compression) 解压器
 *
 * 支持的块大小：
 * - 4x4, 5x4, 5x5, 6x5, 6x6, 8x5, 8x6, 8x8
 * - 10x5, 10x6, 10x8, 10x10, 12x10, 12x12
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import {
  type ASTCBlockSize as BlockSize,
} from '../wasm/local-wasm-loader';
import { ASTC_FORMATS } from '../../core/index';
import {
  assertRGBADataSize,
  assertSupportedFormat,
  getASTCModule,
  wrapCodecError,
} from '../wasm/codec-runtime';

export class ASTCDecompressor implements IDecompressor {
  readonly algorithmName = 'ASTC';

  readonly supportedFormats = [...ASTC_FORMATS];

  async decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    // 验证块大小
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    // 加载 ASTC WASM 模块
    const module = await getASTCModule();

    // Create block size string
    const blockSize = format as BlockSize;

    // 解压缩 ASTC 数据到 RGBA
    try {
      const result = module.decompressImage(
        compressedData,
        width,
        height,
        blockSize
      );

      if (!result.success || !result.data) {
        throw new Error(result.error || 'native module returned unsuccessful result');
      }

      assertRGBADataSize(this.algorithmName, result.data, width, height);

      return {
        data: result.data,
        width,
        height,
        channels: 4,
      };
    } catch (error) {
      wrapCodecError(this.algorithmName, 'decompress', error);
    }
  }
}

// 默认导出实例（用于注册表自动注册）
export default new ASTCDecompressor();
