/**
 * ETC (Ericsson Texture Compression) 压缩器
 *
 * 底层基于 google/etc2comp (Apache-2.0) WASM：
 * - ETC1_RGB: ETC1 RGB 压缩（4x4 块，4 bpp）
 * - ETC2_RGB: ETC2 RGB 压缩（4x4 块，4 bpp）
 * - ETC2_SRGB: ETC2 sRGB 压缩（4x4 块，4 bpp）
 * - ETC2_RGBA: ETC2 RGBA 压缩（4x4 块，8 bpp）
 * - ETC2_SRGBA8: ETC2 sRGB + 8-bit Alpha（4x4 块，8 bpp）
 * - ETC2_RGB_A1: ETC2 RGB + 1-bit Alpha（4x4 块，4 bpp）
 * - ETC2_SRGBA1: ETC2 sRGB + 1-bit Alpha（4x4 块，4 bpp）
 * - ETC2_R11: EAC R11 无符号单通道（4x4 块，4 bpp）
 * - ETC2_R11_SIGNED: 需通过 Float32Array snorm 路径编码，RGBA8 路径 fail-closed
 * - ETC2_RG11: EAC RG11 无符号双通道（4x4 块，8 bpp）
 * - ETC2_RG11_SIGNED: 需通过 Float32Array snorm 路径编码，RGBA8 路径 fail-closed
 */

import type {
  ICompressor,
  CompressOptions,
  CompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';
import {
  ETC_WASM_ERROR_METRIC,
  ETC_WASM_FORMAT,
  type ETCWasmErrorMetricId,
  type ETCWasmFormatId,
} from '../wasm/local-wasm-loader';
import { ETC_FORMATS } from '../../core/index';
import {
  assertSupportedFormat,
  getETCModule,
  withWasmBuffers,
  wrapCodecError,
} from '../wasm/codec-runtime';
import { padImageData } from '../../core/index';

interface EtcQualityProfile {
  name: 'fast' | 'balanced' | 'quality';
  effort: number;
  usePerceptual: boolean;
}

function getEtcFormatInfo(format: string): {
  formatId: ETCWasmFormatId;
  bytesPerBlock: number;
  isColorRgb: boolean;
  isNumericEac: boolean;
} {
  switch (format) {
    case 'ETC1_RGB':
      return { formatId: ETC_WASM_FORMAT.ETC1_RGB, bytesPerBlock: 8, isColorRgb: true, isNumericEac: false };
    case 'ETC2_RGB':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGB, bytesPerBlock: 8, isColorRgb: true, isNumericEac: false };
    case 'ETC2_SRGB':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGB, bytesPerBlock: 8, isColorRgb: true, isNumericEac: false };
    case 'ETC2_RGBA':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGBA, bytesPerBlock: 16, isColorRgb: false, isNumericEac: false };
    case 'ETC2_SRGBA8':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGBA8, bytesPerBlock: 16, isColorRgb: false, isNumericEac: false };
    case 'ETC2_RGB_A1':
      return { formatId: ETC_WASM_FORMAT.ETC2_RGB_A1, bytesPerBlock: 8, isColorRgb: false, isNumericEac: false };
    case 'ETC2_SRGBA1':
      return { formatId: ETC_WASM_FORMAT.ETC2_SRGBA1, bytesPerBlock: 8, isColorRgb: false, isNumericEac: false };
    case 'ETC2_R11':
      return { formatId: ETC_WASM_FORMAT.ETC2_R11, bytesPerBlock: 8, isColorRgb: false, isNumericEac: true };
    case 'ETC2_RG11':
      return { formatId: ETC_WASM_FORMAT.ETC2_RG11, bytesPerBlock: 16, isColorRgb: false, isNumericEac: true };
    default:
      throw new Error(`compression not implemented for format: ${format}`);
  }
}

export class ETCCompressor implements ICompressor {
  readonly algorithmName = 'ETC';

  readonly supportedFormats = [...ETC_FORMATS];

  async compress(
    imageData: ImageData,
    options: CompressOptions = {}
  ): Promise<CompressionResult> {
    const format = options.format || 'ETC1_RGB';

    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    if (format === 'ETC2_R11_SIGNED' || format === 'ETC2_RG11_SIGNED') {
      throw new Error(
        '[ETC] signed EAC compression on RGBA8 input is disabled because 8-bit unsigned input does not preserve signed samples'
      );
    }

    const { width, height, data } = imageData;
    const extendedWidth = Math.ceil(width / 4) * 4;
    const extendedHeight = Math.ceil(height / 4) * 4;

    const module = await getETCModule();
    const { formatId, bytesPerBlock, isColorRgb, isNumericEac } = getEtcFormatInfo(format);
    const qualityProfile = this.getQualityProfile(options);
    const errorMetricId: ETCWasmErrorMetricId = isNumericEac
      ? ETC_WASM_ERROR_METRIC.NUMERIC
      : isColorRgb && qualityProfile.usePerceptual
        ? ETC_WASM_ERROR_METRIC.REC709
        : ETC_WASM_ERROR_METRIC.RGBA;

    const sourceData = padImageData(new Uint8Array(data), width, height, extendedWidth, extendedHeight);
    const outputByteLength = (extendedWidth / 4) * (extendedHeight / 4) * bytesPerBlock;

    let compressedData: Uint8Array;
    try {
      compressedData = withWasmBuffers(
        module,
        [
          { byteLength: sourceData.byteLength, label: 'ETC encode source RGBA' },
          { byteLength: outputByteLength, label: 'ETC encode output blocks' },
        ],
        ([srcPtr, dstPtr]) => {
          module.HEAPU8.set(sourceData, srcPtr);
          const status = module._tco_etc_encode_rgba8(
            srcPtr,
            sourceData.byteLength,
            extendedWidth,
            extendedHeight,
            formatId,
            qualityProfile.effort,
            errorMetricId,
            dstPtr,
            outputByteLength
          );
          if (status !== 1) {
            throw new Error(`etc2comp failed to encode ${format} (${extendedWidth}x${extendedHeight})`);
          }
          return module.HEAPU8.slice(dstPtr, dstPtr + outputByteLength);
        }
      );
    } catch (error) {
      wrapCodecError(this.algorithmName, 'compress', error);
    }

    return {
      data: compressedData,
      width: extendedWidth,
      height: extendedHeight,
      format,
      blockSize: { width: 4, height: 4 },
      metadata: {
        originalWidth: width,
        originalHeight: height,
        etcQualityProfile: qualityProfile.name,
        etcEffort: qualityProfile.effort,
        perceptualApplied: isColorRgb && qualityProfile.usePerceptual,
      },
    };
  }

  private getQualityProfile(options: CompressOptions): EtcQualityProfile {
    const requested = (options as { etcpackQuality?: string; etcQuality?: string }).etcQuality ??
      (options as { etcpackQuality?: string }).etcpackQuality;
    if (requested === 'quality') {
      return { name: 'quality', effort: 20, usePerceptual: true };
    }
    if (requested === 'balanced') {
      return { name: 'balanced', effort: 10, usePerceptual: true };
    }

    switch (options.quality) {
      case 'best':
      case 'exhaustive':
      case 'verythorough':
        return { name: 'quality', effort: 40, usePerceptual: true };
      case 'high':
      case 'thorough':
        return { name: 'quality', effort: 20, usePerceptual: true };
      case 'medium':
        return { name: 'balanced', effort: 10, usePerceptual: true };
      default:
        return { name: 'fast', effort: 0, usePerceptual: false };
    }
  }
}

export default new ETCCompressor();
