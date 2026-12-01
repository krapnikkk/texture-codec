/**
 * PKM (ETC1/ETC2) Decoder Implementation
 * PKM is a simple container format for ETC1/ETC2 compressed textures
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import { PKMProtocol } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { ETCDecompressor } from '../decompressors/etc-decompressor';

const etcDecompressor = /*#__PURE__*/ new ETCDecompressor();

export class PKMDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'PKM (ETC1/ETC2)';
  }

  getExtension(): string {
    return '.pkm';
  }

  validate(fileData: Uint8Array): boolean {
    return PKMProtocol.validate(fileData);
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    // Validate file
    if (!this.validate(fileData)) {
      throw new Error('Invalid PKM file format');
    }

    // Use PKMProtocol to parse header
    const header = PKMProtocol.parseHeader(fileData);
    const formatInfo = PKMProtocol.getFormatInfo(header.format);

    // Extract compressed data
    const compressedData = PKMProtocol.extractCompressedData(fileData);
    const expectedSize = PKMProtocol.calculateCompressedSize(
      header.extendedWidth,
      header.extendedHeight,
      header.format
    );
    if (compressedData.length !== expectedSize) {
      throw new Error(
        `Invalid PKM payload size. Expected ${expectedSize} bytes, got ${compressedData.length}`
      );
    }

    // Map PKM format code to ETC format string
    const etcFormat = this.mapPKMFormatToETC(header.format);

    const decompressionResult = await decompressWithDecompressor(
      etcDecompressor,
      compressedData,
      {
        format: etcFormat,
        width: header.extendedWidth,
        height: header.extendedHeight,
      }
    );

    // Crop to original dimensions if needed
    const croppedData = this.cropTexture(
      decompressionResult.data,
      header.extendedWidth,
      header.extendedHeight,
      header.originalWidth,
      header.originalHeight,
      4
    );

    return {
      width: header.originalWidth,
      height: header.originalHeight,
      format: formatInfo.name,
      data: croppedData,
      metadata: {
        pixelFormat: etcFormat,
        colorSpace: header.format >= 0x0009 && header.format <= 0x000b ? 'srgb' : 'linear',
        channelType: 'unorm',
        topology: '2d',
      },
    };
  }

  /**
   * Map PKM format code to ETC format string
   */
  private mapPKMFormatToETC(formatCode: number): string {
    switch (formatCode) {
      case 0x0000: // ETC1_RGB_NO_MIPMAPS
        return 'ETC1_RGB';
      case 0x0001: // ETC2_RGB_NO_MIPMAPS
        return 'ETC2_RGB';
      case 0x0003: // ETC2_RGBA_NO_MIPMAPS
      case 0x0002: // Legacy ETC2_RGBA_NO_MIPMAPS
        return 'ETC2_RGBA';
      case 0x0004: // ETC2_RGBA1_NO_MIPMAPS
        return 'ETC2_RGB_A1';
      case 0x0005: // ETC2_R_NO_MIPMAPS (EAC R11)
        return 'ETC2_R11';
      case 0x0006: // ETC2_RG_NO_MIPMAPS (EAC RG11)
        return 'ETC2_RG11';
      case 0x0007: // ETC2_R_SIGNED_NO_MIPMAPS
        return 'ETC2_R11_SIGNED';
      case 0x0008: // ETC2_RG_SIGNED_NO_MIPMAPS
        return 'ETC2_RG11_SIGNED';
      case 0x0009: // ETC2_SRGB_NO_MIPMAPS
        return 'ETC2_RGB'; // sRGB uses same compression as RGB
      case 0x000a: // ETC2_SRGBA_NO_MIPMAPS
        return 'ETC2_RGBA'; // sRGBA uses same compression as RGBA
      case 0x000b: // ETC2_SRGBA1_NO_MIPMAPS
        return 'ETC2_RGB_A1'; // sRGBA1 uses same compression as RGBA1
      default:
        throw new Error(`Unsupported PKM format code: 0x${formatCode.toString(16).toUpperCase().padStart(4, '0')}`);
    }
  }

  /**
   * Crop texture from extended dimensions to original dimensions
   */
  private cropTexture(
    data: Uint8Array,
    extendedWidth: number,
    extendedHeight: number,
    originalWidth: number,
    originalHeight: number,
    channels: number
  ): Uint8Array {
    // If dimensions match, no cropping needed
    if (extendedWidth === originalWidth && extendedHeight === originalHeight) {
      return data;
    }

    const croppedData = new Uint8Array(originalWidth * originalHeight * channels);

    for (let y = 0; y < originalHeight; y++) {
      const srcOffset = y * extendedWidth * channels;
      const dstOffset = y * originalWidth * channels;
      const rowSize = originalWidth * channels;

      croppedData.set(data.slice(srcOffset, srcOffset + rowSize), dstOffset);
    }

    return croppedData;
  }
}
