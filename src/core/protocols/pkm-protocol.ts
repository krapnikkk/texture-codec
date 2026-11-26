/**
 * PKM File Format Protocol Implementation
 *
 * PKM is a simple container format for ETC1/ETC2 compressed textures.
 * It was created by Ericsson and is commonly used for Android texture compression.
 *
 * File Structure (16-byte header + compressed data):
 * - Magic Number: "PKM " (4 bytes, ASCII)
 * - Version: "10" or "20" (2 bytes, ASCII)
 *   - "10" = PKM 1.0 (ETC1 only)
 *   - "20" = PKM 2.0 (ETC2 support)
 * - Format: (2 bytes, big-endian)
 *   - 0x0000 = ETC1_RGB_NO_MIPMAPS
 *   - 0x0001 = ETC2PACKAGE_RGB_NO_MIPMAPS
 *   - 0x0003 = ETC2PACKAGE_RGBA_NO_MIPMAPS
 *   - 0x0004 = ETC2PACKAGE_RGBA1_NO_MIPMAPS
 *   - 0x0005 = ETC2PACKAGE_R_NO_MIPMAPS
 *   - 0x0006 = ETC2PACKAGE_RG_NO_MIPMAPS
 *   - 0x0007 = ETC2PACKAGE_R_SIGNED_NO_MIPMAPS
 *   - 0x0008 = ETC2PACKAGE_RG_SIGNED_NO_MIPMAPS
 * - Extended Width: padded width in big-endian (2 bytes)
 * - Extended Height: padded height in big-endian (2 bytes)
 * - Original Width: original width in big-endian (2 bytes)
 * - Original Height: original height in big-endian (2 bytes)
 * - Compressed Data: ETC1/ETC2 compressed blocks
 *
 * Note: PKM uses big-endian byte order
 * Note: Dimensions are padded to multiples of 4 for ETC1/ETC2 block compression
 */

import { BinaryReader } from '../utils/binary-reader';
import { BinaryWriter } from '../utils/binary-writer';
import {
  assertTextureDimensions,
  assertTextureFileSize,
  checkedAdd,
  checkedCeilDiv,
  checkedMultiply,
} from '../utils/texture-limits';

export interface PKMHeader {
  magic: string;
  version: string;
  format: number;
  extendedWidth: number;
  extendedHeight: number;
  originalWidth: number;
  originalHeight: number;
}

export enum PKMFormat {
  ETC1_RGB_NO_MIPMAPS = 0x0000,
  ETC2_RGB_NO_MIPMAPS = 0x0001,
  ETC2_RGBA_NO_MIPMAPS_OLD = 0x0002,
  ETC2_RGBA_NO_MIPMAPS = 0x0003,
  ETC2_RGBA1_NO_MIPMAPS = 0x0004,
  ETC2_R_NO_MIPMAPS = 0x0005,
  ETC2_RG_NO_MIPMAPS = 0x0006,
  ETC2_R_SIGNED_NO_MIPMAPS = 0x0007,
  ETC2_RG_SIGNED_NO_MIPMAPS = 0x0008,
  ETC2_SRGB_NO_MIPMAPS = 0x0009,
  ETC2_SRGBA_NO_MIPMAPS = 0x000a,
  ETC2_SRGBA1_NO_MIPMAPS = 0x000b,
}

export class PKMProtocol {
  private static readonly MAGIC = 'PKM ';
  private static readonly HEADER_SIZE = 16;
  private static readonly VERSION_10 = '10';
  private static readonly VERSION_20 = '20';

  /**
   * Validate if the data is a valid PKM file
   */
  static validate(data: Uint8Array): boolean {
    if (!data || data.length < this.HEADER_SIZE) {
      return false;
    }

    // Check magic number
    const magic = String.fromCharCode(...data.slice(0, 4));
    if (magic !== this.MAGIC) {
      return false;
    }

    // Check version
    const version = String.fromCharCode(...data.slice(4, 6));
    if (version !== this.VERSION_10 && version !== this.VERSION_20) {
      return false;
    }

    return true;
  }

  /**
   * Parse PKM file header
   */
  static parseHeader(data: Uint8Array): PKMHeader {
    assertTextureFileSize(data, 'PKM file');
    if (!this.validate(data)) {
      throw new Error('Invalid PKM file: magic number or version mismatch');
    }

    const reader = new BinaryReader(data, false); // PKM uses big-endian

    const magic = reader.readString(4);
    const version = reader.readString(2);
    const format = reader.readUint16();
    const extendedWidth = reader.readUint16();
    const extendedHeight = reader.readUint16();
    const originalWidth = reader.readUint16();
    const originalHeight = reader.readUint16();

    // Validate format code
    if (!this.isValidFormat(format)) {
      throw new Error(`Invalid PKM format code: 0x${format.toString(16).padStart(4, '0')}`);
    }

    assertTextureDimensions(originalWidth, originalHeight, 1, 4, 'PKM texture');
    assertTextureDimensions(extendedWidth, extendedHeight, 1, 4, 'PKM extended texture');

    if (extendedWidth < originalWidth || extendedHeight < originalHeight) {
      throw new Error('Extended dimensions cannot be smaller than original dimensions');
    }
    if (extendedWidth % 4 !== 0 || extendedHeight % 4 !== 0) {
      throw new Error('PKM extended dimensions must be multiples of 4');
    }
    if (extendedWidth - originalWidth > 3 || extendedHeight - originalHeight > 3) {
      throw new Error('PKM extended dimensions contain invalid padding');
    }
    if (version === this.VERSION_10 && format !== PKMFormat.ETC1_RGB_NO_MIPMAPS) {
      throw new Error('PKM 1.0 only supports ETC1 RGB payloads');
    }

    return {
      magic,
      version,
      format,
      extendedWidth,
      extendedHeight,
      originalWidth,
      originalHeight,
    };
  }

  /**
   * Build PKM file from header and compressed data
   */
  static buildFile(
    width: number,
    height: number,
    format: PKMFormat,
    compressedData: Uint8Array
  ): Uint8Array {
    if (!this.isValidFormat(format)) {
      throw new Error(`Invalid PKM format: ${format}`);
    }

    // Calculate extended dimensions (must be multiples of 4)
    const extendedWidth = Math.ceil(width / 4) * 4;
    const extendedHeight = Math.ceil(height / 4) * 4;

    // Determine version based on format
    const version = this.isETC2Format(format) ? this.VERSION_20 : this.VERSION_10;

    const fileByteLength = checkedAdd(
      this.HEADER_SIZE,
      compressedData.byteLength,
      'PKM file byte length'
    );
    const writer = new BinaryWriter(fileByteLength, false); // PKM uses big-endian

    // Write header
    writer.writeString(this.MAGIC); // Magic: "PKM "
    writer.writeString(version); // Version: "10" or "20"
    writer.writeUint16(format); // Format code
    writer.writeUint16(extendedWidth); // Extended width
    writer.writeUint16(extendedHeight); // Extended height
    writer.writeUint16(width); // Original width
    writer.writeUint16(height); // Original height

    // Write compressed data
    writer.writeBytes(compressedData);

    return writer.toUint8Array();
  }

  /**
   * Extract compressed data from PKM file
   */
  static extractCompressedData(data: Uint8Array): Uint8Array {
    if (!this.validate(data)) {
      throw new Error('Invalid PKM file');
    }

    return data.slice(this.HEADER_SIZE);
  }

  /**
   * Calculate the expected size of compressed data
   * ETC1/ETC2 uses 8 bytes per 4x4 block (64 bits per block)
   */
  static calculateCompressedSize(width: number, height: number, format: PKMFormat): number {
    const blocksX = checkedCeilDiv(width, 4, 'PKM block count X');
    const blocksY = checkedCeilDiv(height, 4, 'PKM block count Y');
    const blockCount = checkedMultiply(blocksX, blocksY, 'PKM block count');
    const bytesPerBlock =
      format === PKMFormat.ETC2_RGBA_NO_MIPMAPS_OLD ||
      format === PKMFormat.ETC2_RGBA_NO_MIPMAPS ||
      format === PKMFormat.ETC2_RG_NO_MIPMAPS ||
      format === PKMFormat.ETC2_RG_SIGNED_NO_MIPMAPS ||
      format === PKMFormat.ETC2_SRGBA_NO_MIPMAPS
        ? 16
        : 8;
    return checkedMultiply(blockCount, bytesPerBlock, 'PKM compressed byte length');
  }

  /**
   * Check if the format code is valid
   */
  static isValidFormat(format: number): boolean {
    return Object.values(PKMFormat).includes(format);
  }

  /**
   * Check if the format is ETC2 (requires PKM 2.0)
   */
  static isETC2Format(format: PKMFormat): boolean {
    return format !== PKMFormat.ETC1_RGB_NO_MIPMAPS;
  }

  /**
   * Get format name from format code
   */
  static getFormatName(format: PKMFormat): string {
    switch (format) {
      case PKMFormat.ETC1_RGB_NO_MIPMAPS:
        return 'ETC1_RGB_NO_MIPMAPS';
      case PKMFormat.ETC2_RGB_NO_MIPMAPS:
        return 'ETC2_RGB_NO_MIPMAPS';
      case PKMFormat.ETC2_RGBA_NO_MIPMAPS_OLD:
        return 'ETC2_RGBA_NO_MIPMAPS_OLD';
      case PKMFormat.ETC2_RGBA_NO_MIPMAPS:
        return 'ETC2_RGBA_NO_MIPMAPS';
      case PKMFormat.ETC2_RGBA1_NO_MIPMAPS:
        return 'ETC2_RGBA1_NO_MIPMAPS';
      case PKMFormat.ETC2_R_NO_MIPMAPS:
        return 'ETC2_R_NO_MIPMAPS';
      case PKMFormat.ETC2_RG_NO_MIPMAPS:
        return 'ETC2_RG_NO_MIPMAPS';
      case PKMFormat.ETC2_R_SIGNED_NO_MIPMAPS:
        return 'ETC2_R_SIGNED_NO_MIPMAPS';
      case PKMFormat.ETC2_RG_SIGNED_NO_MIPMAPS:
        return 'ETC2_RG_SIGNED_NO_MIPMAPS';
      case PKMFormat.ETC2_SRGB_NO_MIPMAPS:
        return 'ETC2_SRGB_NO_MIPMAPS';
      case PKMFormat.ETC2_SRGBA_NO_MIPMAPS:
        return 'ETC2_SRGBA_NO_MIPMAPS';
      case PKMFormat.ETC2_SRGBA1_NO_MIPMAPS:
        return 'ETC2_SRGBA1_NO_MIPMAPS';
      default:
        return 'Unknown';
    }
  }

  /**
   * Get format description
   */
  static getFormatInfo(format: PKMFormat): {
    name: string;
    version: string;
    channels: string;
    description: string;
  } {
    switch (format) {
      case PKMFormat.ETC1_RGB_NO_MIPMAPS:
        return {
          name: 'ETC1 RGB',
          version: 'PKM 1.0',
          channels: 'RGB',
          description: 'Legacy ETC1 format, RGB only, no alpha channel',
        };
      case PKMFormat.ETC2_RGB_NO_MIPMAPS:
        return {
          name: 'ETC2 RGB',
          version: 'PKM 2.0',
          channels: 'RGB',
          description: 'ETC2 RGB format with improved quality over ETC1',
        };
      case PKMFormat.ETC2_RGBA_NO_MIPMAPS:
      case PKMFormat.ETC2_RGBA_NO_MIPMAPS_OLD:
        return {
          name: 'ETC2 RGBA',
          version: 'PKM 2.0',
          channels: 'RGBA',
          description: 'ETC2 format with full alpha channel support',
        };
      case PKMFormat.ETC2_RGBA1_NO_MIPMAPS:
        return {
          name: 'ETC2 RGBA1',
          version: 'PKM 2.0',
          channels: 'RGBA',
          description: 'ETC2 format with punchthrough alpha (1-bit alpha)',
        };
      case PKMFormat.ETC2_R_NO_MIPMAPS:
        return {
          name: 'ETC2 R11',
          version: 'PKM 2.0',
          channels: 'R',
          description: 'Single-channel format for grayscale or heightmaps',
        };
      case PKMFormat.ETC2_RG_NO_MIPMAPS:
        return {
          name: 'ETC2 RG11',
          version: 'PKM 2.0',
          channels: 'RG',
          description: 'Dual-channel format for normal maps',
        };
      case PKMFormat.ETC2_R_SIGNED_NO_MIPMAPS:
        return {
          name: 'ETC2 R11 Signed',
          version: 'PKM 2.0',
          channels: 'R',
          description: 'Single-channel signed format for signed distance/height data',
        };
      case PKMFormat.ETC2_RG_SIGNED_NO_MIPMAPS:
        return {
          name: 'ETC2 RG11 Signed',
          version: 'PKM 2.0',
          channels: 'RG',
          description: 'Dual-channel signed format for signed vector data',
        };
      case PKMFormat.ETC2_SRGB_NO_MIPMAPS:
        return {
          name: 'ETC2 sRGB',
          version: 'PKM 2.0',
          channels: 'RGB',
          description: 'ETC2 RGB format with sRGB color space',
        };
      case PKMFormat.ETC2_SRGBA_NO_MIPMAPS:
        return {
          name: 'ETC2 sRGBA',
          version: 'PKM 2.0',
          channels: 'RGBA',
          description: 'ETC2 RGBA format with sRGB color space',
        };
      case PKMFormat.ETC2_SRGBA1_NO_MIPMAPS:
        return {
          name: 'ETC2 sRGBA1',
          version: 'PKM 2.0',
          channels: 'RGBA',
          description: 'ETC2 punchthrough alpha with sRGB color space',
        };
      default:
        return {
          name: 'Unknown',
          version: 'Unknown',
          channels: 'Unknown',
          description: 'Unknown PKM format',
        };
    }
  }

  /**
   * Get all supported formats
   */
  static getSupportedFormats(): Array<{
    code: PKMFormat;
    name: string;
    version: string;
  }> {
    return [
      { code: PKMFormat.ETC1_RGB_NO_MIPMAPS, name: 'ETC1 RGB', version: 'PKM 1.0' },
      { code: PKMFormat.ETC2_RGB_NO_MIPMAPS, name: 'ETC2 RGB', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_RGBA_NO_MIPMAPS, name: 'ETC2 RGBA', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_RGBA1_NO_MIPMAPS, name: 'ETC2 RGBA1', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_R_NO_MIPMAPS, name: 'ETC2 R11', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_RG_NO_MIPMAPS, name: 'ETC2 RG11', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_R_SIGNED_NO_MIPMAPS, name: 'ETC2 R11 Signed', version: 'PKM 2.0' },
      { code: PKMFormat.ETC2_RG_SIGNED_NO_MIPMAPS, name: 'ETC2 RG11 Signed', version: 'PKM 2.0' },
    ];
  }
}
