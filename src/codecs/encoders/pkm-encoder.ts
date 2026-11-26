/**
 * PKM (ETC1/ETC2) Encoder Implementation
 * PKM is a simple container format for ETC1/ETC2 compressed textures
 */

import { BaseEncoder } from '../../core/index';
import type { ImageData, EncodeOptions, EncodeResult } from '../../core/index';
import { PKMProtocol, PKMFormat } from '../../core/index';
import { compressByFormat } from '../codecs/codec-service';

export interface PKMEncodeOptions extends EncodeOptions {
  /**
   * PKM format to use:
   * - 'ETC1': ETC1 RGB (legacy, maximum compatibility)
   * - 'ETC2_RGB': ETC2 RGB (improved quality)
   * - 'ETC2_RGBA': ETC2 RGBA (full alpha channel)
   * - 'ETC2_RGBA1': ETC2 RGB + 1-bit alpha (punchthrough alpha)
   * - 'EAC_R11': EAC R11 single channel (grayscale/heightmap)
   * - 'EAC_RG11': EAC RG11 dual channel (normal maps)
   * - 'ETC2_SRGB': ETC2 RGB with sRGB color space
   * - 'ETC2_SRGBA': ETC2 RGBA with sRGB color space
   * - 'ETC2_SRGBA1': ETC2 RGBA1 with sRGB color space
   */
  format?: 'ETC1' | 'ETC2_RGB' | 'ETC2_RGBA' | 'ETC2_RGBA1' | 'EAC_R11' | 'EAC_RG11' | 'ETC2_SRGB' | 'ETC2_SRGBA' | 'ETC2_SRGBA1';
}

export class PKMEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'PKM (ETC1)';
  }

  getExtension(): string {
    return '.pkm';
  }

  async encode(imageData: ImageData, options?: PKMEncodeOptions): Promise<EncodeResult> {
    this.validateImageData(imageData);

    const { width, height } = imageData;

    // Determine ETC format and PKM format code
    const format = options?.format || 'ETC1';
    const { etcFormat, pkmFormatCode, displayName } = this.mapFormatToCodes(format);

    const compressionResult = await compressByFormat(imageData, {
      format: etcFormat,
    });

    // Use PKMProtocol to build the complete PKM file
    const pkmData = PKMProtocol.buildFile(width, height, pkmFormatCode, compressionResult.data);

    return {
      data: pkmData,
      width,
      height,
      format: displayName,
    };
  }

  /**
   * Map user-friendly format name to ETC format and PKM format code
   */
  private mapFormatToCodes(format: string): {
    etcFormat: string;
    pkmFormatCode: PKMFormat;
    displayName: string;
  } {
    switch (format) {
      case 'ETC1':
        return {
          etcFormat: 'ETC1_RGB',
          pkmFormatCode: PKMFormat.ETC1_RGB_NO_MIPMAPS,
          displayName: 'ETC1 RGB',
        };
      case 'ETC2_RGB':
        return {
          etcFormat: 'ETC2_RGB',
          pkmFormatCode: PKMFormat.ETC2_RGB_NO_MIPMAPS,
          displayName: 'ETC2 RGB',
        };
      case 'ETC2_RGBA':
        return {
          etcFormat: 'ETC2_RGBA',
          pkmFormatCode: PKMFormat.ETC2_RGBA_NO_MIPMAPS,
          displayName: 'ETC2 RGBA',
        };
      case 'ETC2_RGBA1':
        return {
          etcFormat: 'ETC2_RGB_A1',
          pkmFormatCode: PKMFormat.ETC2_RGBA1_NO_MIPMAPS,
          displayName: 'ETC2 RGBA1',
        };
      case 'EAC_R11':
        return {
          etcFormat: 'ETC2_R11',
          pkmFormatCode: PKMFormat.ETC2_R_NO_MIPMAPS,
          displayName: 'EAC R11',
        };
      case 'EAC_RG11':
        return {
          etcFormat: 'ETC2_RG11',
          pkmFormatCode: PKMFormat.ETC2_RG_NO_MIPMAPS,
          displayName: 'EAC RG11',
        };
      case 'ETC2_SRGB':
        return {
          etcFormat: 'ETC2_RGB',
          pkmFormatCode: PKMFormat.ETC2_SRGB_NO_MIPMAPS,
          displayName: 'ETC2 sRGB',
        };
      case 'ETC2_SRGBA':
        return {
          etcFormat: 'ETC2_RGBA',
          pkmFormatCode: PKMFormat.ETC2_SRGBA_NO_MIPMAPS,
          displayName: 'ETC2 sRGBA',
        };
      case 'ETC2_SRGBA1':
        return {
          etcFormat: 'ETC2_RGB_A1',
          pkmFormatCode: PKMFormat.ETC2_SRGBA1_NO_MIPMAPS,
          displayName: 'ETC2 sRGBA1',
        };
      default:
        return {
          etcFormat: 'ETC1_RGB',
          pkmFormatCode: PKMFormat.ETC1_RGB_NO_MIPMAPS,
          displayName: 'ETC1 RGB',
        };
    }
  }
}

