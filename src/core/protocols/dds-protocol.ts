/**
 * DDS (DirectDraw Surface) File Format Protocol Implementation
 *
 * DDS is a Microsoft container format for storing compressed and uncompressed
 * textures. It's the standard format for DirectX and widely used in PC gaming.
 *
 * File Structure:
 * - Magic Number: "DDS " (0x20534444, 4 bytes)
 * - Header: DDS_HEADER (124 bytes)
 * - Optional DX10 Header: DDS_HEADER_DXT10 (20 bytes) for extended formats
 * - Data: Texture data (compressed or uncompressed)
 *
 * Supported BCN Formats (via bcn-encdec-wasm):
 * - BC1 (DXT1): RGB or RGBA with 1-bit alpha, 8 bytes per 4x4 block
 * - BC2 (DXT3): RGBA with explicit alpha, 16 bytes per 4x4 block
 * - BC3 (DXT5): RGBA with interpolated alpha, 16 bytes per 4x4 block
 * - BC4: Single channel (R), 8 bytes per 4x4 block
 * - BC5: Dual channel (RG), 16 bytes per 4x4 block
 * - BC6H: HDR RGB, 16 bytes per 4x4 block
 * - BC7: High quality RGBA, 16 bytes per 4x4 block
 *
 * Note: DDS uses little-endian byte order
 * Note: This protocol layer handles file validation and header parsing.
 *       Actual BCN compression/decompression is done via bcn-encdec-wasm module.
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

/**
 * DDS pixel format flags
 */
export enum DDSPixelFormatFlags {
  ALPHAPIXELS = 0x1, // Texture contains alpha data
  ALPHA = 0x2, // Used in some older DDS files for alpha channel only
  FOURCC = 0x4, // Texture contains compressed RGB data (FourCC)
  RGB = 0x40, // Texture contains uncompressed RGB data
  RGBA = 0x41, // ALPHAPIXELS | RGB
  LUMINANCE = 0x20000, // Single channel color data (R)
  LUMINANCEA = 0x20001, // LUMINANCE | ALPHAPIXELS
}

/**
 * DDS header flags
 */
export enum DDSFlags {
  CAPS = 0x1, // Required
  HEIGHT = 0x2, // Required
  WIDTH = 0x4, // Required
  PITCH = 0x8, // Required when pitch is provided
  PIXELFORMAT = 0x1000, // Required
  MIPMAPCOUNT = 0x20000, // Required when mipmap count is provided
  LINEARSIZE = 0x80000, // Required when pitch is provided for compressed texture
  DEPTH = 0x800000, // Required for volume textures
}

/**
 * DDS surface flags
 */
export enum DDSCaps {
  COMPLEX = 0x8, // Must be used on any file with more than one surface (mipmap, cubemap, volume)
  MIPMAP = 0x400000, // Should be used for a mipmap
  TEXTURE = 0x1000, // Required
}

/**
 * DDS cubemap faces
 */
export enum DDSCaps2 {
  CUBEMAP = 0x200, // Cubemap
  CUBEMAP_POSITIVEX = 0x400,
  CUBEMAP_NEGATIVEX = 0x800,
  CUBEMAP_POSITIVEY = 0x1000,
  CUBEMAP_NEGATIVEY = 0x2000,
  CUBEMAP_POSITIVEZ = 0x4000,
  CUBEMAP_NEGATIVEZ = 0x8000,
  CUBEMAP_ALLFACES = 0xfc00,
  VOLUME = 0x200000, // Volume texture
}

/**
 * BCN/DXT FourCC codes
 */
export enum DDSFourCC {
  DXT1 = 0x31545844, // "DXT1"
  DXT2 = 0x32545844, // "DXT2" (premultiplied alpha)
  DXT3 = 0x33545844, // "DXT3"
  DXT4 = 0x34545844, // "DXT4" (premultiplied alpha)
  DXT5 = 0x35545844, // "DXT5"
  ATC = 0x20435441, // "ATC "
  ATCA = 0x41435441, // "ATCA"
  ATCI = 0x49435441, // "ATCI"
  BC4U = 0x55344342, // "BC4U"
  BC4S = 0x53344342, // "BC4S"
  BC5U = 0x55354342, // "BC5U"
  BC5S = 0x53354342, // "BC5S"
  ATI1 = 0x31495441, // "ATI1" (same as BC4U)
  ATI2 = 0x32495441, // "ATI2" (same as BC5U)
  DX10 = 0x30315844, // "DX10" - indicates DDS_HEADER_DXT10 extension
}

/**
 * DXGI_FORMAT enumeration for DX10 header
 */
export enum DXGIFormat {
  UNKNOWN = 0,
  BC1_UNORM = 71, // DXT1
  BC1_UNORM_SRGB = 72,
  BC2_UNORM = 74, // DXT3
  BC2_UNORM_SRGB = 75,
  BC3_UNORM = 77, // DXT5
  BC3_UNORM_SRGB = 78,
  BC4_UNORM = 80,
  BC4_SNORM = 81,
  BC5_UNORM = 83,
  BC5_SNORM = 84,
  BC6H_UF16 = 95,
  BC6H_SF16 = 96,
  BC7_UNORM = 98,
  BC7_UNORM_SRGB = 99,
}

/**
 * DDS pixel format structure (32 bytes)
 */
export interface DDSPixelFormat {
  size: number; // Structure size (32)
  flags: number; // Pixel format flags
  fourCC: number; // FourCC code
  rgbBitCount: number; // Bits per pixel
  rBitMask: number; // Red channel bit mask
  gBitMask: number; // Green channel bit mask
  bBitMask: number; // Blue channel bit mask
  aBitMask: number; // Alpha channel bit mask
}

/**
 * DDS main header structure (124 bytes)
 */
export interface DDSHeader {
  magic: number; // "DDS " (0x20534444)
  size: number; // Header size (124)
  flags: number; // DDS flags
  height: number; // Image height
  width: number; // Image width
  pitchOrLinearSize: number; // Pitch (uncompressed) or linear size (compressed)
  depth: number; // Volume texture depth (0 for 2D)
  mipMapCount: number; // Number of mipmap levels (0 = no mipmaps)
  reserved1: Uint32Array; // Reserved (11 DWORDs)
  pixelFormat: DDSPixelFormat; // Pixel format (32 bytes)
  caps: number; // Surface flags
  caps2: number; // Additional surface flags
  caps3: number; // Unused
  caps4: number; // Unused
  reserved2: number; // Reserved
}

/**
 * DDS DX10 extended header (20 bytes)
 */
export interface DDSHeaderDXT10 {
  dxgiFormat: DXGIFormat;
  resourceDimension: number; // D3D10_RESOURCE_DIMENSION
  miscFlag: number;
  arraySize: number;
  miscFlags2: number;
}

/**
 * BCN format information
 */
export interface BCNFormatInfo {
  name: string;
  fourCC: DDSFourCC | null;
  dxgiFormat: DXGIFormat | null;
  blockSize: number; // Bytes per 4x4 block
  channels: string; // RGB, RGBA, R, RG, etc.
  description: string;
  bitsPerPixel: number;
}

export class DDSProtocol {
  // DDS magic number: "DDS " (0x20534444)
  private static readonly MAGIC = 0x20534444;
  private static readonly MAGIC_BYTES = new Uint8Array([0x44, 0x44, 0x53, 0x20]);

  // Header sizes
  private static readonly HEADER_SIZE = 124;
  private static readonly PIXELFORMAT_SIZE = 32;
  private static readonly DX10_HEADER_SIZE = 20;

  /**
   * BCN format configurations
   */
  private static readonly BCN_FORMATS: Map<string, BCNFormatInfo> = new Map([
    [
      'BC1',
      {
        name: 'BC1 (DXT1)',
        fourCC: DDSFourCC.DXT1,
        dxgiFormat: DXGIFormat.BC1_UNORM,
        blockSize: 8,
        channels: 'RGB(A)',
        description: 'RGB or RGBA with 1-bit alpha',
        bitsPerPixel: 4,
      },
    ],
    [
      'BC2',
      {
        name: 'BC2 (DXT3)',
        fourCC: DDSFourCC.DXT3,
        dxgiFormat: DXGIFormat.BC2_UNORM,
        blockSize: 16,
        channels: 'RGBA',
        description: 'RGBA with explicit alpha',
        bitsPerPixel: 8,
      },
    ],
    [
      'BC3',
      {
        name: 'BC3 (DXT5)',
        fourCC: DDSFourCC.DXT5,
        dxgiFormat: DXGIFormat.BC3_UNORM,
        blockSize: 16,
        channels: 'RGBA',
        description: 'RGBA with interpolated alpha',
        bitsPerPixel: 8,
      },
    ],
    [
      'BC4',
      {
        name: 'BC4',
        fourCC: DDSFourCC.BC4U,
        dxgiFormat: DXGIFormat.BC4_UNORM,
        blockSize: 8,
        channels: 'R',
        description: 'Single channel (red)',
        bitsPerPixel: 4,
      },
    ],
    [
      'BC5',
      {
        name: 'BC5',
        fourCC: DDSFourCC.BC5U,
        dxgiFormat: DXGIFormat.BC5_UNORM,
        blockSize: 16,
        channels: 'RG',
        description: 'Dual channel (red-green)',
        bitsPerPixel: 8,
      },
    ],
    [
      'BC6H',
      {
        name: 'BC6H',
        fourCC: null,
        dxgiFormat: DXGIFormat.BC6H_UF16,
        blockSize: 16,
        channels: 'RGB',
        description: 'HDR RGB',
        bitsPerPixel: 8,
      },
    ],
    [
      'BC7',
      {
        name: 'BC7',
        fourCC: null,
        dxgiFormat: DXGIFormat.BC7_UNORM,
        blockSize: 16,
        channels: 'RGBA',
        description: 'High quality RGBA',
        bitsPerPixel: 8,
      },
    ],
  ]);

  /**
   * Validate if the data is a valid DDS file
   */
  static validate(data: Uint8Array): boolean {
    if (!data || data.length < 128) {
      // Magic (4) + Header (124)
      return false;
    }

    // Check magic number
    const magic = data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24);
    if (magic !== this.MAGIC) {
      return false;
    }

    // Check header size
    const size = data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24);
    if (size !== this.HEADER_SIZE) {
      return false;
    }

    return true;
  }

  /**
   * Parse DDS file header
   */
  static parseHeader(data: Uint8Array): DDSHeader {
    assertTextureFileSize(data, 'DDS file');
    if (!this.validate(data)) {
      throw new Error('Invalid DDS file header');
    }
    const reader = new BinaryReader(data, true); // little-endian

    const header: DDSHeader = {
      magic: reader.readUint32(),
      size: reader.readUint32(),
      flags: reader.readUint32(),
      height: reader.readUint32(),
      width: reader.readUint32(),
      pitchOrLinearSize: reader.readUint32(),
      depth: reader.readUint32(),
      mipMapCount: reader.readUint32(),
      reserved1: new Uint32Array(11),
      pixelFormat: {
        size: 0,
        flags: 0,
        fourCC: 0,
        rgbBitCount: 0,
        rBitMask: 0,
        gBitMask: 0,
        bBitMask: 0,
        aBitMask: 0,
      },
      caps: 0,
      caps2: 0,
      caps3: 0,
      caps4: 0,
      reserved2: 0,
    };

    // Read reserved1 (11 DWORDs)
    for (let i = 0; i < 11; i++) {
      header.reserved1[i] = reader.readUint32();
    }

    // Read pixel format (32 bytes)
    header.pixelFormat.size = reader.readUint32();
    header.pixelFormat.flags = reader.readUint32();
    header.pixelFormat.fourCC = reader.readUint32();
    header.pixelFormat.rgbBitCount = reader.readUint32();
    header.pixelFormat.rBitMask = reader.readUint32();
    header.pixelFormat.gBitMask = reader.readUint32();
    header.pixelFormat.bBitMask = reader.readUint32();
    header.pixelFormat.aBitMask = reader.readUint32();

    // Read caps
    header.caps = reader.readUint32();
    header.caps2 = reader.readUint32();
    header.caps3 = reader.readUint32();
    header.caps4 = reader.readUint32();
    header.reserved2 = reader.readUint32();

    if (header.pixelFormat.size !== 32) {
      throw new Error(`Invalid DDS pixel format header size: ${header.pixelFormat.size}`);
    }
    const depth = Math.max(1, header.depth);
    assertTextureDimensions(header.width, header.height, depth, 4, 'DDS texture');
    const maxMipLevels = Math.floor(Math.log2(Math.max(header.width, header.height, depth))) + 1;
    const mipMapCount = Math.max(1, header.mipMapCount);
    if (mipMapCount > maxMipLevels) {
      throw new Error(
        `Invalid DDS mip level count: ${mipMapCount} exceeds ${maxMipLevels} for ` +
          `${header.width}x${header.height}x${depth}`
      );
    }

    return header;
  }

  /**
   * Parse DX10 extended header if present
   */
  static parseDX10Header(data: Uint8Array): DDSHeaderDXT10 | null {
    const header = this.parseHeader(data);

    if (header.pixelFormat.fourCC !== DDSFourCC.DX10) {
      return null;
    }

    const reader = new BinaryReader(data, true);
    reader.skip(128, 'DDS main header');

    return {
      dxgiFormat: reader.readUint32(),
      resourceDimension: reader.readUint32(),
      miscFlag: reader.readUint32(),
      arraySize: reader.readUint32(),
      miscFlags2: reader.readUint32(),
    };
  }

  /**
   * Build a DDS file from header and compressed data
   */
  static buildFile(
    width: number,
    height: number,
    format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7',
    compressedData: Uint8Array,
    mipMapCount: number = 1,
    useDX10Header: boolean = false
  ): Uint8Array {
    const formatInfo = this.BCN_FORMATS.get(format);
    if (!formatInfo) {
      throw new Error(`Unsupported BCN format: ${format}`);
    }

    const hasDX10Header = useDX10Header || format === 'BC6H' || format === 'BC7';
    const headerByteLength = checkedAdd(
      4 + this.HEADER_SIZE,
      hasDX10Header ? this.DX10_HEADER_SIZE : 0,
      'DDS header byte length'
    );
    const fileByteLength = checkedAdd(
      headerByteLength,
      compressedData.byteLength,
      'DDS file byte length'
    );
    const writer = new BinaryWriter(fileByteLength, true); // little-endian

    // Write magic
    writer.writeUint32(this.MAGIC);

    // Write header size
    writer.writeUint32(this.HEADER_SIZE);

    // Calculate flags
    let flags = DDSFlags.CAPS | DDSFlags.HEIGHT | DDSFlags.WIDTH | DDSFlags.PIXELFORMAT;
    flags |= DDSFlags.LINEARSIZE; // For compressed textures
    if (mipMapCount > 1) {
      flags |= DDSFlags.MIPMAPCOUNT;
    }
    writer.writeUint32(flags);

    // Write dimensions
    writer.writeUint32(height);
    writer.writeUint32(width);

    // Calculate linear size (compressed data size for main level)
    const blocksWide = Math.max(1, Math.floor((width + 3) / 4));
    const blocksHigh = Math.max(1, Math.floor((height + 3) / 4));
    const linearSize = blocksWide * blocksHigh * formatInfo.blockSize;
    writer.writeUint32(linearSize);

    // Depth (0 for 2D textures)
    writer.writeUint32(0);

    // Mipmap count
    writer.writeUint32(mipMapCount);

    // Reserved1 (11 DWORDs)
    for (let i = 0; i < 11; i++) {
      writer.writeUint32(0);
    }

    // Pixel format (32 bytes)
    writer.writeUint32(this.PIXELFORMAT_SIZE); // size

    if (hasDX10Header) {
      // Use DX10 header for BC6H and BC7
      writer.writeUint32(DDSPixelFormatFlags.FOURCC); // flags
      writer.writeUint32(DDSFourCC.DX10); // fourCC
      writer.writeUint32(0); // rgbBitCount
      writer.writeUint32(0); // rBitMask
      writer.writeUint32(0); // gBitMask
      writer.writeUint32(0); // bBitMask
      writer.writeUint32(0); // aBitMask
    } else {
      // Use legacy FourCC
      writer.writeUint32(DDSPixelFormatFlags.FOURCC); // flags
      writer.writeUint32(formatInfo.fourCC!); // fourCC
      writer.writeUint32(0); // rgbBitCount
      writer.writeUint32(0); // rBitMask
      writer.writeUint32(0); // gBitMask
      writer.writeUint32(0); // bBitMask
      writer.writeUint32(0); // aBitMask
    }

    // Caps
    let caps = DDSCaps.TEXTURE;
    if (mipMapCount > 1) {
      caps |= DDSCaps.COMPLEX | DDSCaps.MIPMAP;
    }
    writer.writeUint32(caps);

    // Caps2, Caps3, Caps4, Reserved2
    writer.writeUint32(0);
    writer.writeUint32(0);
    writer.writeUint32(0);
    writer.writeUint32(0);

    // Write DX10 header if needed
    if (hasDX10Header) {
      writer.writeUint32(formatInfo.dxgiFormat!); // dxgiFormat
      writer.writeUint32(3); // D3D10_RESOURCE_DIMENSION_TEXTURE2D
      writer.writeUint32(0); // miscFlag
      writer.writeUint32(1); // arraySize
      writer.writeUint32(0); // miscFlags2
    }

    // Write compressed data
    writer.writeBytes(compressedData);

    return writer.toUint8Array();
  }

  /**
   * Extract compressed data from DDS file
   */
  static extractCompressedData(data: Uint8Array): Uint8Array {
    const header = this.parseHeader(data);
    let dataOffset = 128; // Magic (4) + Header (124)

    // Check for DX10 header
    if (header.pixelFormat.fourCC === DDSFourCC.DX10) {
      dataOffset += this.DX10_HEADER_SIZE;
    }

    return data.slice(dataOffset);
  }

  /**
   * Get format information from header
   */
  static getFormatInfo(header: DDSHeader): BCNFormatInfo {
    const fourCC = header.pixelFormat.fourCC;

    // Check DX10 header
    if (fourCC === DDSFourCC.DX10) {
      // Would need to parse DX10 header, for now return unknown
      return {
        name: 'Unknown (DX10)',
        fourCC: DDSFourCC.DX10,
        dxgiFormat: null,
        blockSize: 16,
        channels: 'RGBA',
        description: 'DX10 extended format',
        bitsPerPixel: 8,
      };
    }

    if (fourCC === DDSFourCC.ATC) {
      return {
        name: 'ATC RGB',
        fourCC: DDSFourCC.ATC,
        dxgiFormat: null,
        blockSize: 8,
        channels: 'RGB',
        description: 'Qualcomm ATC RGB',
        bitsPerPixel: 4,
      };
    }

    if (fourCC === DDSFourCC.ATCA) {
      return {
        name: 'ATC RGBA (Explicit Alpha)',
        fourCC: DDSFourCC.ATCA,
        dxgiFormat: null,
        blockSize: 16,
        channels: 'RGBA',
        description: 'Qualcomm ATC RGBA with explicit alpha',
        bitsPerPixel: 8,
      };
    }

    if (fourCC === DDSFourCC.ATCI) {
      return {
        name: 'ATC RGBA (Interpolated Alpha)',
        fourCC: DDSFourCC.ATCI,
        dxgiFormat: null,
        blockSize: 16,
        channels: 'RGBA',
        description: 'Qualcomm ATC RGBA with interpolated alpha',
        bitsPerPixel: 8,
      };
    }

    // Find format by FourCC
    for (const [, info] of this.BCN_FORMATS) {
      if (info.fourCC === fourCC) {
        return info;
      }
    }

    // Unknown format
    return {
      name: 'Unknown',
      fourCC: fourCC,
      dxgiFormat: null,
      blockSize: 16,
      channels: 'Unknown',
      description: `FourCC: 0x${fourCC.toString(16).toUpperCase()}`,
      bitsPerPixel: 0,
    };
  }

  /**
   * Get format name from FourCC
   */
  static getFormatName(fourCC: number): string {
    switch (fourCC) {
      case DDSFourCC.DXT1:
        return 'BC1 (DXT1)';
      case DDSFourCC.DXT3:
        return 'BC2 (DXT3)';
      case DDSFourCC.DXT5:
        return 'BC3 (DXT5)';
      case DDSFourCC.ATC:
        return 'ATC';
      case DDSFourCC.ATCA:
        return 'ATCA';
      case DDSFourCC.ATCI:
        return 'ATCI';
      case DDSFourCC.BC4U:
      case DDSFourCC.ATI1:
        return 'BC4';
      case DDSFourCC.BC5U:
      case DDSFourCC.ATI2:
        return 'BC5';
      case DDSFourCC.DX10:
        return 'DX10 Extended';
      default:
        return `Unknown (0x${fourCC.toString(16).toUpperCase()})`;
    }
  }

  /**
   * Get list of supported formats
   */
  static getSupportedFormats(): BCNFormatInfo[] {
    return Array.from(this.BCN_FORMATS.values());
  }

  /**
   * Calculate compressed size for a given format
   */
  static calculateCompressedSize(
    width: number,
    height: number,
    format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7',
    mipMapCount: number = 1
  ): number {
    const formatInfo = this.BCN_FORMATS.get(format);
    if (!formatInfo) {
      throw new Error(`Unsupported BCN format: ${format}`);
    }

    assertTextureDimensions(width, height, 1, 4, 'DDS texture');
    if (!Number.isSafeInteger(mipMapCount) || mipMapCount <= 0) {
      throw new Error(`Invalid DDS mip level count: ${mipMapCount}`);
    }

    let totalSize = 0;
    let currentWidth = width;
    let currentHeight = height;

    for (let i = 0; i < mipMapCount; i++) {
      const blocksWide = Math.max(1, checkedCeilDiv(currentWidth, 4, 'DDS block count X'));
      const blocksHigh = Math.max(1, checkedCeilDiv(currentHeight, 4, 'DDS block count Y'));
      const blockCount = checkedMultiply(blocksWide, blocksHigh, 'DDS block count');
      const levelSize = checkedMultiply(blockCount, formatInfo.blockSize, 'DDS mip byte length');
      totalSize = checkedAdd(totalSize, levelSize, 'DDS compressed byte length');

      currentWidth = Math.max(1, Math.floor(currentWidth / 2));
      currentHeight = Math.max(1, Math.floor(currentHeight / 2));
    }

    return totalSize;
  }

  /**
   * Validate dimensions for BCN compression
   */
  static validateDimensions(
    width: number,
    height: number
  ): { valid: boolean; message?: string } {
    if (width <= 0 || height <= 0) {
      return {
        valid: false,
        message: 'Width and height must be positive',
      };
    }

    // BCN formats work best with dimensions that are multiples of 4
    // But they can handle any size by padding
    if (width % 4 !== 0 || height % 4 !== 0) {
      return {
        valid: true,
        message: `Image dimensions (${width}x${height}) will be padded to next multiple of 4`,
      };
    }

    return { valid: true };
  }

  /**
   * Estimate file size for given parameters
   */
  static estimateFileSize(
    width: number,
    height: number,
    format: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7',
    mipMapCount: number = 1
  ): number {
    const headerSize = 128; // Magic + DDS_HEADER
    const dx10HeaderSize = format === 'BC6H' || format === 'BC7' ? 20 : 0;
    const dataSize = this.calculateCompressedSize(width, height, format, mipMapCount);

    return headerSize + dx10HeaderSize + dataSize;
  }
}
