/**
 * PVRTC (PowerVR Texture Compression) 解压器
 *
 * 支持的格式：
 * - PVRTC_2BPP_RGB: 2 bpp RGB (official PVRCore)
 * - PVRTC_2BPP_RGBA: 2 bpp RGBA (official PVRCore)
 * - PVRTC_4BPP_RGB: 4 bpp RGB (official PVRCore)
 * - PVRTC_4BPP_RGBA: 4 bpp RGBA (official PVRCore)
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import { PVRTC_DECODE_FORMATS } from '../../core/index';
import {
  getPVRCoreModule,
  assertSupportedFormat,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';
import { assertTextureDimensions } from '../../core/index';

export class PVRTCDecompressor implements IDecompressor {
  readonly algorithmName = 'PVRTC';

  readonly supportedFormats = [...PVRTC_DECODE_FORMATS];

  async decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    // 验证格式支持
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    let rgbaData: Uint8Array;

    try {
      switch (format) {
        case 'PVRTC_2BPP_RGB':
        case 'PVRTC_2BPP_RGBA':
        case 'PVRTC_4BPP_RGB':
        case 'PVRTC_4BPP_RGBA': {
          rgbaData = await this.decodeWithOfficialCore(
            compressedData,
            width,
            height,
            format.startsWith('PVRTC_2BPP_'),
            format.endsWith('_RGB')
          );
          break;
        }
        default:
          throw new Error(`decompression not implemented for format: ${format}`);
      }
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

  private async decodeWithOfficialCore(
    compressedData: Uint8Array,
    width: number,
    height: number,
    is2Bpp: boolean,
    forceOpaque: boolean
  ): Promise<Uint8Array> {
    const { decodedBytes } = assertTextureDimensions(
      width,
      height,
      1,
      4,
      `PVRTC1 ${is2Bpp ? '2bpp' : '4bpp'} decode`
    );
    const module = await getPVRCoreModule();
    return withWasmBuffers(
      module,
      [
        { byteLength: compressedData.byteLength, label: 'PVRCore PVRTC input' },
        { byteLength: decodedBytes, label: 'PVRCore PVRTC output' },
      ],
      ([inputPointer, outputPointer]) => {
        module.HEAPU8.set(compressedData, inputPointer);
        const status = module._tco_pvr_decompress_pvrtc(
          inputPointer,
          compressedData.byteLength,
          is2Bpp ? 1 : 0,
          width,
          height,
          outputPointer,
          decodedBytes
        );
        if (status !== 0) {
          const errorPointer = module._tco_pvr_last_error();
          const detail = errorPointer === 0 ? `status ${status}` : module.UTF8ToString(errorPointer);
          throw new Error(
            `[PVRCore] official PVRTC1 ${is2Bpp ? '2bpp' : '4bpp'} decode failed: ${detail}`
          );
        }
        const rgba = module.HEAPU8.slice(outputPointer, outputPointer + decodedBytes);
        if (forceOpaque) {
          for (let alpha = 3; alpha < rgba.length; alpha += 4) {
            rgba[alpha] = 255;
          }
        }
        return rgba;
      }
    );
  }

}

// 默认导出实例（用于注册表自动注册）
export default /*#__PURE__*/ new PVRTCDecompressor();
