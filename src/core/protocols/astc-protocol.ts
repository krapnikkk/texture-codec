/**
 * ASTC File Format Protocol Implementation
 *
 * ASTC (Adaptive Scalable Texture Compression) is a lossy block-based texture compression format
 * developed by ARM. The file format is very simple - a 16-byte header followed by compressed data.
 *
 * File Structure:
 * - Magic Number: 0x5CA1AB13 (4 bytes, little-endian)
 * - Block X: block width dimension (1 byte)
 * - Block Y: block height dimension (1 byte)
 * - Block Z: block depth dimension (1 byte, typically 1 for 2D textures)
 * - Width: texture width in pixels (3 bytes, little-endian, 24-bit)
 * - Height: texture height in pixels (3 bytes, little-endian, 24-bit)
 * - Depth: texture depth in pixels (3 bytes, little-endian, 24-bit, typically 1)
 * - Compressed Data: the actual compressed texture blocks
 *
 * Supported Block Sizes:
 * - 2D: 4x4, 5x4, 5x5, 6x5, 6x6, 8x5, 8x6, 8x8, 10x5, 10x6, 10x8, 10x10, 12x10, 12x12
 * - 3D: various combinations (less common)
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

export interface ASTCHeader {
  magic: number;
  blockX: number;
  blockY: number;
  blockZ: number;
  width: number;
  height: number;
  depth: number;
}

export interface ASTCBlockSize {
  x: number;
  y: number;
  z: number;
}

export class ASTCProtocol {
  private static readonly MAGIC = 0x5CA1AB13;
  private static readonly HEADER_SIZE = 16;

  /**
   * Validate if the data is a valid ASTC file
   */
  static validate(data: Uint8Array): boolean {
    if (!data || data.length < this.HEADER_SIZE) {
      return false;
    }

    const reader = new BinaryReader(data, true); // ASTC uses little-endian
    const magic = reader.readUint32();

    return magic === this.MAGIC;
  }

  /**
   * Parse ASTC file header
   */
  static parseHeader(data: Uint8Array): ASTCHeader {
    assertTextureFileSize(data, 'ASTC file');
    if (!this.validate(data)) {
      throw new Error('Invalid ASTC file: magic number mismatch');
    }

    const reader = new BinaryReader(data, true); // ASTC uses little-endian

    const magic = reader.readUint32();
    const blockX = reader.readUint8();
    const blockY = reader.readUint8();
    const blockZ = reader.readUint8();

    // Read 24-bit (3-byte) values for dimensions
    const widthBytes = reader.readBytes(3);
    const heightBytes = reader.readBytes(3);
    const depthBytes = reader.readBytes(3);

    const width = widthBytes[0] | (widthBytes[1] << 8) | (widthBytes[2] << 16);
    const height = heightBytes[0] | (heightBytes[1] << 8) | (heightBytes[2] << 16);
    const depth = depthBytes[0] | (depthBytes[1] << 8) | (depthBytes[2] << 16);

    // Validate block dimensions
    if (!this.isValidBlockSize(blockX, blockY, blockZ)) {
      throw new Error(`Invalid ASTC block size: ${blockX}x${blockY}x${blockZ}`);
    }

    assertTextureDimensions(width, height, depth, 4, 'ASTC texture');

    return {
      magic,
      blockX,
      blockY,
      blockZ,
      width,
      height,
      depth,
    };
  }

  /**
   * Build ASTC file from header and compressed data
   */
  static buildFile(
    width: number,
    height: number,
    blockX: number,
    blockY: number,
    compressedData: Uint8Array,
    depth: number = 1,
    blockZ: number = 1
  ): Uint8Array {
    if (!this.isValidBlockSize(blockX, blockY, blockZ)) {
      throw new Error(`Invalid ASTC block size: ${blockX}x${blockY}x${blockZ}`);
    }

    const fileByteLength = checkedAdd(
      this.HEADER_SIZE,
      compressedData.byteLength,
      'ASTC file byte length'
    );
    const writer = new BinaryWriter(fileByteLength, true); // ASTC uses little-endian

    // Write magic number
    writer.writeUint32(this.MAGIC);

    // Write block dimensions
    writer.writeUint8(blockX);
    writer.writeUint8(blockY);
    writer.writeUint8(blockZ);

    // Write 24-bit texture dimensions
    writer.writeUint8(width & 0xFF);
    writer.writeUint8((width >> 8) & 0xFF);
    writer.writeUint8((width >> 16) & 0xFF);

    writer.writeUint8(height & 0xFF);
    writer.writeUint8((height >> 8) & 0xFF);
    writer.writeUint8((height >> 16) & 0xFF);

    writer.writeUint8(depth & 0xFF);
    writer.writeUint8((depth >> 8) & 0xFF);
    writer.writeUint8((depth >> 16) & 0xFF);

    // Write compressed data
    writer.writeBytes(compressedData);

    return writer.toUint8Array();
  }

  /**
   * Extract compressed data from ASTC file
   */
  static extractCompressedData(data: Uint8Array): Uint8Array {
    if (!this.validate(data)) {
      throw new Error('Invalid ASTC file');
    }

    return data.slice(this.HEADER_SIZE);
  }

  /**
   * Calculate the expected size of compressed data
   */
  static calculateCompressedSize(
    width: number,
    height: number,
    blockX: number,
    blockY: number,
    depth: number = 1,
    blockZ: number = 1
  ): number {
    const blocksX = checkedCeilDiv(width, blockX, 'ASTC block count X');
    const blocksY = checkedCeilDiv(height, blockY, 'ASTC block count Y');
    const blocksZ = checkedCeilDiv(depth, blockZ, 'ASTC block count Z');

    // Each ASTC block is always 16 bytes (128 bits)
    const planeBlocks = checkedMultiply(blocksX, blocksY, 'ASTC block count');
    const blockCount = checkedMultiply(planeBlocks, blocksZ, 'ASTC block count');
    return checkedMultiply(blockCount, 16, 'ASTC compressed byte length');
  }

  /**
   * Check if the block size is valid for ASTC
   */
  static isValidBlockSize(blockX: number, blockY: number, blockZ: number): boolean {
    // For 2D textures (blockZ === 1)
    if (blockZ === 1) {
      const valid2DSizes = [
        [4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5],
        [8, 6], [8, 8], [10, 5], [10, 6], [10, 8], [10, 10],
        [12, 10], [12, 12]
      ];

      return valid2DSizes.some(([x, y]) => x === blockX && y === blockY);
    }

    // For 3D textures (less common, not all combinations valid)
    const valid3DSizes = [
      [3, 3, 3], [4, 3, 3], [4, 4, 3], [4, 4, 4], [5, 4, 4],
      [5, 5, 4], [5, 5, 5], [6, 5, 5], [6, 6, 5], [6, 6, 6]
    ];

    return valid3DSizes.some(([x, y, z]) => x === blockX && y === blockY && z === blockZ);
  }

  /**
   * Get all supported 2D block sizes
   */
  static getSupportedBlockSizes(): ASTCBlockSize[] {
    return [
      { x: 4, y: 4, z: 1 },
      { x: 5, y: 4, z: 1 },
      { x: 5, y: 5, z: 1 },
      { x: 6, y: 5, z: 1 },
      { x: 6, y: 6, z: 1 },
      { x: 8, y: 5, z: 1 },
      { x: 8, y: 6, z: 1 },
      { x: 8, y: 8, z: 1 },
      { x: 10, y: 5, z: 1 },
      { x: 10, y: 6, z: 1 },
      { x: 10, y: 8, z: 1 },
      { x: 10, y: 10, z: 1 },
      { x: 12, y: 10, z: 1 },
      { x: 12, y: 12, z: 1 },
    ];
  }

  /**
   * Get compression ratio description for a block size
   * Smaller blocks = higher quality but larger file size
   * Larger blocks = lower quality but smaller file size
   */
  static getBlockSizeInfo(blockX: number, blockY: number, blockZ: number = 1): {
    ratio: number;
    quality: string;
    description: string;
  } {
    const pixelsPerBlock = blockX * blockY * blockZ;
    const bytesPerBlock = 16; // ASTC always uses 16 bytes per block
    const bitsPerPixel = (bytesPerBlock * 8) / pixelsPerBlock;

    let quality: string;
    if (bitsPerPixel >= 6) {
      quality = 'High';
    } else if (bitsPerPixel >= 3) {
      quality = 'Medium';
    } else {
      quality = 'Low';
    }

    return {
      ratio: pixelsPerBlock,
      quality,
      description: `${blockX}x${blockY}${blockZ > 1 ? `x${blockZ}` : ''} - ${bitsPerPixel.toFixed(2)} bpp (${quality} Quality)`,
    };
  }

  static getSupported3DBlockSizes(): ASTCBlockSize[] {
    return [
      { x: 3, y: 3, z: 3 },
      { x: 4, y: 3, z: 3 },
      { x: 4, y: 4, z: 3 },
      { x: 4, y: 4, z: 4 },
      { x: 5, y: 4, z: 4 },
      { x: 5, y: 5, z: 4 },
      { x: 5, y: 5, z: 5 },
      { x: 6, y: 5, z: 5 },
      { x: 6, y: 6, z: 5 },
      { x: 6, y: 6, z: 6 },
    ];
  }
}
