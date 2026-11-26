/**
 * PVRTC (PowerVR Texture Compression) 压缩器
 *
 * 支持的格式：
 * - PVRTC_2BPP_RGB: 2 bpp RGB
 * - PVRTC_2BPP_RGBA: 2 bpp RGBA
 * - PVRTC_4BPP_RGB: 4 bpp RGB
 * - PVRTC_4BPP_RGBA: 4 bpp RGBA
 *
 * 特点：
 * - PowerVR GPU 专用压缩格式
 * - 主要用于 iOS 设备
 * - 要求尺寸为 2 的幂次方且为正方形（严格模式）
 */

import type {
  ICompressor,
  CompressOptions,
  CompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';
import { PVRTC_2BPP_FORMATS, PVRTC_FORMATS } from '../../core/index';
import {
  assertSupportedFormat,
  getPVRTC1TwoBppModule,
  getPVRTCModule,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';
import { rgbaToRgb, padImageData, nextPowerOfTwo } from '../../core/index';

function forceOpaqueAlpha(data: Uint8Array): Uint8Array {
  const opaque = new Uint8Array(data);
  for (let offset = 3; offset < opaque.length; offset += 4) {
    opaque[offset] = 255;
  }
  return opaque;
}

async function encodePvrtc1TwoBpp(
  data: Uint8Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  const module = await getPVRTC1TwoBppModule();
  const outputSize = (width * height) / 4;
  return withWasmBuffers(
    module,
    [
      { byteLength: data.byteLength, label: 'PVRTC1 2bpp input' },
      { byteLength: outputSize, label: 'PVRTC1 2bpp output' },
    ],
    ([inputPointer, outputPointer]) => {
      module.HEAPU8.set(data, inputPointer);
      const status = module._tco_pvrtc1_2bpp_encode_rgba8(
        inputPointer,
        width,
        height,
        outputPointer,
        outputSize
      );
      if (status !== 1) {
        throw new Error(`PVRTC1 2bpp encoder rejected ${width}x${height} input`);
      }
      return module.HEAPU8.slice(outputPointer, outputPointer + outputSize);
    }
  );
}

export class PVRTCCompressor implements ICompressor {
  readonly algorithmName = 'PVRTC';

  readonly supportedFormats = [...PVRTC_FORMATS];

  async compress(
    imageData: ImageData,
    options: CompressOptions = {}
  ): Promise<CompressionResult> {
    const format = options.format || 'PVRTC_4BPP_RGB';

    // 验证格式支持
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    const { width, height, data } = imageData;

    const isTwoBpp = PVRTC_2BPP_FORMATS.some((candidate) => candidate === format);
    const extendedWidth = Math.max(isTwoBpp ? 16 : 8, nextPowerOfTwo(width));
    const extendedHeight = Math.max(8, nextPowerOfTwo(height));
    const outputWidth = isTwoBpp
      ? extendedWidth
      : Math.max(extendedWidth, extendedHeight);
    const outputHeight = isTwoBpp
      ? extendedHeight
      : Math.max(extendedWidth, extendedHeight);
    const paddedData = padImageData(
      new Uint8Array(data),
      width,
      height,
      outputWidth,
      outputHeight
    );

    let compressedData: Uint8Array;

    try {
      switch (format) {
        case 'PVRTC_2BPP_RGB': {
          compressedData = await encodePvrtc1TwoBpp(
            forceOpaqueAlpha(paddedData),
            outputWidth,
            outputHeight
          );
          break;
        }
        case 'PVRTC_2BPP_RGBA': {
          compressedData = await encodePvrtc1TwoBpp(
            paddedData,
            outputWidth,
            outputHeight
          );
          break;
        }
        case 'PVRTC_4BPP_RGB': {
          const module = await getPVRTCModule();
          const rgbData = rgbaToRgb(paddedData);
          compressedData = module.EncodeRgb4Bpp(outputWidth, outputHeight, rgbData);
          break;
        }
        case 'PVRTC_4BPP_RGBA': {
          const module = await getPVRTCModule();
          compressedData = module.EncodeRgba4Bpp(outputWidth, outputHeight, paddedData);
          break;
        }
        default:
          throw new Error(`compression not implemented for format: ${format}`);
      }
    } catch (error) {
      wrapCodecError(this.algorithmName, 'compress', error);
    }

    return {
      data: compressedData,
      width: outputWidth,
      height: outputHeight,
      format,
      metadata: {
        originalWidth: width,
        originalHeight: height,
        paddedWidth: extendedWidth,
        paddedHeight: extendedHeight,
      },
    };
  }

/**
   * 获取 PVRTC 格式的比特率
   */
  getBitsPerPixel(format: string): number {
    if (format.includes('2BPP')) {
      return 2;
    } else if (format.includes('4BPP')) {
      return 4;
    }
    return 0;
  }
}

// 默认导出实例（用于注册表自动注册）
export default new PVRTCCompressor();
