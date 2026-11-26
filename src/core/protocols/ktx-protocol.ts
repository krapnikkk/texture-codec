/**
 * KTX 1.0 Protocol Implementation
 *
 * KTX (Khronos Texture) is a container format for OpenGL/OpenGL ES texture data.
 * Specification: https://registry.khronos.org/KTX/specs/1.0/ktxspec_v1.html
 *
 * File structure:
 * - Header (64 bytes): Magic number, endianness, format info, dimensions
 * - Key/Value pairs: Optional metadata
 * - Mipmap levels: Texture data
 */

import { BinaryReader } from '../utils/binary-reader';
import { BinaryWriter } from '../utils/binary-writer';
import {
  GL_FORMAT,
  findTextureFormatDescriptorByGLInternalFormat,
  getTextureFormatDescriptorsForContainer,
} from '../codecs/texture-format-descriptors';
import {
  assertMetadataByteLength,
  assertTextureDimensions,
  assertTextureFileSize,
  checkedAdd,
  checkedCeilDiv,
  checkedMultiply,
} from '../utils/texture-limits';

/**
 * KTX file header (64 bytes)
 */
export interface KTXHeader {
  // Byte 0-11: Identifier
  identifier: Uint8Array; // 12 bytes: [0xAB, 0x4B, 0x54, 0x58, 0x20, 0x31, 0x31, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A]

  // Byte 12-15: Endianness
  endianness: number; // 0x04030201 (little endian) or 0x01020304 (big endian)

  // Byte 16-19: GL type
  glType: number; // 0 for compressed textures

  // Byte 20-23: GL type size
  glTypeSize: number; // 1 for compressed textures

  // Byte 24-27: GL format
  glFormat: number; // 0 for compressed textures

  // Byte 28-31: GL internal format
  glInternalFormat: number; // Compressed format enum (e.g., GL_COMPRESSED_RGB_S3TC_DXT1_EXT)

  // Byte 32-35: GL base internal format
  glBaseInternalFormat: number; // GL_RGB, GL_RGBA, etc.

  // Byte 36-39: Pixel width
  pixelWidth: number;

  // Byte 40-43: Pixel height
  pixelHeight: number;

  // Byte 44-47: Pixel depth (0 for 2D textures)
  pixelDepth: number;

  // Byte 48-51: Number of array elements (0 for non-arrays)
  numberOfArrayElements: number;

  // Byte 52-55: Number of faces (1 for 2D, 6 for cubemaps)
  numberOfFaces: number;

  // Byte 56-59: Number of mipmap levels (0 or 1 for no mipmaps)
  numberOfMipmapLevels: number;

  // Byte 60-63: Bytes of key/value data
  bytesOfKeyValueData: number;
}

/**
 * OpenGL internal format constants (compressed formats)
 */
export const GLInternalFormat = Object.freeze({
  GL_ETC1_RGB8_OES: GL_FORMAT.ETC1_RGB8_OES,
  GL_COMPRESSED_RGB8_ETC2: GL_FORMAT.ETC2_RGB8,
  GL_COMPRESSED_SRGB8_ETC2: GL_FORMAT.ETC2_SRGB8,
  GL_COMPRESSED_RGB8_PUNCHTHROUGH_ALPHA1_ETC2: GL_FORMAT.ETC2_RGB8_A1,
  GL_COMPRESSED_SRGB8_PUNCHTHROUGH_ALPHA1_ETC2: GL_FORMAT.ETC2_SRGB8_A1,
  GL_COMPRESSED_RGBA8_ETC2_EAC: GL_FORMAT.ETC2_RGBA8,
  GL_COMPRESSED_SRGB8_ALPHA8_ETC2_EAC: GL_FORMAT.ETC2_SRGBA8,
  GL_COMPRESSED_R11_EAC: GL_FORMAT.EAC_R11,
  GL_COMPRESSED_SIGNED_R11_EAC: GL_FORMAT.EAC_R11_SIGNED,
  GL_COMPRESSED_RG11_EAC: GL_FORMAT.EAC_RG11,
  GL_COMPRESSED_SIGNED_RG11_EAC: GL_FORMAT.EAC_RG11_SIGNED,
  GL_COMPRESSED_RGB_S3TC_DXT1_EXT: GL_FORMAT.BC1_RGB,
  GL_COMPRESSED_RGBA_S3TC_DXT1_EXT: GL_FORMAT.BC1_RGBA,
  GL_COMPRESSED_RGBA_S3TC_DXT3_EXT: GL_FORMAT.BC2_RGBA,
  GL_COMPRESSED_RGBA_S3TC_DXT5_EXT: GL_FORMAT.BC3_RGBA,
  GL_COMPRESSED_RGB_PVRTC_4BPPV1_IMG: GL_FORMAT.PVRTC_4BPP_RGB,
  GL_COMPRESSED_RGB_PVRTC_2BPPV1_IMG: GL_FORMAT.PVRTC_2BPP_RGB,
  GL_COMPRESSED_RGBA_PVRTC_4BPPV1_IMG: GL_FORMAT.PVRTC_4BPP_RGBA,
  GL_COMPRESSED_RGBA_PVRTC_2BPPV1_IMG: GL_FORMAT.PVRTC_2BPP_RGBA,
  GL_COMPRESSED_RGBA_ASTC_4x4_KHR: GL_FORMAT.ASTC_4x4,
  GL_COMPRESSED_RGBA_ASTC_5x4_KHR: GL_FORMAT.ASTC_5x4,
  GL_COMPRESSED_RGBA_ASTC_5x5_KHR: GL_FORMAT.ASTC_5x5,
  GL_COMPRESSED_RGBA_ASTC_6x5_KHR: GL_FORMAT.ASTC_6x5,
  GL_COMPRESSED_RGBA_ASTC_6x6_KHR: GL_FORMAT.ASTC_6x6,
  GL_COMPRESSED_RGBA_ASTC_8x5_KHR: GL_FORMAT.ASTC_8x5,
  GL_COMPRESSED_RGBA_ASTC_8x6_KHR: GL_FORMAT.ASTC_8x6,
  GL_COMPRESSED_RGBA_ASTC_8x8_KHR: GL_FORMAT.ASTC_8x8,
  GL_COMPRESSED_RGBA_ASTC_10x5_KHR: GL_FORMAT.ASTC_10x5,
  GL_COMPRESSED_RGBA_ASTC_10x6_KHR: GL_FORMAT.ASTC_10x6,
  GL_COMPRESSED_RGBA_ASTC_10x8_KHR: GL_FORMAT.ASTC_10x8,
  GL_COMPRESSED_RGBA_ASTC_10x10_KHR: GL_FORMAT.ASTC_10x10,
  GL_COMPRESSED_RGBA_ASTC_12x10_KHR: GL_FORMAT.ASTC_12x10,
  GL_COMPRESSED_RGBA_ASTC_12x12_KHR: GL_FORMAT.ASTC_12x12,
});

/**
 * OpenGL base internal format constants
 */
export const GLBaseInternalFormat = Object.freeze({
  GL_RED: GL_FORMAT.RED,
  GL_RG: GL_FORMAT.RG,
  GL_RGB: GL_FORMAT.RGB,
  GL_RGBA: GL_FORMAT.RGBA,
});

/**
 * KTX Protocol class
 */
export class KTXProtocol {
  private static readonly IDENTIFIER = new Uint8Array([
    0xAB, 0x4B, 0x54, 0x58, 0x20, 0x31, 0x31, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A
  ]);

  private static readonly ENDIAN_TEST = 0x04030201;
  private static readonly HEADER_SIZE = 64;

  /**
   * Validate KTX file format
   */
  static validate(data: Uint8Array): boolean {
    if (data.length < this.HEADER_SIZE) {
      return false;
    }

    // Check magic number
    for (let i = 0; i < this.IDENTIFIER.length; i++) {
      if (data[i] !== this.IDENTIFIER[i]) {
        return false;
      }
    }

    return true;
  }

  /**
   * Parse KTX header
   */
  static parseHeader(data: Uint8Array): KTXHeader {
    assertTextureFileSize(data, 'KTX file');
    if (!this.validate(data)) {
      throw new Error('Invalid KTX file format');
    }

    let reader = new BinaryReader(data, true); // Start with little endian

    // Read identifier
    const identifier = reader.readBytes(12);

    // Read endianness
    const endianness = reader.readUint32();

    // Determine byte order and recreate reader if needed
    const isLittleEndian = endianness === this.ENDIAN_TEST;
    if (!isLittleEndian && endianness !== 0x01020304) {
      throw new Error(`Invalid KTX endianness marker: 0x${endianness.toString(16)}`);
    }
    if (!isLittleEndian) {
      reader = new BinaryReader(data, false);
      reader.skip(16, 'KTX identifier and endianness');
    }

    // Read format info
    const glType = reader.readUint32();
    const glTypeSize = reader.readUint32();
    const glFormat = reader.readUint32();
    const glInternalFormat = reader.readUint32();
    const glBaseInternalFormat = reader.readUint32();

    // Read dimensions
    const pixelWidth = reader.readUint32();
    const pixelHeight = reader.readUint32();
    const pixelDepth = reader.readUint32();

    // Read texture info
    const numberOfArrayElements = reader.readUint32();
    const numberOfFaces = reader.readUint32();
    const numberOfMipmapLevels = reader.readUint32();
    const bytesOfKeyValueData = reader.readUint32();

    assertTextureDimensions(pixelWidth, pixelHeight, 1, 4, 'KTX texture');
    assertMetadataByteLength(bytesOfKeyValueData, 'KTX key/value data');
    if (pixelDepth !== 0) {
      throw new Error('Unsupported KTX topology: 3D textures require a volume decode API');
    }
    if (numberOfFaces !== 1 && numberOfFaces !== 6) {
      throw new Error(`Invalid KTX face count: ${numberOfFaces} (expected 1 or 6)`);
    }
    if (glType !== 0 || glFormat !== 0) {
      throw new Error('Unsupported KTX payload: only compressed texture data is supported');
    }
    const maxMipLevels = Math.floor(Math.log2(Math.max(pixelWidth, pixelHeight))) + 1;
    if (numberOfMipmapLevels > maxMipLevels) {
      throw new Error(
        `Invalid KTX mip level count: ${numberOfMipmapLevels} exceeds ${maxMipLevels}`
      );
    }
    const normalizedMipCount = Math.max(1, numberOfMipmapLevels);
    const normalizedLayerCount = Math.max(1, numberOfArrayElements);
    const subresourceCount = checkedMultiply(
      checkedMultiply(normalizedMipCount, normalizedLayerCount, 'KTX subresource count'),
      numberOfFaces,
      'KTX subresource count'
    );
    if (subresourceCount > 1_000_000) {
      throw new Error(`KTX subresource count exceeds 1000000: ${subresourceCount}`);
    }

    return {
      identifier,
      endianness,
      glType,
      glTypeSize,
      glFormat,
      glInternalFormat,
      glBaseInternalFormat,
      pixelWidth,
      pixelHeight,
      pixelDepth,
      numberOfArrayElements,
      numberOfFaces,
      numberOfMipmapLevels,
      bytesOfKeyValueData,
    };
  }

  /**
   * Build KTX file
   */
  static buildFile(
    width: number,
    height: number,
    glInternalFormat: number,
    textureData: Uint8Array,
    options: {
      glBaseInternalFormat?: number;
      numberOfMipmapLevels?: number;
      keyValueData?: Uint8Array;
    } = {}
  ): Uint8Array {
    const keyValueData = options.keyValueData || new Uint8Array(0);
    const dataSectionByteLength = checkedAdd(
      4,
      textureData.byteLength,
      'KTX data section byte length'
    );
    const fileByteLength = checkedAdd(
      checkedAdd(this.HEADER_SIZE, keyValueData.byteLength, 'KTX header byte length'),
      dataSectionByteLength,
      'KTX file byte length'
    );
    const writer = new BinaryWriter(fileByteLength, true); // Little endian

    // Write identifier
    writer.writeBytes(this.IDENTIFIER);

    // Write endianness
    writer.writeUint32(this.ENDIAN_TEST);

    // Write format info (compressed texture defaults)
    writer.writeUint32(0); // glType (0 for compressed)
    writer.writeUint32(1); // glTypeSize (1 for compressed)
    writer.writeUint32(0); // glFormat (0 for compressed)
    writer.writeUint32(glInternalFormat); // glInternalFormat
    writer.writeUint32(options.glBaseInternalFormat || GLBaseInternalFormat.GL_RGB); // glBaseInternalFormat

    // Write dimensions
    writer.writeUint32(width);
    writer.writeUint32(height);
    writer.writeUint32(0); // pixelDepth (0 for 2D)

    // Write texture info
    writer.writeUint32(0); // numberOfArrayElements (0 for non-array)
    writer.writeUint32(1); // numberOfFaces (1 for 2D texture)
    writer.writeUint32(options.numberOfMipmapLevels || 1); // numberOfMipmapLevels

    // Write key/value data size
    writer.writeUint32(keyValueData.length);

    // Write key/value data (if any)
    if (keyValueData.length > 0) {
      writer.writeBytes(keyValueData);
    }

    // Write mipmap data
    // For single mipmap level, write imageSize + data
    writer.writeUint32(textureData.length); // imageSize
    writer.writeBytes(textureData);

    return writer.toUint8Array();
  }

  /**
   * Extract texture data from KTX file
   */
  static extractTextureData(data: Uint8Array, mipmapLevel: number = 0): Uint8Array {
    const header = this.parseHeader(data);
    const levelCount = header.numberOfMipmapLevels === 0 ? 1 : header.numberOfMipmapLevels;
    if (!Number.isSafeInteger(mipmapLevel) || mipmapLevel < 0 || mipmapLevel >= levelCount) {
      throw new Error(`Invalid KTX mip level: ${mipmapLevel}`);
    }
    const reader = new BinaryReader(data, header.endianness === this.ENDIAN_TEST);

    // Skip header
    reader.setOffset(this.HEADER_SIZE);

    // Skip key/value data
    reader.skip(header.bytesOfKeyValueData, 'KTX key/value data');

    // Navigate to requested mipmap level
    for (let i = 0; i < mipmapLevel; i++) {
      const imageSize = reader.readUint32();
      reader.skip(imageSize, `KTX mip level ${i}`);
      // Skip mipPadding (align to 4 bytes)
      const padding = (4 - (imageSize % 4)) % 4;
      reader.skip(padding, `KTX mip level ${i} padding`);
    }

    // Read the target mipmap level data
    const imageSize = reader.readUint32();
    const mipWidth = Math.max(1, header.pixelWidth >> mipmapLevel);
    const mipHeight = Math.max(1, header.pixelHeight >> mipmapLevel);
    const expectedSize = this.calculateCompressedSize(
      mipWidth,
      mipHeight,
      header.glInternalFormat
    );
    if (imageSize !== expectedSize) {
      throw new Error(
        `KTX mip level ${mipmapLevel} size mismatch: expected ${expectedSize}, got ${imageSize}`
      );
    }
    return reader.readBytes(imageSize, `KTX mip level ${mipmapLevel}`);
  }

  static calculateCompressedSize(width: number, height: number, glInternalFormat: number): number {
    assertTextureDimensions(width, height, 1, 4, 'KTX texture');
    const descriptor = findTextureFormatDescriptorByGLInternalFormat(glInternalFormat);
    const block = descriptor?.block;
    if (!descriptor || !block) {
      throw new Error(`Unsupported KTX internal format: 0x${glInternalFormat.toString(16)}`);
    }
    const storageWidth = Math.max(width, block.minimumWidth ?? 1);
    const storageHeight = Math.max(height, block.minimumHeight ?? 1);
    const blocksX = checkedCeilDiv(storageWidth, block.width, 'KTX block count X');
    const blocksY = checkedCeilDiv(storageHeight, block.height, 'KTX block count Y');
    return checkedMultiply(
      checkedMultiply(blocksX, blocksY, 'KTX block count'),
      block.bytes,
      'KTX compressed byte length'
    );
  }

  /**
   * Get format information
   */
  static getFormatInfo(glInternalFormat: number): {
    name: string;
    algorithm: string;
    hasAlpha: boolean;
    blockSize?: { width: number; height: number };
    bytesPerBlock?: number;
    colorSpace?: 'linear' | 'srgb';
    channelType?: 'unorm' | 'snorm';
    alphaMode?: 'opaque' | 'punchthrough' | 'full';
  } {
    const descriptor = findTextureFormatDescriptorByGLInternalFormat(glInternalFormat);
    if (!descriptor) {
      return { name: 'Unknown', algorithm: 'Unknown', hasAlpha: false };
    }
    return {
      name: descriptor.id,
      algorithm: descriptor.family.toUpperCase(),
      hasAlpha: descriptor.glBaseInternalFormat === GL_FORMAT.RGBA,
      blockSize: descriptor.block
        ? { width: descriptor.block.width, height: descriptor.block.height }
        : undefined,
      bytesPerBlock: descriptor.block?.bytes,
      colorSpace: descriptor.colorSpace === 'selectable' ? undefined : descriptor.colorSpace,
      channelType:
        descriptor.channelType === 'unorm' || descriptor.channelType === 'snorm'
          ? descriptor.channelType
          : undefined,
      alphaMode:
        descriptor.alpha === 'none'
          ? 'opaque'
          : descriptor.alpha === 'binary'
            ? 'punchthrough'
            : 'full',
    };
  }

  /**
   * Get supported formats
   */
  static getSupportedFormats(): Array<{ format: string; glInternalFormat: number; description: string }> {
    const formats = new Map<string, ReturnType<typeof getTextureFormatDescriptorsForContainer>[number]>();
    for (const operation of ['encode', 'previewDecode', 'assetDecode'] as const) {
      for (const descriptor of getTextureFormatDescriptorsForContainer('ktx', operation)) {
        formats.set(descriptor.id, descriptor);
      }
    }
    return [...formats.values()].map((descriptor) => ({
      format: descriptor.id,
      glInternalFormat: descriptor.glInternalFormat!,
      description: descriptor.description,
    }));
  }
}
