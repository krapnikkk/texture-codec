/**
 * Certified PVR v3 and narrow legacy PVR v2 container protocol.
 *
 * This module owns byte-level container semantics only. Compression and
 * decompression remain in the codec service.
 */

import { BinaryReader } from '../utils/binary-reader';
import { BinaryWriter } from '../utils/binary-writer';
import {
  assertMetadataByteLength,
  assertTextureDimensions,
  assertTextureFileSize,
  checkedAdd,
  checkedCeilDiv,
  checkedMultiply,
} from '../utils/texture-limits';

export const PVR_V3_HEADER_SIZE = 52;
export const PVR_V3_FOURCC = 0x03525650;
const PVR_V3_VERSION = PVR_V3_FOURCC;
export const PVR_V2_HEADER_SIZE = 52;
export const PVR_V2_IDENTIFIER = 0x21525650;
const PVR_V1_HEADER_SIZE = 44;
const PVR_V2_GL_RGBA_8888 = 0x12;
const PVR_V2_GL_PVRTC2 = 0x18;
const PVR_V2_GL_PVRTC4 = 0x19;
const PVR_V2_GL_BGRA_8888 = 0x1a;
const PVR_V2_ETC_RGB_4BPP = 0x36;
const PVR_V2_PIXEL_FORMAT_MASK = 0xff;
const PVR_V2_FLAG_MIPMAP = 1 << 8;
const PVR_V2_FLAG_HAS_ALPHA = 1 << 15;
const MAX_PVR_SUBRESOURCES = 1_000_000;

interface PVRLegacyV2DecodeContract {
  label: string;
  pixelFormat: PVRPixelFormat;
  bitsPerPixel: number;
  channelMasks: readonly [number, number, number, number];
  allowedFlags: number;
  requiredFlags: number;
}

export interface PVRHeader {
  version: number;
  flags: number;
  pixelFormat: bigint;
  colorSpace: number;
  channelType: number;
  height: number;
  width: number;
  depth: number;
  numSurfaces: number;
  numFaces: number;
  mipmapCount: number;
  metadataSize: number;
}

export interface PVRMetadataBlock {
  fourCC: number;
  key: number;
  data: Uint8Array;
}

export enum PVRMetadataKey {
  TEXTURE_ORIENTATION = 3,
  PER_CHANNEL_TYPE = 6,
  MAX_RANGE = 8,
}

export interface PVRPerChannelTypes {
  values: readonly [number, number, number, number];
  activeChannelCount: number;
  effectiveChannelType: number | null;
  metadataPresent: boolean;
}

export interface PVRMaxRange {
  value: number | null;
  metadataPresent: boolean;
}

export interface PVRTextureOrientation {
  x: 'left' | 'right';
  y: 'up' | 'down';
  z: 'out' | 'in';
  metadataPresent: boolean;
}

export interface PVRSubresourceLayout {
  mipLevel: number;
  surface: number;
  face: number;
  depthSlice: number;
  width: number;
  height: number;
  offset: number;
  byteLength: number;
}

export interface PVRTextureLayout {
  containerVersion: 2 | 3;
  header: PVRHeader;
  formatInfo: PVRFormatInfo;
  metadataBlocks: PVRMetadataBlock[];
  perChannelTypes: PVRPerChannelTypes;
  maxRange: PVRMaxRange;
  orientation: PVRTextureOrientation;
  dataOffset: number;
  dataByteLength: number;
  subresources: PVRSubresourceLayout[];
}

export interface PVRFormatInfo {
  name: string;
  channelCount: number;
  bitsPerPixel: number;
  blockWidth: number;
  blockHeight: number;
  blockDepth: number;
  minimumWidth: number;
  minimumHeight: number;
  minimumDepth: number;
  bytesPerBlock: number;
  hasAlpha: boolean;
  isCompressed: boolean;
  algorithm: string;
  channelOrder?: string;
  channelBits?: readonly number[];
}

export type PVRPixelFormat = bigint;

/** Pack the PVR v3 channel-name and channel-width representation. */
export function createPVRUncompressedPixelFormat(
  channels: string,
  bits: readonly number[]
): PVRPixelFormat {
  if (channels.length < 1 || channels.length > 4 || bits.length !== channels.length) {
    throw new Error('PVR uncompressed pixel format requires 1..4 matching channels and bit widths');
  }

  let value = 0n;
  for (let index = 0; index < channels.length; index++) {
    const channelCode = channels.charCodeAt(index);
    const channelBits = bits[index];
    if (
      channelCode > 0x7f ||
      !Number.isInteger(channelBits) ||
      channelBits < 1 ||
      channelBits > 32
    ) {
      throw new Error(`Invalid PVR channel descriptor at index ${index}`);
    }
    value |= BigInt(channelCode) << BigInt(index * 8);
    value |= BigInt(channelBits) << BigInt(32 + index * 8);
  }
  return value;
}

export const PVRPixelFormat = Object.freeze({
  PVRTC_2BPP_RGB: 0n,
  PVRTC_2BPP_RGBA: 1n,
  PVRTC_4BPP_RGB: 2n,
  PVRTC_4BPP_RGBA: 3n,
  PVRTC2_2BPP: 4n,
  PVRTC2_4BPP: 5n,
  ETC1: 6n,
  BC1: 7n,
  DXT2: 8n,
  BC2: 9n,
  DXT4: 10n,
  BC3: 11n,
  BC4: 12n,
  BC5: 13n,
  BC6H: 14n,
  BC7: 15n,
  RGB9E5_UFLOAT: 19n,
  ETC2_RGB: 22n,
  ETC2_RGBA: 23n,
  ETC2_RGB_A1: 24n,
  EAC_R11: 25n,
  EAC_RG11: 26n,
  ASTC_4x4: 27n,
  ASTC_5x4: 28n,
  ASTC_5x5: 29n,
  ASTC_6x5: 30n,
  ASTC_6x6: 31n,
  ASTC_8x5: 32n,
  ASTC_8x6: 33n,
  ASTC_8x8: 34n,
  ASTC_10x5: 35n,
  ASTC_10x6: 36n,
  ASTC_10x8: 37n,
  ASTC_10x10: 38n,
  ASTC_12x10: 39n,
  ASTC_12x12: 40n,
  RGBM: 53n,
  RGBD: 54n,
  A8: createPVRUncompressedPixelFormat('a', [8]),
  L8: createPVRUncompressedPixelFormat('l', [8]),
  L16: createPVRUncompressedPixelFormat('l', [16]),
  L32: createPVRUncompressedPixelFormat('l', [32]),
  LA8: createPVRUncompressedPixelFormat('la', [8, 8]),
  AL8: createPVRUncompressedPixelFormat('al', [8, 8]),
  AL4: createPVRUncompressedPixelFormat('al', [4, 4]),
  R8: createPVRUncompressedPixelFormat('r', [8]),
  RG8: createPVRUncompressedPixelFormat('rg', [8, 8]),
  RGB8: createPVRUncompressedPixelFormat('rgb', [8, 8, 8]),
  RGBA8: createPVRUncompressedPixelFormat('rgba', [8, 8, 8, 8]),
  BGRA8: createPVRUncompressedPixelFormat('bgra', [8, 8, 8, 8]),
  R5G6B5: createPVRUncompressedPixelFormat('rgb', [5, 6, 5]),
  RGBA4: createPVRUncompressedPixelFormat('rgba', [4, 4, 4, 4]),
  ARGB4: createPVRUncompressedPixelFormat('argb', [4, 4, 4, 4]),
  R5G5B5A1: createPVRUncompressedPixelFormat('rgba', [5, 5, 5, 1]),
  A1R5G5B5: createPVRUncompressedPixelFormat('argb', [1, 5, 5, 5]),
  B10G11R11_UFLOAT: createPVRUncompressedPixelFormat('bgr', [10, 11, 11]),
  R16F: createPVRUncompressedPixelFormat('r', [16]),
  RG16F: createPVRUncompressedPixelFormat('rg', [16, 16]),
  RGB16F: createPVRUncompressedPixelFormat('rgb', [16, 16, 16]),
  RGBA16F: createPVRUncompressedPixelFormat('rgba', [16, 16, 16, 16]),
  R32F: createPVRUncompressedPixelFormat('r', [32]),
  RG32F: createPVRUncompressedPixelFormat('rg', [32, 32]),
  RGB32F: createPVRUncompressedPixelFormat('rgb', [32, 32, 32]),
  RGBA32F: createPVRUncompressedPixelFormat('rgba', [32, 32, 32, 32]),
} as const);

export enum PVRColorSpace {
  LINEAR_RGB = 0,
  SRGB = 1,
}

export enum PVRFlags {
  NONE = 0,
  PREMULTIPLIED_ALPHA = 1 << 1,
}

export enum PVRChannelType {
  UBYTE_NORM = 0,
  SBYTE_NORM = 1,
  UBYTE = 2,
  SBYTE = 3,
  USHORT_NORM = 4,
  SSHORT_NORM = 5,
  USHORT = 6,
  SSHORT = 7,
  UINT_NORM = 8,
  SINT_NORM = 9,
  UINT = 10,
  SINT = 11,
  FLOAT = 12,
  UFLOAT = 13,
}

function getLegacyV2DecodeContract(
  pixelFormat: number,
  legacyFlags: number
): PVRLegacyV2DecodeContract {
  switch (pixelFormat) {
    case PVR_V2_GL_RGBA_8888:
      return {
        label: 'GL_RGBA_8888',
        pixelFormat: PVRPixelFormat.RGBA8,
        bitsPerPixel: 32,
        channelMasks: [0, 0, 0, 0],
        allowedFlags: PVR_V2_FLAG_MIPMAP,
        requiredFlags: 0,
      };
    case PVR_V2_GL_PVRTC2:
      if ((legacyFlags & PVR_V2_FLAG_HAS_ALPHA) === 0) {
        return {
          label: 'GL_PVRTC2 RGB',
          pixelFormat: PVRPixelFormat.PVRTC_2BPP_RGB,
          bitsPerPixel: 2,
          channelMasks: [0, 0, 0, 0],
          allowedFlags: PVR_V2_FLAG_MIPMAP,
          requiredFlags: 0,
        };
      }
      return {
        label: 'GL_PVRTC2 RGBA',
        pixelFormat: PVRPixelFormat.PVRTC_2BPP_RGBA,
        bitsPerPixel: 2,
        channelMasks: [0, 0, 0, 1],
        allowedFlags: PVR_V2_FLAG_MIPMAP | PVR_V2_FLAG_HAS_ALPHA,
        requiredFlags: PVR_V2_FLAG_HAS_ALPHA,
      };
    case PVR_V2_GL_PVRTC4:
      if ((legacyFlags & PVR_V2_FLAG_HAS_ALPHA) === 0) {
        return {
          label: 'GL_PVRTC4 RGB',
          pixelFormat: PVRPixelFormat.PVRTC_4BPP_RGB,
          bitsPerPixel: 4,
          channelMasks: [0, 0, 0, 0],
          allowedFlags: PVR_V2_FLAG_MIPMAP,
          requiredFlags: 0,
        };
      }
      return {
        label: 'GL_PVRTC4 RGBA',
        pixelFormat: PVRPixelFormat.PVRTC_4BPP_RGBA,
        bitsPerPixel: 4,
        channelMasks: [0, 0, 0, 1],
        allowedFlags: PVR_V2_FLAG_MIPMAP | PVR_V2_FLAG_HAS_ALPHA,
        requiredFlags: PVR_V2_FLAG_HAS_ALPHA,
      };
    case PVR_V2_GL_BGRA_8888:
      return {
        label: 'GL_BGRA_8888',
        pixelFormat: PVRPixelFormat.BGRA8,
        bitsPerPixel: 32,
        channelMasks: [0, 0, 0, 0],
        allowedFlags: PVR_V2_FLAG_MIPMAP,
        requiredFlags: 0,
      };
    case PVR_V2_ETC_RGB_4BPP:
      return {
        label: 'ETC_RGB_4BPP',
        pixelFormat: PVRPixelFormat.ETC1,
        bitsPerPixel: 4,
        channelMasks: [0, 0, 0, 0],
        allowedFlags: PVR_V2_FLAG_MIPMAP,
        requiredFlags: 0,
      };
    default:
      throw new Error(
        `Unsupported PVR v2 decode format: 0x${pixelFormat.toString(16)}`
      );
  }
}

type CompressedFormatDescriptor = Omit<
  PVRFormatInfo,
  'isCompressed' | 'blockDepth' | 'minimumDepth'
>;

function compressedFormat(
  name: string,
  bitsPerPixel: number,
  blockWidth: number,
  blockHeight: number,
  bytesPerBlock: number,
  hasAlpha: boolean,
  channelCount: number,
  algorithm: string,
  minimumWidth = blockWidth,
  minimumHeight = blockHeight
): CompressedFormatDescriptor {
  return {
    name,
    channelCount,
    bitsPerPixel,
    blockWidth,
    blockHeight,
    minimumWidth,
    minimumHeight,
    bytesPerBlock,
    hasAlpha,
    algorithm,
  };
}

const COMPRESSED_FORMATS = new Map<PVRPixelFormat, CompressedFormatDescriptor>([
  [PVRPixelFormat.PVRTC_2BPP_RGB, compressedFormat('PVRTC_2BPP_RGB', 2, 8, 4, 8, false, 3, 'PVRTC', 16, 8)],
  [PVRPixelFormat.PVRTC_2BPP_RGBA, compressedFormat('PVRTC_2BPP_RGBA', 2, 8, 4, 8, true, 4, 'PVRTC', 16, 8)],
  [PVRPixelFormat.PVRTC_4BPP_RGB, compressedFormat('PVRTC_4BPP_RGB', 4, 4, 4, 8, false, 3, 'PVRTC', 8, 8)],
  [PVRPixelFormat.PVRTC_4BPP_RGBA, compressedFormat('PVRTC_4BPP_RGBA', 4, 4, 4, 8, true, 4, 'PVRTC', 8, 8)],
  [PVRPixelFormat.PVRTC2_2BPP, compressedFormat('PVRTC2_2BPP', 2, 8, 4, 8, true, 4, 'PVRTC', 16, 8)],
  [PVRPixelFormat.PVRTC2_4BPP, compressedFormat('PVRTC2_4BPP', 4, 4, 4, 8, true, 4, 'PVRTC', 8, 8)],
  [PVRPixelFormat.ETC1, compressedFormat('ETC1_RGB', 4, 4, 4, 8, false, 3, 'ETC')],
  // BC1/DXT1 may carry punchthrough alpha; PVR v3 has no separate RGB/RGBA
  // format ID, so report alpha conservatively instead of discarding it.
  [PVRPixelFormat.BC1, compressedFormat('BC1', 4, 4, 4, 8, true, 4, 'BCN')],
  [PVRPixelFormat.DXT2, compressedFormat('DXT2', 8, 4, 4, 16, true, 4, 'BCN')],
  [PVRPixelFormat.BC2, compressedFormat('BC2', 8, 4, 4, 16, true, 4, 'BCN')],
  [PVRPixelFormat.DXT4, compressedFormat('DXT4', 8, 4, 4, 16, true, 4, 'BCN')],
  [PVRPixelFormat.BC3, compressedFormat('BC3', 8, 4, 4, 16, true, 4, 'BCN')],
  [PVRPixelFormat.BC4, compressedFormat('BC4', 4, 4, 4, 8, false, 1, 'BCN')],
  [PVRPixelFormat.BC5, compressedFormat('BC5', 8, 4, 4, 16, false, 2, 'BCN')],
  [PVRPixelFormat.BC6H, compressedFormat('BC6H', 8, 4, 4, 16, false, 3, 'BCN')],
  [PVRPixelFormat.BC7, compressedFormat('BC7', 8, 4, 4, 16, true, 4, 'BCN')],
  [PVRPixelFormat.ETC2_RGB, compressedFormat('ETC2_RGB', 4, 4, 4, 8, false, 3, 'ETC')],
  [PVRPixelFormat.ETC2_RGBA, compressedFormat('ETC2_RGBA', 8, 4, 4, 16, true, 4, 'ETC')],
  [PVRPixelFormat.ETC2_RGB_A1, compressedFormat('ETC2_RGB_A1', 4, 4, 4, 8, true, 4, 'ETC')],
  [PVRPixelFormat.EAC_R11, compressedFormat('ETC2_R11', 4, 4, 4, 8, false, 1, 'ETC')],
  [PVRPixelFormat.EAC_RG11, compressedFormat('ETC2_RG11', 8, 4, 4, 16, false, 2, 'ETC')],
  [PVRPixelFormat.RGBM, compressedFormat('RGBM', 32, 1, 1, 4, false, 4, 'RANGE')],
  [PVRPixelFormat.RGBD, compressedFormat('RGBD', 32, 1, 1, 4, false, 4, 'RANGE')],
]);

const PACKED_PIXEL_FORMATS = new Map<PVRPixelFormat, PVRFormatInfo>([
  [
    PVRPixelFormat.RGB9E5_UFLOAT,
    {
      name: 'RGB9E5_UFLOAT',
      channelCount: 3,
      bitsPerPixel: 32,
      blockWidth: 1,
      blockHeight: 1,
      blockDepth: 1,
      minimumWidth: 1,
      minimumHeight: 1,
      minimumDepth: 1,
      bytesPerBlock: 4,
      hasAlpha: false,
      isCompressed: false,
      algorithm: 'PACKED_FLOAT',
      channelOrder: 'rgb',
      channelBits: [9, 9, 9, 5],
    },
  ],
]);

const ASTC_BLOCKS: ReadonlyArray<readonly [PVRPixelFormat, number, number]> = [
  [PVRPixelFormat.ASTC_4x4, 4, 4],
  [PVRPixelFormat.ASTC_5x4, 5, 4],
  [PVRPixelFormat.ASTC_5x5, 5, 5],
  [PVRPixelFormat.ASTC_6x5, 6, 5],
  [PVRPixelFormat.ASTC_6x6, 6, 6],
  [PVRPixelFormat.ASTC_8x5, 8, 5],
  [PVRPixelFormat.ASTC_8x6, 8, 6],
  [PVRPixelFormat.ASTC_8x8, 8, 8],
  [PVRPixelFormat.ASTC_10x5, 10, 5],
  [PVRPixelFormat.ASTC_10x6, 10, 6],
  [PVRPixelFormat.ASTC_10x8, 10, 8],
  [PVRPixelFormat.ASTC_10x10, 10, 10],
  [PVRPixelFormat.ASTC_12x10, 12, 10],
  [PVRPixelFormat.ASTC_12x12, 12, 12],
];

for (const [pixelFormat, blockWidth, blockHeight] of ASTC_BLOCKS) {
  COMPRESSED_FORMATS.set(
    pixelFormat,
    compressedFormat(
      `ASTC_${blockWidth}x${blockHeight}`,
      128 / (blockWidth * blockHeight),
      blockWidth,
      blockHeight,
      16,
      true,
      4,
      'ASTC'
    )
  );
}

function assertCount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive safe integer, got ${value}`);
  }
}

function getMipDimension(value: number, mipLevel: number): number {
  return Math.max(1, Math.floor(value / 2 ** mipLevel));
}

function parseUncompressedFormat(
  pixelFormat: PVRPixelFormat,
  channelType: number
): PVRFormatInfo {
  const channels: string[] = [];
  const bits: number[] = [];
  let sawEmptyChannel = false;

  for (let index = 0; index < 4; index++) {
    const channelCode = Number((pixelFormat >> BigInt(index * 8)) & 0xffn);
    const channelBits = Number((pixelFormat >> BigInt(32 + index * 8)) & 0xffn);
    if (channelCode === 0 && channelBits === 0) {
      sawEmptyChannel = true;
      continue;
    }
    if (sawEmptyChannel || channelCode === 0 || channelBits < 1 || channelBits > 32) {
      throw new Error(`Invalid packed PVR pixel format: 0x${pixelFormat.toString(16)}`);
    }
    channels.push(String.fromCharCode(channelCode));
    bits.push(channelBits);
  }

  if (channels.length === 0) {
    throw new Error(`Invalid empty PVR pixel format: 0x${pixelFormat.toString(16)}`);
  }

  const bitsPerPixel = bits.reduce((total, value) => total + value, 0);
  if (bitsPerPixel % 8 !== 0) {
    throw new Error(`PVR uncompressed pixel format is not byte aligned: ${bitsPerPixel} bits`);
  }

  const uniformBits = bits.every((value) => value === bits[0]);
  const channelLabel = uniformBits
    ? `${channels.join('').toUpperCase()}${bits[0]}`
    : channels.map((channel, index) => `${channel.toUpperCase()}${bits[index]}`).join('');
  const typeSuffix =
    channelType === PVRChannelType.FLOAT || channelType === PVRChannelType.UFLOAT
      ? 'F'
      : channelType === PVRChannelType.UBYTE ||
          channelType === PVRChannelType.USHORT ||
          channelType === PVRChannelType.UINT
        ? '_UINT'
        : channelType === PVRChannelType.SBYTE ||
            channelType === PVRChannelType.SSHORT ||
            channelType === PVRChannelType.SINT
          ? '_SINT'
          : '';

  const isB10G11R11Ufloat =
    pixelFormat === PVRPixelFormat.B10G11R11_UFLOAT &&
    channelType === PVRChannelType.UFLOAT;

  return {
    name: isB10G11R11Ufloat ? 'B10G11R11_UFLOAT' : `${channelLabel}${typeSuffix}`,
    channelCount: channels.length,
    bitsPerPixel,
    blockWidth: 1,
    blockHeight: 1,
    blockDepth: 1,
    minimumWidth: 1,
    minimumHeight: 1,
    minimumDepth: 1,
    bytesPerBlock: bitsPerPixel / 8,
    hasAlpha: channels.includes('a'),
    isCompressed: false,
    algorithm: isB10G11R11Ufloat ? 'PACKED_FLOAT' : 'RAW',
    channelOrder: channels.join(''),
    channelBits: bits,
  };
}

export class PVRProtocol {
  static readonly HEADER_SIZE = PVR_V3_HEADER_SIZE;

  static validate(data: Uint8Array): boolean {
    if (!(data instanceof Uint8Array) || data.byteLength < PVR_V3_HEADER_SIZE) {
      return false;
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return (
      view.getUint32(0, true) === PVR_V3_VERSION ||
      (view.getUint32(0, true) === PVR_V2_HEADER_SIZE &&
        view.getUint32(44, true) === PVR_V2_IDENTIFIER)
    );
  }

  static parseHeader(data: Uint8Array): PVRHeader {
    assertTextureFileSize(data, 'PVR file');
    if (!this.validate(data)) {
      if (
        data.byteLength >= Uint32Array.BYTES_PER_ELEMENT &&
        new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true) ===
          PVR_V1_HEADER_SIZE
      ) {
        throw new Error('Unsupported PVR legacy version 1');
      }
      throw new Error('Invalid PVR file: version mismatch or truncated header');
    }

    const sourceVersion = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    ).getUint32(0, true);
    return sourceVersion === PVR_V2_HEADER_SIZE
      ? this.parseLegacyV2Header(data)
      : this.parseV3Header(data);
  }

  private static parseV3Header(data: Uint8Array): PVRHeader {
    const reader = new BinaryReader(data, true);
    const header: PVRHeader = {
      version: reader.readUint32('PVR version'),
      flags: reader.readUint32('PVR flags'),
      pixelFormat: reader.readUint64('PVR pixel format'),
      colorSpace: reader.readUint32('PVR color space'),
      channelType: reader.readUint32('PVR channel type'),
      height: reader.readUint32('PVR height'),
      width: reader.readUint32('PVR width'),
      depth: reader.readUint32('PVR depth'),
      numSurfaces: reader.readUint32('PVR surface count'),
      numFaces: reader.readUint32('PVR face count'),
      mipmapCount: reader.readUint32('PVR mip count'),
      metadataSize: reader.readUint32('PVR metadata size'),
    };

    assertTextureDimensions(header.width, header.height, header.depth, 1, 'PVR texture');
    assertCount(header.numSurfaces, 'PVR surface count');
    assertCount(header.mipmapCount, 'PVR mip count');
    if (header.numFaces !== 1 && header.numFaces !== 6) {
      throw new Error(`Invalid PVR face count: ${header.numFaces} (expected 1 or 6)`);
    }
    const maximumMipCount =
      Math.floor(Math.log2(Math.max(header.width, header.height, header.depth))) + 1;
    if (header.mipmapCount > maximumMipCount) {
      throw new Error(
        `PVR mip count ${header.mipmapCount} exceeds the full chain length ${maximumMipCount}`
      );
    }
    if (header.colorSpace !== PVRColorSpace.LINEAR_RGB && header.colorSpace !== PVRColorSpace.SRGB) {
      throw new Error(`Unsupported PVR color space: ${header.colorSpace}`);
    }
    if (header.channelType < PVRChannelType.UBYTE_NORM || header.channelType > PVRChannelType.UFLOAT) {
      throw new Error(`Unsupported PVR channel type: ${header.channelType}`);
    }
    assertMetadataByteLength(header.metadataSize, 'PVR metadata');
    const dataOffset = checkedAdd(PVR_V3_HEADER_SIZE, header.metadataSize, 'PVR data offset');
    if (dataOffset > data.byteLength) {
      throw new Error(`Truncated PVR metadata: data starts at ${dataOffset}, file has ${data.byteLength} bytes`);
    }

    return header;
  }

  private static parseLegacyV2Header(data: Uint8Array): PVRHeader {
    const reader = new BinaryReader(data, true);
    const headerSize = reader.readUint32('PVR v2 header size');
    const height = reader.readUint32('PVR v2 height');
    const width = reader.readUint32('PVR v2 width');
    const mipmapsExcludingBase = reader.readUint32('PVR v2 mip count');
    const pixelFormatAndFlags = reader.readUint32('PVR v2 pixel format and flags');
    const dataSize = reader.readUint32('PVR v2 data size');
    const bitsPerPixel = reader.readUint32('PVR v2 bits per pixel');
    const redMask = reader.readUint32('PVR v2 red mask');
    const greenMask = reader.readUint32('PVR v2 green mask');
    const blueMask = reader.readUint32('PVR v2 blue mask');
    const alphaMask = reader.readUint32('PVR v2 alpha mask');
    const identifier = reader.readUint32('PVR v2 identifier');
    const numSurfaces = reader.readUint32('PVR v2 surface count');

    if (headerSize !== PVR_V2_HEADER_SIZE || identifier !== PVR_V2_IDENTIFIER) {
      throw new Error('Invalid PVR v2 header or identifier');
    }

    const legacyFlags = (pixelFormatAndFlags & ~PVR_V2_PIXEL_FORMAT_MASK) >>> 0;
    const pixelFormat = pixelFormatAndFlags & PVR_V2_PIXEL_FORMAT_MASK;
    const contract = getLegacyV2DecodeContract(pixelFormat, legacyFlags);
    const unsupportedFlags = (legacyFlags & ~contract.allowedFlags) >>> 0;
    if (unsupportedFlags !== 0) {
      throw new Error(`Unsupported PVR v2 flags: 0x${unsupportedFlags.toString(16)}`);
    }
    if ((legacyFlags & contract.requiredFlags) !== contract.requiredFlags) {
      throw new Error(`PVR v2 ${contract.label} Decode requires the RGBA alpha flag`);
    }
    const hasMipFlag = (legacyFlags & PVR_V2_FLAG_MIPMAP) !== 0;
    if (hasMipFlag !== (mipmapsExcludingBase > 0)) {
      throw new Error('PVR v2 mip flag does not match the declared mip count');
    }
    if (numSurfaces !== 1) {
      throw new Error(
        `PVR v2 Decode currently supports one 2D surface, got ${numSurfaces}`
      );
    }
    const channelMasks = [redMask, greenMask, blueMask, alphaMask] as const;
    if (
      bitsPerPixel !== contract.bitsPerPixel ||
      channelMasks.some((mask, index) => mask !== contract.channelMasks[index])
    ) {
      throw new Error(
        `Unsupported PVR v2 ${contract.label} bit-count or channel-mask contract`
      );
    }

    assertTextureDimensions(width, height, 1, 1, 'PVR v2 texture');
    const mipmapCount = checkedAdd(mipmapsExcludingBase, 1, 'PVR v2 mip count');
    const maximumMipCount = Math.floor(Math.log2(Math.max(width, height))) + 1;
    if (mipmapCount > maximumMipCount) {
      throw new Error(
        `PVR v2 mip count ${mipmapCount} exceeds the full chain length ${maximumMipCount}`
      );
    }
    const actualDataSize = data.byteLength - PVR_V2_HEADER_SIZE;
    if (dataSize !== actualDataSize) {
      throw new Error(
        `PVR v2 data size mismatch: header=${dataSize}, file=${actualDataSize}`
      );
    }

    // PVRCore maps each certified legacy contract onto these v3-era semantic
    // values. Keeping the same normalized header lets the project parser and
    // official core independently cross-check one another.
    return {
      version: PVR_V2_HEADER_SIZE,
      flags: PVRFlags.NONE,
      pixelFormat: contract.pixelFormat,
      colorSpace: PVRColorSpace.LINEAR_RGB,
      channelType: PVRChannelType.UBYTE_NORM,
      height,
      width,
      depth: 1,
      numSurfaces: 1,
      numFaces: 1,
      mipmapCount,
      metadataSize: 0,
    };
  }

  static parseMetadata(data: Uint8Array, header = this.parseHeader(data)): PVRMetadataBlock[] {
    const metadataEnd = checkedAdd(PVR_V3_HEADER_SIZE, header.metadataSize, 'PVR metadata end');
    const reader = new BinaryReader(data, true);
    reader.setOffset(PVR_V3_HEADER_SIZE, 'PVR metadata');
    const blocks: PVRMetadataBlock[] = [];

    while (reader.getOffset() < metadataEnd) {
      if (metadataEnd - reader.getOffset() < 12) {
        throw new Error(`Truncated PVR metadata block header at offset ${reader.getOffset()}`);
      }
      const fourCC = reader.readUint32('PVR metadata FourCC');
      const key = reader.readUint32('PVR metadata key');
      const dataSize = reader.readUint32('PVR metadata data size');
      assertMetadataByteLength(dataSize, 'PVR metadata block');
      const blockEnd = checkedAdd(reader.getOffset(), dataSize, 'PVR metadata block end');
      if (blockEnd > metadataEnd) {
        throw new Error(`PVR metadata block exceeds declared metadata size at offset ${reader.getOffset() - 12}`);
      }
      blocks.push({ fourCC, key, data: reader.readBytes(dataSize, 'PVR metadata block data') });
    }

    if (reader.getOffset() !== metadataEnd) {
      throw new Error(`PVR metadata ended at ${reader.getOffset()}, expected ${metadataEnd}`);
    }
    return blocks;
  }

  static getTextureOrientation(
    metadataBlocks: readonly PVRMetadataBlock[]
  ): PVRTextureOrientation {
    const orientationBlocks = metadataBlocks.filter(
      (block) =>
        block.fourCC === PVR_V3_FOURCC &&
        block.key === PVRMetadataKey.TEXTURE_ORIENTATION
    );
    if (orientationBlocks.length > 1) {
      throw new Error('Duplicate PVR texture orientation metadata');
    }
    if (orientationBlocks.length === 0) {
      return {
        x: 'right',
        y: 'down',
        z: 'in',
        metadataPresent: false,
      };
    }

    const data = orientationBlocks[0].data;
    if (data.byteLength !== 3) {
      throw new Error(
        `Invalid PVR texture orientation metadata size: ${data.byteLength} (expected 3)`
      );
    }

    // PVR v3 defines these bytes as Boolean values. Any non-zero value is
    // valid and denotes the reversed direction for the corresponding axis.
    return {
      x: data[0] === 0 ? 'right' : 'left',
      y: data[1] === 0 ? 'down' : 'up',
      z: data[2] === 0 ? 'in' : 'out',
      metadataPresent: true,
    };
  }

  static getPerChannelTypes(
    metadataBlocks: readonly PVRMetadataBlock[],
    headerChannelType: number,
    activeChannelCount: number
  ): PVRPerChannelTypes {
    if (
      !Number.isInteger(activeChannelCount) ||
      activeChannelCount < 1 ||
      activeChannelCount > 4
    ) {
      throw new Error(`Invalid PVR active channel count: ${activeChannelCount}`);
    }

    const typeBlocks = metadataBlocks.filter(
      (block) =>
        block.fourCC === PVR_V3_FOURCC &&
        block.key === PVRMetadataKey.PER_CHANNEL_TYPE
    );
    if (typeBlocks.length > 1) {
      throw new Error('Duplicate PVR per-channel type metadata');
    }

    const metadataPresent = typeBlocks.length === 1;
    const values = metadataPresent
      ? typeBlocks[0].data
      : Uint8Array.of(
          headerChannelType,
          headerChannelType,
          headerChannelType,
          headerChannelType
        );
    if (values.byteLength !== 4) {
      throw new Error(
        `Invalid PVR per-channel type metadata size: ${values.byteLength} (expected 4)`
      );
    }
    for (let channel = 0; channel < values.byteLength; channel += 1) {
      const value = values[channel];
      if (value < PVRChannelType.UBYTE_NORM || value > PVRChannelType.UFLOAT) {
        throw new Error(
          `Invalid PVR per-channel type at channel ${channel}: ${value}`
        );
      }
    }

    const typedValues: [number, number, number, number] = [
      values[0],
      values[1],
      values[2],
      values[3],
    ];
    const firstActiveType = typedValues[0];
    const effectiveChannelType = typedValues
      .slice(0, activeChannelCount)
      .every((value) => value === firstActiveType)
      ? firstActiveType
      : null;
    return {
      values: typedValues,
      activeChannelCount,
      effectiveChannelType,
      metadataPresent,
    };
  }

  static getMaxRange(metadataBlocks: readonly PVRMetadataBlock[]): PVRMaxRange {
    const rangeBlocks = metadataBlocks.filter(
      (block) =>
        block.fourCC === PVR_V3_FOURCC &&
        block.key === PVRMetadataKey.MAX_RANGE
    );
    if (rangeBlocks.length > 1) {
      throw new Error('Duplicate PVR max-range metadata');
    }
    if (rangeBlocks.length === 0) {
      return { value: null, metadataPresent: false };
    }

    const data = rangeBlocks[0].data;
    if (data.byteLength !== Float32Array.BYTES_PER_ELEMENT) {
      throw new Error(
        `Invalid PVR max-range metadata size: ${data.byteLength} (expected 4)`
      );
    }
    const value = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    ).getFloat32(0, true);
    if (!Number.isFinite(value) || value < 1) {
      throw new Error(`Invalid PVR max-range metadata value: ${value}`);
    }
    return { value, metadataPresent: true };
  }

  static getFormatInfo(
    pixelFormat: PVRPixelFormat,
    channelType: number = PVRChannelType.UBYTE_NORM
  ): PVRFormatInfo {
    const packed = PACKED_PIXEL_FORMATS.get(pixelFormat);
    if (packed) {
      return packed;
    }
    const compressed = COMPRESSED_FORMATS.get(pixelFormat);
    if (compressed) {
      const name =
        pixelFormat === PVRPixelFormat.EAC_R11 &&
        channelType === PVRChannelType.SSHORT_NORM
          ? 'ETC2_R11_SIGNED'
          : pixelFormat === PVRPixelFormat.EAC_RG11 &&
              channelType === PVRChannelType.SINT_NORM
            ? 'ETC2_RG11_SIGNED'
            : pixelFormat === PVRPixelFormat.BC4 &&
                channelType === PVRChannelType.SBYTE_NORM
              ? 'BC4_SIGNED'
              : pixelFormat === PVRPixelFormat.BC5 &&
                  channelType === PVRChannelType.SBYTE_NORM
                ? 'BC5_SIGNED'
                : pixelFormat === PVRPixelFormat.BC6H &&
                    channelType === PVRChannelType.UFLOAT
                  ? 'BC6H_UFLOAT'
                  : pixelFormat === PVRPixelFormat.BC6H &&
                      channelType === PVRChannelType.FLOAT
                    ? 'BC6H_SFLOAT'
                    : compressed.name;
      return {
        ...compressed,
        name,
        blockDepth: 1,
        minimumDepth: 1,
        isCompressed: true,
      };
    }

    const high32 = Number((pixelFormat >> 32n) & 0xffffffffn);
    if (high32 !== 0) {
      return parseUncompressedFormat(pixelFormat, channelType);
    }
    throw new Error(`Unknown or unsupported PVR pixel format: 0x${pixelFormat.toString(16)}`);
  }

  static calculateSurfaceByteLength(
    width: number,
    height: number,
    pixelFormat: PVRPixelFormat,
    channelType: number = PVRChannelType.UBYTE_NORM
  ): number {
    const format = this.getFormatInfo(pixelFormat, channelType);
    const effectiveWidth = Math.max(width, format.minimumWidth);
    const effectiveHeight = Math.max(height, format.minimumHeight);
    const blocksWide = checkedCeilDiv(effectiveWidth, format.blockWidth, 'PVR block columns');
    const blocksHigh = checkedCeilDiv(effectiveHeight, format.blockHeight, 'PVR block rows');
    const blockCount = checkedMultiply(blocksWide, blocksHigh, 'PVR block count');
    return checkedMultiply(blockCount, format.bytesPerBlock, 'PVR surface byte length');
  }

  private static calculateSubresources(
    header: PVRHeader,
    dataOffset: number
  ): { subresources: PVRSubresourceLayout[]; dataByteLength: number } {
    const baseCount = checkedMultiply(header.mipmapCount, header.numSurfaces, 'PVR subresource count');
    const faceCount = checkedMultiply(baseCount, header.numFaces, 'PVR subresource count');
    const maximumDepthCount = checkedMultiply(faceCount, header.depth, 'PVR subresource count');
    if (maximumDepthCount > MAX_PVR_SUBRESOURCES) {
      throw new Error(`PVR subresource count exceeds ${MAX_PVR_SUBRESOURCES}: ${maximumDepthCount}`);
    }

    const subresources: PVRSubresourceLayout[] = [];
    let offset = dataOffset;
    for (let mipLevel = 0; mipLevel < header.mipmapCount; mipLevel++) {
      const width = getMipDimension(header.width, mipLevel);
      const height = getMipDimension(header.height, mipLevel);
      const depth = getMipDimension(header.depth, mipLevel);
      const byteLength = this.calculateSurfaceByteLength(
        width,
        height,
        header.pixelFormat,
        header.channelType
      );
      for (let surface = 0; surface < header.numSurfaces; surface++) {
        for (let face = 0; face < header.numFaces; face++) {
          for (let depthSlice = 0; depthSlice < depth; depthSlice++) {
            subresources.push({
              mipLevel,
              surface,
              face,
              depthSlice,
              width,
              height,
              offset,
              byteLength,
            });
            offset = checkedAdd(offset, byteLength, 'PVR subresource end');
          }
        }
      }
    }
    return { subresources, dataByteLength: offset - dataOffset };
  }

  static inspect(data: Uint8Array): PVRTextureLayout {
    const header = this.parseHeader(data);
    const metadataBlocks = this.parseMetadata(data, header);
    const orientation = this.getTextureOrientation(metadataBlocks);
    const maxRange = this.getMaxRange(metadataBlocks);
    const headerFormatInfo = this.getFormatInfo(header.pixelFormat, header.channelType);
    const perChannelTypes = this.getPerChannelTypes(
      metadataBlocks,
      header.channelType,
      headerFormatInfo.channelCount
    );
    const formatInfo =
      perChannelTypes.effectiveChannelType === null ||
      perChannelTypes.effectiveChannelType === header.channelType
        ? headerFormatInfo
        : this.getFormatInfo(header.pixelFormat, perChannelTypes.effectiveChannelType);
    const dataOffset = checkedAdd(PVR_V3_HEADER_SIZE, header.metadataSize, 'PVR data offset');
    const { subresources, dataByteLength } = this.calculateSubresources(header, dataOffset);
    const expectedEnd = checkedAdd(dataOffset, dataByteLength, 'PVR file length');
    if (expectedEnd !== data.byteLength) {
      const state = expectedEnd > data.byteLength ? 'truncated' : 'has trailing data';
      throw new Error(
        `PVR texture payload ${state}: expected ${dataByteLength} bytes at ${dataOffset}, ` +
          `file has ${data.byteLength - dataOffset}`
      );
    }
    return {
      containerVersion: header.version === PVR_V2_HEADER_SIZE ? 2 : 3,
      header,
      formatInfo,
      metadataBlocks,
      perChannelTypes,
      maxRange,
      orientation,
      dataOffset,
      dataByteLength,
      subresources,
    };
  }

  static extractTextureData(
    data: Uint8Array,
    mipLevel = 0,
    surface = 0,
    face = 0,
    depthSlice = 0
  ): Uint8Array {
    const layout = this.inspect(data);
    const subresource = layout.subresources.find(
      (entry) =>
        entry.mipLevel === mipLevel &&
        entry.surface === surface &&
        entry.face === face &&
        entry.depthSlice === depthSlice
    );
    if (!subresource) {
      throw new Error(
        `PVR subresource does not exist: mip=${mipLevel}, surface=${surface}, ` +
          `face=${face}, depthSlice=${depthSlice}`
      );
    }
    return data.slice(subresource.offset, subresource.offset + subresource.byteLength);
  }

  static buildMetadataBlock(
    fourCC: number,
    key: number,
    data: Uint8Array
  ): Uint8Array {
    for (const [label, value] of [
      ['FourCC', fourCC],
      ['key', key],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
        throw new Error(`Invalid PVR metadata ${label}: ${value}`);
      }
    }
    assertMetadataByteLength(data.byteLength, 'PVR metadata block');
    const writer = new BinaryWriter(
      checkedAdd(12, data.byteLength, 'PVR metadata block byte length'),
      true
    );
    writer.writeUint32(fourCC);
    writer.writeUint32(key);
    writer.writeUint32(data.byteLength);
    writer.writeBytes(data);
    return writer.toUint8Array();
  }

  static buildFile(
    width: number,
    height: number,
    pixelFormat: PVRPixelFormat,
    textureData: Uint8Array,
    options: {
      depth?: number;
      numSurfaces?: number;
      numFaces?: number;
      mipmapCount?: number;
      flags?: PVRFlags;
      colorSpace?: PVRColorSpace;
      channelType?: PVRChannelType;
      metadata?: Uint8Array;
    } = {}
  ): Uint8Array {
    const metadata = options.metadata ?? new Uint8Array(0);
    const header: PVRHeader = {
      version: PVR_V3_VERSION,
      flags: options.flags ?? PVRFlags.NONE,
      pixelFormat,
      colorSpace: options.colorSpace ?? PVRColorSpace.LINEAR_RGB,
      channelType: options.channelType ?? PVRChannelType.UBYTE_NORM,
      height,
      width,
      depth: options.depth ?? 1,
      numSurfaces: options.numSurfaces ?? 1,
      numFaces: options.numFaces ?? 1,
      mipmapCount: options.mipmapCount ?? 1,
      metadataSize: metadata.byteLength,
    };

    assertMetadataByteLength(metadata.byteLength, 'PVR metadata');
    let metadataBlocks: PVRMetadataBlock[] = [];
    if (metadata.byteLength > 0) {
      const metadataProbe = new Uint8Array(PVR_V3_HEADER_SIZE + metadata.byteLength);
      metadataProbe.set(metadata, PVR_V3_HEADER_SIZE);
      metadataBlocks = this.parseMetadata(metadataProbe, header);
      this.getTextureOrientation(metadataBlocks);
      this.getMaxRange(metadataBlocks);
    }
    assertTextureDimensions(header.width, header.height, header.depth, 1, 'PVR texture');
    assertCount(header.numSurfaces, 'PVR surface count');
    assertCount(header.mipmapCount, 'PVR mip count');
    if (header.numFaces !== 1 && header.numFaces !== 6) {
      throw new Error(`Invalid PVR face count: ${header.numFaces} (expected 1 or 6)`);
    }
    const maximumMipCount =
      Math.floor(Math.log2(Math.max(header.width, header.height, header.depth))) + 1;
    if (header.mipmapCount > maximumMipCount) {
      throw new Error(
        `PVR mip count ${header.mipmapCount} exceeds the full chain length ${maximumMipCount}`
      );
    }
    if (header.colorSpace !== PVRColorSpace.LINEAR_RGB && header.colorSpace !== PVRColorSpace.SRGB) {
      throw new Error(`Unsupported PVR color space: ${header.colorSpace}`);
    }
    if (header.channelType < PVRChannelType.UBYTE_NORM || header.channelType > PVRChannelType.UFLOAT) {
      throw new Error(`Unsupported PVR channel type: ${header.channelType}`);
    }
    const formatInfo = this.getFormatInfo(header.pixelFormat, header.channelType);
    this.getPerChannelTypes(metadataBlocks, header.channelType, formatInfo.channelCount);

    const dataOffset = checkedAdd(PVR_V3_HEADER_SIZE, metadata.byteLength, 'PVR data offset');
    const { dataByteLength } = this.calculateSubresources(header, dataOffset);
    if (textureData.byteLength !== dataByteLength) {
      throw new Error(
        `PVR texture payload size mismatch: expected ${dataByteLength} bytes, got ${textureData.byteLength}`
      );
    }

    const writer = new BinaryWriter(
      checkedAdd(dataOffset, textureData.byteLength, 'PVR file byte length'),
      true
    );
    writer.writeUint32(header.version);
    writer.writeUint32(header.flags);
    writer.writeUint64(header.pixelFormat);
    writer.writeUint32(header.colorSpace);
    writer.writeUint32(header.channelType);
    writer.writeUint32(header.height);
    writer.writeUint32(header.width);
    writer.writeUint32(header.depth);
    writer.writeUint32(header.numSurfaces);
    writer.writeUint32(header.numFaces);
    writer.writeUint32(header.mipmapCount);
    writer.writeUint32(header.metadataSize);
    writer.writeBytes(metadata);
    writer.writeBytes(textureData);
    return writer.toUint8Array();
  }

  static getSupportedFormats(): Array<{
    format: PVRPixelFormat;
    name: string;
    description: string;
  }> {
    return [
      {
        format: PVRPixelFormat.PVRTC_4BPP_RGB,
        name: 'PVRTC 4BPP RGB',
        description: '4 bits per pixel, RGB only',
      },
      {
        format: PVRPixelFormat.PVRTC_4BPP_RGBA,
        name: 'PVRTC 4BPP RGBA',
        description: '4 bits per pixel with alpha',
      },
    ];
  }

  static getAlgorithmForFormat(pixelFormat: PVRPixelFormat): string {
    return this.getFormatInfo(pixelFormat).algorithm;
  }
}
