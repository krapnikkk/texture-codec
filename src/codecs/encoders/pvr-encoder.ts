import type { EncodeOptions, ImageData, SourceImageData } from '../../core/index';
import type { EncodeResult } from '../../core/index';
import type { PVREncodeOptions } from './pvr/model';
import type { TextureAsset } from '../../core/index';
import { BaseEncoder } from '../../core/index';
import { PVR_V3_FOURCC, PVRChannelType, PVRColorSpace, PVRMetadataKey, PVRProtocol } from '../../core/index';
import { assertPVRLayoutMatchesOfficialCore } from '../protocols/pvr-official-core';
import { concatenateLevels, encodeLevel } from './pvr/source-codec';
import { encodePvrAsset } from './pvr/asset-encode';
import { encodePvrSource } from './pvr/source-encode';
import { generateRgba8MipChain } from '../../core/index';
import {
  PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS,
  PVR_SOURCE_ENCODE_FORMATS,
} from '../../core/index';
import { getChannelType, getPixelFormat, isCertifiedFormat, isPvrtcFormat, preservesAlpha } from './pvr/policy';
import { isPowerOfTwo } from '../../core/index';

export class PVREncoder extends BaseEncoder {
  getFormatName(): string {
    return 'PVR';
  }

  getExtension(): string {
    return '.pvr';
  }

  supportsSourceEncode(
    sourceImageData: SourceImageData,
    options?: Record<string, unknown>
  ): boolean {
    const format = typeof options?.format === 'string' ? options.format : undefined;
    if (!format) {
      return false;
    }
    if (PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS.includes(format)) {
      return (
        sourceImageData.pixelFormat === 'rgba32f' &&
        sourceImageData.dynamicRange === 'hdr'
      );
    }
    return PVR_SOURCE_ENCODE_FORMATS.includes(format);
  }

  async encodeSource(
    sourceImageData: SourceImageData,
    options: PVREncodeOptions | Record<string, unknown> = {}
  ): Promise<EncodeResult> {
    return encodePvrSource(sourceImageData, options as PVREncodeOptions);
  }

  async encodeAsset(
    asset: TextureAsset,
    options: PVREncodeOptions | Record<string, unknown> = {}
  ): Promise<EncodeResult> {
    return encodePvrAsset(asset, options as PVREncodeOptions);
  }

  async encode(
    imageData: ImageData,
    options?: EncodeOptions | PVREncodeOptions
  ): Promise<EncodeResult> {
    this.validateImageData(imageData);
    const pvrOptions = options as PVREncodeOptions | undefined;
    const format = pvrOptions?.format ?? 'PVRTC_4BPP_RGB';

    if (!isCertifiedFormat(format)) {
      throw new Error(`Unsupported PVR encode format: ${format}`);
    }
    if (
      isPvrtcFormat(format) &&
      (imageData.width !== imageData.height ||
        imageData.width <
        (format === 'PVRTC_2BPP_RGB' || format === 'PVRTC_2BPP_RGBA' ? 16 : 8) ||
        !isPowerOfTwo(imageData.width))
    ) {
      throw new Error(
        `PVR ${format} encode requires square power-of-two dimensions of at least ${format === 'PVRTC_2BPP_RGB' || format === 'PVRTC_2BPP_RGBA' ? 16 : 8}x${format === 'PVRTC_2BPP_RGB' || format === 'PVRTC_2BPP_RGBA' ? 16 : 8}, got ${imageData.width}x${imageData.height}`
      );
    }

    const colorSpace =
      pvrOptions?.colorSpace === 'srgb' ? PVRColorSpace.SRGB : PVRColorSpace.LINEAR_RGB;
    if (
      (format === 'ETC2_R11' ||
        format === 'ETC2_RG11' ||
        format === 'BC4' ||
        format === 'BC5' ||
        format === 'A8' ||
        format === 'R8' ||
        format === 'RG8' ||
        format === 'L8' ||
        format === 'AL4' ||
        format === 'R5G6B5' ||
        format === 'RGBA4' ||
        format === 'ARGB4' ||
        format === 'R5G5B5A1' ||
        format === 'A1R5G5B5') &&
      colorSpace !== PVRColorSpace.LINEAR_RGB
    ) {
      throw new Error(`PVR ${format} encode requires linear color space`);
    }

    const pixelFormat = getPixelFormat(format);
    const channelType = getChannelType(format);
    const mipLevels = pvrOptions?.generateMipmaps
      ? generateRgba8MipChain(
        imageData,
        colorSpace === PVRColorSpace.SRGB ? 'srgb' : 'linear',
        preservesAlpha(format) ? 'straight' : 'opaque'
      )
      : [imageData];
    const encodedLevels: Uint8Array[] = [];
    for (const mipLevel of mipLevels) {
      encodedLevels.push(
        await encodeLevel(mipLevel, format, colorSpace, pvrOptions?.quality)
      );
    }
    const textureData = concatenateLevels(encodedLevels);
    const metadata =
      format === 'AL4' ||
        format === 'R5G6B5' ||
        format === 'RGBA4' ||
        format === 'ARGB4' ||
        format === 'R5G5B5A1' ||
        format === 'A1R5G5B5'
        ? PVRProtocol.buildMetadataBlock(
          PVR_V3_FOURCC,
          PVRMetadataKey.PER_CHANNEL_TYPE,
          Uint8Array.of(
            PVRChannelType.UBYTE_NORM,
            PVRChannelType.UBYTE_NORM,
            PVRChannelType.UBYTE_NORM,
            PVRChannelType.UBYTE_NORM
          )
        )
        : undefined;

    const pvrFile = PVRProtocol.buildFile(
      imageData.width,
      imageData.height,
      pixelFormat,
      textureData,
      {
        colorSpace,
        channelType,
        mipmapCount: mipLevels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: imageData.width,
      height: imageData.height,
      format: `PVR (${format})`,
    };
  }
}

export type { PVREncodeOptions } from './pvr/model';
