/**
 * BCN (Block Compression / DXT) 解压器
 *
 * 支持的格式：
 * - BC1 (DXT1): RGB/RGBA 1-bit Alpha
 * - BC2 (DXT3): RGBA 显式 Alpha
 * - BC3 (DXT5): RGBA 插值 Alpha
 * - BC4: 单通道
 * - BC5: 双通道
 * - BC6H: HDR RGB（当前转为 RGBA8 输出）
 * - BC7: 高质量 RGBA
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import {
  BCDEC_UNORM_FORMAT,
  type BCDECUnormFormatId,
} from '../wasm/local-wasm-loader';
import { BCN_FORMATS, checkedCeilDiv, checkedMultiply } from '../../core/index';
import {
  convertPVRBC6HLevelToRGBA8,
  decodePVRBC6HUfloatSubresources,
} from '../codecs/pvr-bc6h-codec';
import {
  assertSupportedFormat,
  getBCDECModule,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';

function getBcdecUnormFormatInfo(format: string): {
  formatId: BCDECUnormFormatId;
  bytesPerBlock: number;
} {
  switch (format) {
    case 'BC1':
      return { formatId: BCDEC_UNORM_FORMAT.BC1, bytesPerBlock: 8 };
    case 'BC2':
      return { formatId: BCDEC_UNORM_FORMAT.BC2, bytesPerBlock: 16 };
    case 'BC3':
      return { formatId: BCDEC_UNORM_FORMAT.BC3, bytesPerBlock: 16 };
    case 'BC4':
      return { formatId: BCDEC_UNORM_FORMAT.BC4, bytesPerBlock: 8 };
    case 'BC5':
      return { formatId: BCDEC_UNORM_FORMAT.BC5, bytesPerBlock: 16 };
    case 'BC7':
      return { formatId: BCDEC_UNORM_FORMAT.BC7, bytesPerBlock: 16 };
    default:
      throw new Error(`Unknown BCN variant: ${format}`);
  }
}

export class BCNDecompressor implements IDecompressor {
  readonly algorithmName = 'BCN';

  readonly supportedFormats = [...BCN_FORMATS];

  async decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    // 验证格式支持
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    // BC6H 使用已认证的 bcdec RGBA32F 解码器
    if (format === 'BC6H') {
      try {
        const decoded = await decodePVRBC6HUfloatSubresources([compressedData], width, height);
        return {
          data: convertPVRBC6HLevelToRGBA8(decoded),
          width,
          height,
          channels: 4,
        };
      } catch (error) {
        wrapCodecError(this.algorithmName, 'decompress', error);
      }
    }

    try {
      const { formatId, bytesPerBlock } = getBcdecUnormFormatInfo(format);
      const blocksWide = checkedCeilDiv(width, 4, 'BCN block columns');
      const blocksHigh = checkedCeilDiv(height, 4, 'BCN block rows');
      const expectedSrcBytes = checkedMultiply(
        checkedMultiply(blocksWide, blocksHigh, 'BCN block count'),
        bytesPerBlock,
        'BCN compressed byte length'
      );
      if (compressedData.byteLength < expectedSrcBytes) {
        throw new Error(
          `[BCN] compressed payload truncated for ${format} (${width}x${height}): expected ${expectedSrcBytes} bytes, got ${compressedData.byteLength}`
        );
      }
      const payload =
        compressedData.byteLength === expectedSrcBytes
          ? compressedData
          : compressedData.subarray(0, expectedSrcBytes);
      const outputByteLength = checkedMultiply(
        checkedMultiply(width, height, 'BCN texel count'),
        4,
        'BCN RGBA output byte length'
      );

      const module = await getBCDECModule();
      const rgbaData = withWasmBuffers(
        module,
        [
          { byteLength: payload.byteLength, label: 'BCDEC compressed source' },
          { byteLength: outputByteLength, label: 'BCDEC RGBA output' },
        ],
        ([srcPtr, dstPtr]) => {
          module.HEAPU8.set(payload, srcPtr);
          const status = module._tco_bcdec_decode_unorm_rgba8(
            srcPtr,
            payload.byteLength,
            dstPtr,
            outputByteLength,
            width,
            height,
            formatId
          );
          if (status !== 1) {
            throw new Error(`bcdec failed to decode ${format} (${width}x${height})`);
          }
          return module.HEAPU8.slice(dstPtr, dstPtr + outputByteLength);
        }
      );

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
export default /*#__PURE__*/ new BCNDecompressor();
