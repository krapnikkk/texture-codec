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
import { ASTC_FORMATS, checkedCeilDiv, checkedMultiply } from '../../core/index';
import {
  assertRGBADataSize,
  assertSupportedFormat,
  getASTCDecoderModule,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';

function parseAstc2DBlockSize(format: string): { blockWidth: number; blockHeight: number } {
  const parts = format.split('x');
  if (parts.length !== 2) {
    throw new Error(`Invalid 2D ASTC block size format: ${format}`);
  }
  const blockWidth = Number(parts[0]);
  const blockHeight = Number(parts[1]);
  if (
    !Number.isSafeInteger(blockWidth) ||
    !Number.isSafeInteger(blockHeight) ||
    blockWidth < 4 ||
    blockWidth > 12 ||
    blockHeight < 4 ||
    blockHeight > 12
  ) {
    throw new Error(`Unsupported 2D ASTC block size: ${format}`);
  }
  return { blockWidth, blockHeight };
}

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

    try {
      const { blockWidth, blockHeight } = parseAstc2DBlockSize(format);
      const blocksX = checkedCeilDiv(width, blockWidth, 'ASTC block columns');
      const blocksY = checkedCeilDiv(height, blockHeight, 'ASTC block rows');
      const expectedSrcBytes = checkedMultiply(
        checkedMultiply(blocksX, blocksY, 'ASTC block count'),
        16,
        'ASTC compressed byte length'
      );
      if (compressedData.byteLength !== expectedSrcBytes) {
        throw new Error(
          `Compressed data size mismatch. Expected: ${expectedSrcBytes}, Got: ${compressedData.byteLength}`
        );
      }

      const outputByteLength = checkedMultiply(
        checkedMultiply(width, height, 'ASTC texel count'),
        4,
        'ASTC RGBA output byte length'
      );
      const isSrgb = options.metadata?.colorSpace === 'linear' ? 0 : 1;

      const module = await getASTCDecoderModule();
      const rgbaData = withWasmBuffers(
        module,
        [
          { byteLength: expectedSrcBytes, label: 'ASTC decode source blocks' },
          { byteLength: outputByteLength, label: 'ASTC decode output RGBA' },
        ],
        ([srcPtr, dstPtr]) => {
          module.HEAPU8.set(compressedData, srcPtr);
          const status = module._tco_astc_decompress_ldr_rgba8(
            srcPtr,
            expectedSrcBytes,
            dstPtr,
            outputByteLength,
            width,
            height,
            1,
            blockWidth,
            blockHeight,
            1,
            isSrgb
          );
          if (status !== 0) {
            throw new Error(`astc-decoder returned status ${status} for ${format} (${width}x${height})`);
          }
          return module.HEAPU8.slice(dstPtr, dstPtr + outputByteLength);
        }
      );

      assertRGBADataSize(this.algorithmName, rgbaData, width, height);

      return {
        data: rgbaData,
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
export default /*#__PURE__*/ new ASTCDecompressor();
