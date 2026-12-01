/**
 * ETC (Ericsson Texture Compression) 解压器
 *
 * 底层基于 hglm/detex (ISC) WASM：
 * - ETC1_RGB / ETC2_RGB / ETC2_SRGB
 * - ETC2_RGBA / ETC2_SRGBA8
 * - ETC2_RGB_A1 / ETC2_SRGBA1
 * - ETC2_R11 / ETC2_RG11
 * - ETC2_R11_SIGNED / ETC2_RG11_SIGNED: 需通过 Float32Array snorm 路径解码，RGBA8 路径 fail-closed
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import {
  ETC_WASM_FORMAT,
  type ETCWasmFormatId,
} from '../wasm/local-wasm-loader';
import { ETC_FORMATS } from '../../core/index';
import {
  assertSupportedFormat,
  getETCDecoderModule,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';

function getEtcDecodeFormatInfo(format: string): {
  formatId: ETCWasmFormatId;
  bytesPerBlock: number;
} {
  switch (format) {
    case 'ETC1_RGB':
      return { formatId: ETC_WASM_FORMAT.ETC1_RGB, bytesPerBlock: 8 };
    case 'ETC2_RGB':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGB, bytesPerBlock: 8 };
    case 'ETC2_SRGB':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGB, bytesPerBlock: 8 };
    case 'ETC2_RGBA':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGBA, bytesPerBlock: 16 };
    case 'ETC2_SRGBA8':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGBA8, bytesPerBlock: 16 };
    case 'ETC2_RGB_A1':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGB_A1, bytesPerBlock: 8 };
    case 'ETC2_SRGBA1':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGBA1, bytesPerBlock: 8 };
    case 'ETC2_R11':
      return { formatId: ETC_WASM_FORMAT.ETC2_R11, bytesPerBlock: 8 };
    case 'ETC2_RG11':
      return { formatId: ETC_WASM_FORMAT.ETC2_RG11, bytesPerBlock: 16 };
    default:
      throw new Error(`decompression not implemented for format: ${format}`);
  }
}

export class ETCDecompressor implements IDecompressor {
  readonly algorithmName = 'ETC';

  readonly supportedFormats = [...ETC_FORMATS];

  async decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    if (format === 'ETC2_R11_SIGNED' || format === 'ETC2_RG11_SIGNED') {
      throw new Error(
        '[ETC] signed EAC decompression on RGBA8 path is disabled because 8-bit unsigned RGBA output does not preserve signed samples'
      );
    }

    const module = await getETCDecoderModule();
    const { formatId, bytesPerBlock } = getEtcDecodeFormatInfo(format);
    const expectedSrcBytes = Math.ceil(width / 4) * Math.ceil(height / 4) * bytesPerBlock;
    if (compressedData.byteLength < expectedSrcBytes) {
      throw new Error(
        `[ETC] compressed payload truncated for ${format} (${width}x${height}): expected ${expectedSrcBytes} bytes, got ${compressedData.byteLength}`
      );
    }
    const payload =
      compressedData.byteLength === expectedSrcBytes
        ? compressedData
        : compressedData.subarray(0, expectedSrcBytes);
    const outputByteLength = width * height * 4;

    let rgbaData: Uint8Array;
    try {
      rgbaData = withWasmBuffers(
        module,
        [
          { byteLength: payload.byteLength, label: 'ETC decode source blocks' },
          { byteLength: outputByteLength, label: 'ETC decode output RGBA' },
        ],
        ([srcPtr, dstPtr]) => {
          module.HEAPU8.set(payload, srcPtr);
          const status = module._tco_etc_decode_rgba8(
            srcPtr,
            payload.byteLength,
            width,
            height,
            formatId,
            dstPtr,
            outputByteLength
          );
          if (status !== 1) {
            throw new Error(`detex failed to decode ${format} (${width}x${height})`);
          }
          return module.HEAPU8.slice(dstPtr, dstPtr + outputByteLength);
        }
      );
    } catch (error) {
      wrapCodecError(this.algorithmName, 'decompress', error);
    }

    return {
      data: rgbaData,
      width,
      height,
      channels: 4,
    };
  }
}

export default /*#__PURE__*/ new ETCDecompressor();
