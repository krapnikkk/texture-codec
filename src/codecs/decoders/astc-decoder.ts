/**
 * ASTC Decoder Implementation
 * Decodes ASTC compressed texture files to RGBA data
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import { ASTCProtocol } from '../../core/index';
import type { ASTCHeader } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { ASTCDecompressor } from '../decompressors/astc-decompressor';

const astcDecompressor = /*#__PURE__*/ new ASTCDecompressor();

/**
 * ASTC Decoder
 * Supports all standard ASTC block sizes (4x4, 5x4, 5x5, 6x5, 6x6, 8x5, 8x6, 8x8, 10x5, 10x6, 10x8, 10x10, 12x10, 12x12)
 */
export class ASTCDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'ASTC';
  }

  getExtension(): string {
    return '.astc';
  }

  validate(fileData: Uint8Array): boolean {
    return ASTCProtocol.validate(fileData);
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    // Validate file
    if (!this.validate(fileData)) {
      throw new Error('Invalid ASTC file format');
    }

    // Parse header using protocol layer
    const header: ASTCHeader = ASTCProtocol.parseHeader(fileData);

    // Extract compressed data using protocol layer
    const compressedData = ASTCProtocol.extractCompressedData(fileData);

    // Validate compressed data size
    const expectedSize = ASTCProtocol.calculateCompressedSize(
      header.width,
      header.height,
      header.blockX,
      header.blockY,
      header.depth,
      header.blockZ
    );

    if (compressedData.length !== expectedSize) {
      throw new Error(
        `Invalid compressed data size. Expected ${expectedSize} bytes, got ${compressedData.length} bytes`
      );
    }

    const blockSize = header.blockZ > 1
      ? `${header.blockX}x${header.blockY}x${header.blockZ}`
      : `${header.blockX}x${header.blockY}`;

    const formatInfo = ASTCProtocol.getBlockSizeInfo(header.blockX, header.blockY, header.blockZ);
    const metadata = {
      blockSize,
      depth: header.depth,
      sourceWidth: header.width,
      sourceHeight: header.height,
      quality: formatInfo.quality,
    };

    if (header.blockZ > 1 || header.depth > 1) {
      throw new Error(
        'Unsupported ASTC topology: 3D textures require a volume decode API; flattening slices into a 2D image is disabled'
      );
    }

    const decompressionResult = await decompressWithDecompressor(
      astcDecompressor,
      compressedData,
      {
        format: blockSize,
        width: header.width,
        height: header.height,
      }
    );

    return {
      width: header.width,
      height: header.height,
      format: `ASTC ${header.blockX}x${header.blockY} (${formatInfo.quality})`,
      data: decompressionResult.data,
      metadata,
    };
  }

  /**
   * Get metadata from ASTC file without decompressing
   */
  getMetadata(fileData: Uint8Array): {
    width: number;
    height: number;
    depth: number;
    blockSize: string;
    quality: string;
    compressedSize: number;
    bitsPerPixel: number;
  } | null {
    if (!this.validate(fileData)) {
      return null;
    }

    const header = ASTCProtocol.parseHeader(fileData);
    const formatInfo = ASTCProtocol.getBlockSizeInfo(header.blockX, header.blockY, header.blockZ);
    const compressedData = ASTCProtocol.extractCompressedData(fileData);

    const texelsPerBlock = header.blockX * header.blockY * header.blockZ;
    const bitsPerPixel = (16 * 8) / texelsPerBlock;

    return {
      width: header.width,
      height: header.height,
      depth: header.depth,
      blockSize: `${header.blockX}x${header.blockY}x${header.blockZ}`,
      quality: formatInfo.quality,
      compressedSize: compressedData.length,
      bitsPerPixel,
    };
  }
}
