/**
 * DDS (DirectDraw Surface) Encoder Implementation
 * Encodes images to DDS format with BCN compression
 */

import { BaseEncoder } from '../../core/index';
import type { ImageData, EncodeOptions, EncodeResult, SourceImageData } from '../../core/index';
import { DDSProtocol } from '../../core/index';
import { compressByFormat } from '../codecs/codec-service';
import type { CompressOptions } from '../../core/index';

export interface DDSEncodeOptions extends EncodeOptions {
  /**
   * BCN format to use:
   * - BC1 (DXT1): RGB or RGBA with 1-bit alpha
   * - BC2 (DXT3): RGBA with explicit alpha
   * - BC3 (DXT5): RGBA with interpolated alpha
   * - BC4: Single channel (R)
   * - BC5: Dual channel (RG)
   * - BC6H: HDR RGB
   * - BC7: High quality RGBA
   */
  format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7';

  /**
   * Quality level (0-18 for BC1-BC5, 0-4 for BC7)
   * Higher = better quality but slower encoding
   */
  qualityLevel?: number;

  /**
   * Reserved for backward-compatible callers. Must remain false until the
   * encoder writes a complete mip payload chain.
   */
  generateMipmaps?: boolean;

  /**
   * For BC1: allow 3-color mode
   */
  allow3Color?: boolean;

  /**
   * For BC4/BC5: which channel(s) to encode
   * BC4: 0=R, 1=G, 2=B
   * BC5: [chan0, chan1], e.g., [0, 1] for RG
   */
  channels?: number | [number, number];
}

export class DDSEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'DDS';
  }

  getExtension(): string {
    return '.dds';
  }

  async encode(
    imageData: ImageData,
    options: DDSEncodeOptions
  ): Promise<EncodeResult> {
    this.validateImageData(imageData);

    if (options.generateMipmaps === true) {
      throw new Error(
        'DDS mipmap generation is disabled until complete mip payload chains are implemented'
      );
    }

    const { width, height } = imageData;
    const format = options.format;

    // Validate dimensions
    const validation = DDSProtocol.validateDimensions(width, height);
    if (!validation.valid && !validation.message?.includes('padded')) {
      throw new Error(validation.message);
    }

    // Map quality level to quality string
    const quality = this.mapQualityLevel(format, options.qualityLevel);

    // Compress using BCN compressor
    const compressOptions: CompressOptions = {
      format,
      quality,
    };

    // Add format-specific options
    if (options.allow3Color !== undefined) {
      compressOptions.allow3Color = options.allow3Color;
    }
    if (typeof options.channels === 'number') {
      compressOptions.channel = options.channels;
    } else if (Array.isArray(options.channels)) {
      compressOptions.channels = options.channels;
    }

    const compressionResult = await compressByFormat(imageData, compressOptions);

    // Build DDS file
    const ddsFile = DDSProtocol.buildFile(
      width,
      height,
      format,
      compressionResult.data,
      1,
      format === 'BC6H' || format === 'BC7' // Use DX10 header for BC6H/BC7
    );

    return {
      data: ddsFile,
      width,
      height,
      format,
    };
  }

  supportsSourceEncode(
    sourceImageData: SourceImageData,
    options?: Record<string, unknown>
  ): boolean {
    return (
      options?.format === 'BC6H' &&
      sourceImageData.pixelFormat === 'rgba32f' &&
      sourceImageData.dynamicRange === 'hdr'
    );
  }

  async encodeSource(
    sourceImageData: SourceImageData,
    options: DDSEncodeOptions | Record<string, unknown> = {}
  ): Promise<EncodeResult> {
    const ddsOptions = options as DDSEncodeOptions;
    if (ddsOptions.generateMipmaps === true) {
      throw new Error(
        'DDS mipmap generation is disabled until complete mip payload chains are implemented'
      );
    }

    if (
      ddsOptions.format !== 'BC6H' ||
      sourceImageData.pixelFormat !== 'rgba32f' ||
      !(sourceImageData.data instanceof Float32Array)
    ) {
      throw new Error('DDS source-aware encode currently supports only BC6H with rgba32f input');
    }

    const { width, height } = sourceImageData;
    const validation = DDSProtocol.validateDimensions(width, height);
    if (!validation.valid && !validation.message?.includes('padded')) {
      throw new Error(validation.message);
    }

    const compressionResult = await compressByFormat(
      {
        width,
        height,
        data: new Uint8Array(0),
      },
      {
        format: 'BC6H',
        quality: this.mapQualityLevel('BC6H', ddsOptions.qualityLevel),
        floatRgbaData: sourceImageData.data,
      }
    );

    const ddsFile = DDSProtocol.buildFile(
      width,
      height,
      'BC6H',
      compressionResult.data,
      1,
      true
    );

    return {
      data: ddsFile,
      width,
      height,
      format: 'BC6H',
    };
  }

  /**
   * Map numeric quality level to quality string
   */
  private mapQualityLevel(
    format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7',
    qualityLevel?: number
  ): 'low' | 'fast' | 'medium' | 'high' | 'best' {
    if (qualityLevel === undefined) {
      return 'medium';
    }

    if (format === 'BC7') {
      // BC7: 0-4
      if (qualityLevel <= 0) return 'fast';
      if (qualityLevel <= 1) return 'low';
      if (qualityLevel <= 2) return 'medium';
      if (qualityLevel <= 3) return 'high';
      return 'best';
    } else {
      // BC1-BC5: 0-18
      if (qualityLevel <= 6) return 'fast';
      if (qualityLevel <= 9) return 'low';
      if (qualityLevel <= 12) return 'medium';
      if (qualityLevel <= 15) return 'high';
      return 'best';
    }
  }

  /**
   * Estimate output file size
   */
  estimateSize(
    width: number,
    height: number,
    format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7',
    mipMapCount: number = 1
  ): number {
    return DDSProtocol.estimateFileSize(width, height, format, mipMapCount);
  }
}
