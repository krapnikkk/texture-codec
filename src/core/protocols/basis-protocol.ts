/**
 * Basis Universal File Format Protocol Implementation
 *
 * Basis Universal is a "supercompressed" GPU texture compression system that outputs
 * a highly compressed intermediate file format (.basis) that can be quickly transcoded
 * to a wide variety of GPU texture compression formats.
 *
 * File Structure:
 * - Magic Number: 0x4273 0x4273 (4 bytes, "sBs" in little-endian)
 * - Header Version: 0x10 or 0x13 (2 bytes)
 * - Header Size: Size of header in bytes (2 bytes)
 * - Total Slices: Number of slices (2 bytes)
 * - Total Images: Number of images (4 bytes)
 * - Texture Format: ETC1S or UASTC (1 byte)
 * - Y Flipped: Boolean flag (1 byte)
 * - Has Alpha: Boolean flag (1 byte)
 * - Additional metadata and compressed data follows
 *
 * Supported Formats:
 * - ETC1S (Basis-LZ/ETC1S): Universal format, transcodes to many GPU formats
 * - UASTC: High-quality LDR format
 * - UASTC HDR: High-quality HDR format
 *
 * Note: Basis uses little-endian byte order
 * Note: This protocol layer handles file validation and header parsing.
 *       Actual compression/decompression is done via basis_universal_wasm module.
 */

import { BinaryReader } from '../utils/binary-reader';
import { assertTextureFileSize } from '../utils/texture-limits';

/**
 * Basis file header structure
 */
export interface BasisHeader {
  magic: number;
  version: number;
  headerSize: number;
  totalSlices: number;
  totalImages: number;
  textureFormat: BasisTextureFormat;
  yFlipped: boolean;
  hasAlpha: boolean;
  width?: number;
  height?: number;
}

/**
 * Basis texture format enumeration
 */
export enum BasisTextureFormat {
  ETC1S = 0, // ETC1S/Basis-LZ format
  UASTC = 1, // UASTC format (high quality)
}

/**
 * Basis image information
 */
export interface BasisImageInfo {
  imageIndex: number;
  levelIndex: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

export class BasisProtocol {
  // Basis Universal 2-byte file signature: ('B' << 8) | 's' = 0x4273 (little-endian bytes [0x73, 0x42]).
  private static readonly MAGIC = 0x4273;
  private static readonly MIN_HEADER_SIZE = 77;
  private static readonly MIN_VERSION = 0x10;
  private static readonly FLAG_Y_FLIPPED = 2;
  private static readonly FLAG_HAS_ALPHA_SLICES = 4;

  /**
   * Validate if the data is a valid Basis file (per official basisu_file_headers.h)
   */
  static validate(data: Uint8Array): boolean {
    if (!data || data.length < this.MIN_HEADER_SIZE) {
      return false;
    }

    const sig = data[0] | (data[1] << 8);
    if (sig !== this.MAGIC) {
      return false;
    }

    const version = data[2] | (data[3] << 8);
    if (version < this.MIN_VERSION) {
      return false;
    }

    const headerSize = data[4] | (data[5] << 8);
    if (headerSize < this.MIN_HEADER_SIZE || headerSize > data.length) {
      return false;
    }

    return true;
  }

  /**
   * Parse Basis file header per basis_file_header (#pragma pack(1), 77 bytes).
   */
  static parseHeader(data: Uint8Array): BasisHeader {
    assertTextureFileSize(data, 'Basis file');
    if (!this.validate(data)) {
      throw new Error(
        'Invalid Basis file: magic number or version mismatch'
      );
    }

    const reader = new BinaryReader(data, true);
    const magic = reader.readUint16(); // offset 0..1
    const version = reader.readUint16(); // offset 2..3
    const headerSize = reader.readUint16(); // offset 4..5
    reader.skip(2 + 4 + 2); // header_crc16 (2), data_size (4), data_crc16 (2) -> offset 14

    const totalSlices = data[14] | (data[15] << 8) | (data[16] << 16);
    const totalImages = data[17] | (data[18] << 8) | (data[19] << 16);
    const textureFormatCode = data[20];
    const flags = data[21] | (data[22] << 8);
    const yFlipped = (flags & this.FLAG_Y_FLIPPED) !== 0;
    const hasAlpha = (flags & this.FLAG_HAS_ALPHA_SLICES) !== 0;

    // Extract base dimensions from the first basis_slice_desc (23 bytes) when present.
    reader.setOffset(65);
    const sliceDescOffset = reader.readUint32();
    let width: number | undefined;
    let height: number | undefined;
    if (totalSlices > 0 && sliceDescOffset >= headerSize && sliceDescOffset + 23 <= data.length) {
      const origWidth = data[sliceDescOffset + 5] | (data[sliceDescOffset + 6] << 8);
      const origHeight = data[sliceDescOffset + 7] | (data[sliceDescOffset + 8] << 8);
      if (origWidth > 0 && origHeight > 0) {
        width = origWidth;
        height = origHeight;
      }
    }

    return {
      magic,
      version,
      headerSize,
      totalSlices,
      totalImages,
      textureFormat:
        textureFormatCode === 0
          ? BasisTextureFormat.ETC1S
          : BasisTextureFormat.UASTC,
      yFlipped,
      hasAlpha,
      width,
      height,
    };
  }

  /**
   * Extract compressed data from Basis file
   * Note: This returns the entire file as basis_universal_wasm handles the full structure
   */
  static extractCompressedData(data: Uint8Array): Uint8Array {
    if (!this.validate(data)) {
      throw new Error('Invalid Basis file');
    }

    // Return the entire file as the transcoder needs the complete structure
    return data;
  }

  /**
   * Build a basic Basis file wrapper
   * Note: Actual encoding is done by basis_universal_wasm encoder
   * This is primarily for validation and metadata purposes
   */
  static buildFile(
    width: number,
    height: number,
    format: BasisTextureFormat,
    hasAlpha: boolean,
    encodedData: Uint8Array
  ): Uint8Array {
    if (width <= 0 || height <= 0) {
      throw new Error(`Invalid texture dimensions: ${width}x${height}`);
    }

    // For Basis files, we typically let basis_universal_wasm encoder
    // handle the complete file construction
    // This method is here for protocol completeness
    return encodedData;
  }

  /**
   * Get format name from format code
   */
  static getFormatName(format: BasisTextureFormat): string {
    switch (format) {
      case BasisTextureFormat.ETC1S:
        return 'ETC1S (Basis-LZ)';
      case BasisTextureFormat.UASTC:
        return 'UASTC';
      default:
        return 'Unknown';
    }
  }

  /**
   * Get format description
   */
  static getFormatInfo(format: BasisTextureFormat): {
    name: string;
    description: string;
    quality: string;
    compression: string;
  } {
    switch (format) {
      case BasisTextureFormat.ETC1S:
        return {
          name: 'ETC1S (Basis-LZ)',
          description:
            'Universal supercompressed format that transcodes to many GPU formats',
          quality: 'Good - optimized for size',
          compression: 'Very High (lossy)',
        };
      case BasisTextureFormat.UASTC:
        return {
          name: 'UASTC',
          description:
            'High-quality universal format with excellent visual quality',
          quality: 'Excellent - near-lossless',
          compression: 'Moderate (optional RDO)',
        };
      default:
        return {
          name: 'Unknown',
          description: 'Unknown Basis format',
          quality: 'Unknown',
          compression: 'Unknown',
        };
    }
  }

  /**
   * Get all supported formats
   */
  static getSupportedFormats(): Array<{
    code: BasisTextureFormat;
    name: string;
    description: string;
  }> {
    return [
      {
        code: BasisTextureFormat.ETC1S,
        name: 'ETC1S (Basis-LZ)',
        description:
          'Universal format, transcodes to ETC1/2, BC1-5, PVRTC, ASTC, etc.',
      },
      {
        code: BasisTextureFormat.UASTC,
        name: 'UASTC',
        description:
          'High-quality format, transcodes to BC7, ASTC, ETC2, PVRTC2, etc.',
      },
    ];
  }

  /**
   * Get target transcode formats for a given Basis format
   */
  static getTranscodeFormats(
    basisFormat: BasisTextureFormat
  ): Array<{ name: string; description: string }> {
    if (basisFormat === BasisTextureFormat.ETC1S) {
      return [
        { name: 'ETC1', description: 'ETC1 RGB (mobile)' },
        { name: 'ETC2', description: 'ETC2 RGBA (mobile)' },
        { name: 'BC1', description: 'BC1/DXT1 RGB (desktop)' },
        { name: 'BC3', description: 'BC3/DXT5 RGBA (desktop)' },
        { name: 'BC4', description: 'BC4 R (desktop)' },
        { name: 'BC5', description: 'BC5 RG (desktop)' },
        { name: 'PVRTC1', description: 'PVRTC1 4bpp RGB/RGBA (iOS)' },
        { name: 'ASTC 4x4', description: 'ASTC 4x4 (mobile)' },
        { name: 'ATC', description: 'ATC RGB/RGBA (Qualcomm)' },
        { name: 'FXT1', description: 'FXT1 RGB (Intel)' },
        { name: 'RGBA32', description: 'Uncompressed RGBA32' },
      ];
    } else {
      // UASTC
      return [
        { name: 'BC7', description: 'BC7 RGBA (desktop, highest quality)' },
        { name: 'ASTC 4x4', description: 'ASTC 4x4 (mobile, highest quality)' },
        { name: 'ETC2', description: 'ETC2 RGBA (mobile)' },
        { name: 'BC1', description: 'BC1/DXT1 RGB (desktop)' },
        { name: 'BC3', description: 'BC3/DXT5 RGBA (desktop)' },
        { name: 'PVRTC2', description: 'PVRTC2 4bpp RGBA (iOS)' },
        { name: 'RGBA32', description: 'Uncompressed RGBA32' },
      ];
    }
  }

  /**
   * Check if the format is valid
   */
  static isValidFormat(format: number): boolean {
    return (
      format === BasisTextureFormat.ETC1S ||
      format === BasisTextureFormat.UASTC
    );
  }

  /**
   * Calculate approximate file size for a given texture
   * Note: Actual size depends on quality settings and content
   */
  static estimateFileSize(
    width: number,
    height: number,
    format: BasisTextureFormat,
    hasAlpha: boolean,
    mipLevels: number = 1
  ): number {
    // Calculate total pixels across all mip levels
    let totalPixels = 0;
    let w = width;
    let h = height;
    for (let i = 0; i < mipLevels; i++) {
      totalPixels += w * h;
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }

    // Estimate bytes per pixel based on format
    let bytesPerPixel: number;
    if (format === BasisTextureFormat.ETC1S) {
      // ETC1S typically achieves 0.5-1.5 bits per pixel
      bytesPerPixel = hasAlpha ? 0.15 : 0.10;
    } else {
      // UASTC typically uses 8 bits per pixel (1 byte)
      bytesPerPixel = 1.0;
    }

    // Add header overhead (approximately 256 bytes)
    const headerSize = 256;

    return Math.ceil(totalPixels * bytesPerPixel + headerSize);
  }

  /**
   * Validate texture dimensions for Basis encoding
   */
  static validateDimensions(width: number, height: number): {
    valid: boolean;
    message?: string;
  } {
    // Basis supports any dimensions, but powers of 2 are recommended for mipmaps
    if (width <= 0 || height <= 0) {
      return {
        valid: false,
        message: 'Width and height must be positive',
      };
    }

    if (width > 16384 || height > 16384) {
      return {
        valid: false,
        message: 'Maximum dimension is 16384 pixels',
      };
    }

    // Check if power of 2 for optimal mipmap support
    const isPowerOf2 = (n: number) => n > 0 && (n & (n - 1)) === 0;
    if (!isPowerOf2(width) || !isPowerOf2(height)) {
      return {
        valid: true,
        message:
          'Warning: Non-power-of-2 dimensions may not generate optimal mipmaps',
      };
    }

    return { valid: true };
  }
}
