/**
 * ASTC Encoder Implementation
 * Encodes RGBA images to ASTC compressed format
 */

import { BaseEncoder } from '../../core/index';
import type { EncodeResult, EncodeOptions } from '../../core/index';
import { ASTCProtocol } from '../../core/index';
import { compressByFormat } from '../codecs/codec-service';

// Define ImageData type locally if not exported from texture
interface ImageData {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ASTCEncodeOptions extends Omit<EncodeOptions, 'quality'> {
  blockX?: number; // Block width (default: 6)
  blockY?: number; // Block height (default: 6)
  blockZ?: number; // Block depth (default: 1)
  depth?: number; // Texture depth (default: 1)
  quality?: 'fastest' | 'fast' | 'medium' | 'thorough' | 'verythorough' | 'exhaustive'; // ASTC-specific quality levels
}

export class ASTCEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'ASTC';
  }

  getExtension(): string {
    return '.astc';
  }

  async encode(imageData: ImageData, options?: EncodeOptions | ASTCEncodeOptions): Promise<EncodeResult> {
    if (!imageData || !imageData.data) {
      throw new Error('Invalid image data');
    }
    if (imageData.width <= 0 || imageData.height <= 0) {
      throw new Error('Invalid image dimensions');
    }

    const { width, height } = imageData;

    // Access ASTC-specific properties
    const astcOptions = options as ASTCEncodeOptions | undefined;

    // Default to 6x6 blocks (good balance between quality and size)
    const blockX = astcOptions?.blockX || 6;
    const blockY = astcOptions?.blockY || 6;
    const blockZ = astcOptions?.blockZ || 1;
    const depth = astcOptions?.depth || 1;

    // Validate block size
    if (!ASTCProtocol.isValidBlockSize(blockX, blockY, blockZ)) {
      throw new Error(`Invalid ASTC block size: ${blockX}x${blockY}x${blockZ}`);
    }
    if (depth <= 0 || !Number.isInteger(depth)) {
      throw new Error(`Invalid ASTC depth: ${depth}`);
    }

    // 3D workflow uses a 2D atlas stacked by depth along Y axis.
    // Example: width=64, height=256, depth=4 => logical texture size 64x64x4.
    let logicalHeight = height;
    if (depth > 1) {
      if (height % depth !== 0) {
        throw new Error(
          `Invalid ASTC 3D source image. Height (${height}) must be divisible by depth (${depth}).`
        );
      }
      logicalHeight = height / depth;
      if (logicalHeight <= 0) {
        throw new Error(`Invalid ASTC 3D logical height: ${logicalHeight}`);
      }
    }

    if (imageData.data.length !== width * height * 4) {
      throw new Error(
        `Image data size mismatch for atlas ${width}x${height}. Expected ${width * height * 4}, got ${imageData.data.length}`
      );
    }

    // Create block size string
    const blockSize = blockZ > 1 ? `${blockX}x${blockY}x${blockZ}` : `${blockX}x${blockY}`;

    const compressionResult = await compressByFormat(
      {
        width,
        height: logicalHeight,
        data: imageData.data,
      },
      {
      format: blockSize,
      quality: astcOptions?.quality || 'medium',
      depth,
      }
    );

    // Validate compressed data size
    const expectedSize = ASTCProtocol.calculateCompressedSize(width, logicalHeight, blockX, blockY, depth, blockZ);
    if (compressionResult.data.length !== expectedSize) {
      throw new Error(
        `Unexpected compressed data size. Expected ${expectedSize} bytes, got ${compressionResult.data.length} bytes`
      );
    }

    // Build ASTC file using protocol layer
    const astcFile = ASTCProtocol.buildFile(
      width,
      logicalHeight,
      blockX,
      blockY,
      compressionResult.data,
      depth,
      blockZ
    );

    const formatInfo = ASTCProtocol.getBlockSizeInfo(blockX, blockY, blockZ);

    return {
      data: astcFile,
      width,
      height: logicalHeight,
      format: `ASTC ${blockSize}${depth > 1 ? ` x depth=${depth}` : ''} (${formatInfo.quality})`,
    };
  }

  /**
   * Get all supported block sizes with quality info
   */
  getSupportedBlockSizes(): Array<{
    blockX: number;
    blockY: number;
    quality: string;
    description: string;
  }> {
    return ASTCProtocol.getSupportedBlockSizes().map(({ x, y }) => {
      const info = ASTCProtocol.getBlockSizeInfo(x, y);
      return {
        blockX: x,
        blockY: y,
        quality: info.quality,
        description: info.description,
      };
    });
  }

  /**
   * Estimate compressed file size for given dimensions and block size
   */
  estimateFileSize(width: number, height: number, blockX: number, blockY: number): number {
    const compressedSize = ASTCProtocol.calculateCompressedSize(width, height, blockX, blockY);
    return compressedSize + 16; // 16-byte header + compressed data
  }
}

