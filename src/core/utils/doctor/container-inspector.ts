import { ASTCProtocol } from '../../protocols/astc-protocol';
import { BasisProtocol } from '../../protocols/basis-protocol';
import {
  DDSCaps2,
  DDSProtocol,
  DXGIFormat,
} from '../../protocols/dds-protocol';
import { KTXProtocol } from '../../protocols/ktx-protocol';
import { PKMProtocol } from '../../protocols/pkm-protocol';
import { PVRProtocol } from '../../protocols/pvr-protocol';
import type {
  TextureDoctorContainerDetails,
  TextureDoctorDetection,
} from './types';

const KTX2_IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb];

function readU32LE(data: Uint8Array, offset: number): number {
  return (
    data[offset] |
    (data[offset + 1] << 8) |
    (data[offset + 2] << 16) |
    (data[offset + 3] << 24)
  ) >>> 0;
}

function readU16BE(data: Uint8Array, offset: number): number {
  return ((data[offset] << 8) | data[offset + 1]) >>> 0;
}

function mapCrnFormat(formatCode: number): { format: string; hasAlphaFormat: boolean } {
  switch (formatCode) {
    case 0:
      return { format: 'BC1 (DXT1)', hasAlphaFormat: false };
    case 1:
      return { format: 'BC2 (DXT3)', hasAlphaFormat: true };
    case 2:
      return { format: 'BC3 (DXT5)', hasAlphaFormat: true };
    case 3:
    case 4:
    case 5:
    case 6:
      return { format: `DXT5 swizzle (${formatCode})`, hasAlphaFormat: true };
    case 7:
      return { format: 'BC5 (DXN_XY)', hasAlphaFormat: false };
    case 8:
      return { format: 'BC5 (DXN_YX)', hasAlphaFormat: false };
    case 9:
      return { format: 'BC4 (DXT5A)', hasAlphaFormat: false };
    case 10:
      return { format: 'ETC1', hasAlphaFormat: false };
    default:
      return { format: `CRN format ${formatCode}`, hasAlphaFormat: false };
  }
}

function isKtx2(data: Uint8Array): boolean {
  if (data.length < 68) {
    return false;
  }

  return KTX2_IDENTIFIER.every((value, index) => data[index] === value);
}

function isCrn(data: Uint8Array): boolean {
  return data.length >= 62 && data[0] === 0x48 && data[1] === 0x78;
}

function fourCcToString(value: number): string {
  return String.fromCharCode(
    value & 0xff,
    (value >> 8) & 0xff,
    (value >> 16) & 0xff,
    (value >> 24) & 0xff
  );
}

function mapDxgiFormat(format: DXGIFormat): string {
  switch (format) {
    case DXGIFormat.BC1_UNORM:
    case DXGIFormat.BC1_UNORM_SRGB:
      return 'BC1';
    case DXGIFormat.BC2_UNORM:
    case DXGIFormat.BC2_UNORM_SRGB:
      return 'BC2';
    case DXGIFormat.BC3_UNORM:
    case DXGIFormat.BC3_UNORM_SRGB:
      return 'BC3';
    case DXGIFormat.BC4_UNORM:
    case DXGIFormat.BC4_SNORM:
      return 'BC4';
    case DXGIFormat.BC5_UNORM:
    case DXGIFormat.BC5_SNORM:
      return 'BC5';
    case DXGIFormat.BC6H_UF16:
    case DXGIFormat.BC6H_SF16:
      return 'BC6H';
    case DXGIFormat.BC7_UNORM:
    case DXGIFormat.BC7_UNORM_SRGB:
      return 'BC7';
    default:
      return `DXGI ${format}`;
  }
}

function mapKtx2VkFormat(vkFormat: number): {
  format: string;
  hasAlphaFormat?: boolean;
  blockWidth?: number;
  blockHeight?: number;
} {
  switch (vkFormat) {
    case 0:
      return { format: 'KTX2 Basis payload' };
    case 37:
    case 43:
      return { format: 'RGBA8', hasAlphaFormat: true };
    case 97:
      return { format: 'RGBA16F', hasAlphaFormat: true };
    case 109:
      return { format: 'RGBA32F', hasAlphaFormat: true };
    case 131:
    case 132:
      return { format: 'BC1', hasAlphaFormat: false, blockWidth: 4, blockHeight: 4 };
    case 133:
    case 134:
      return { format: 'BC1_RGBA', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 135:
    case 136:
      return { format: 'BC2', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 137:
    case 138:
      return { format: 'BC3', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 139:
    case 140:
      return { format: 'BC4', hasAlphaFormat: false, blockWidth: 4, blockHeight: 4 };
    case 141:
    case 142:
      return { format: 'BC5', hasAlphaFormat: false, blockWidth: 4, blockHeight: 4 };
    case 143:
    case 144:
      return { format: 'BC6H', hasAlphaFormat: false, blockWidth: 4, blockHeight: 4 };
    case 145:
    case 146:
      return { format: 'BC7', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 147:
    case 148:
      return { format: 'ETC2_RGB', hasAlphaFormat: false, blockWidth: 4, blockHeight: 4 };
    case 149:
    case 150:
      return { format: 'ETC2_RGB_A1', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 151:
    case 152:
      return { format: 'ETC2_RGBA', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 157:
    case 158:
      return { format: 'ASTC_4x4', hasAlphaFormat: true, blockWidth: 4, blockHeight: 4 };
    case 159:
    case 160:
      return { format: 'ASTC_5x4', hasAlphaFormat: true, blockWidth: 5, blockHeight: 4 };
    case 161:
    case 162:
      return { format: 'ASTC_5x5', hasAlphaFormat: true, blockWidth: 5, blockHeight: 5 };
    case 163:
    case 164:
      return { format: 'ASTC_6x5', hasAlphaFormat: true, blockWidth: 6, blockHeight: 5 };
    case 165:
    case 166:
      return { format: 'ASTC_6x6', hasAlphaFormat: true, blockWidth: 6, blockHeight: 6 };
    case 167:
    case 168:
      return { format: 'ASTC_8x5', hasAlphaFormat: true, blockWidth: 8, blockHeight: 5 };
    case 169:
    case 170:
      return { format: 'ASTC_8x6', hasAlphaFormat: true, blockWidth: 8, blockHeight: 6 };
    case 171:
    case 172:
      return { format: 'ASTC_8x8', hasAlphaFormat: true, blockWidth: 8, blockHeight: 8 };
    case 173:
    case 174:
      return { format: 'ASTC_10x5', hasAlphaFormat: true, blockWidth: 10, blockHeight: 5 };
    case 175:
    case 176:
      return { format: 'ASTC_10x6', hasAlphaFormat: true, blockWidth: 10, blockHeight: 6 };
    case 177:
    case 178:
      return { format: 'ASTC_10x8', hasAlphaFormat: true, blockWidth: 10, blockHeight: 8 };
    case 179:
    case 180:
      return { format: 'ASTC_10x10', hasAlphaFormat: true, blockWidth: 10, blockHeight: 10 };
    case 181:
    case 182:
      return { format: 'ASTC_12x10', hasAlphaFormat: true, blockWidth: 12, blockHeight: 10 };
    case 183:
    case 184:
      return { format: 'ASTC_12x12', hasAlphaFormat: true, blockWidth: 12, blockHeight: 12 };
    default:
      return { format: `VK_FORMAT ${vkFormat}` };
  }
}

function mapKtx2Supercompression(value: number): string {
  switch (value) {
    case 0:
      return 'None';
    case 1:
      return 'BasisLZ';
    case 2:
      return 'Zstandard';
    case 3:
      return 'Zlib';
    default:
      return `Scheme ${value}`;
  }
}

export function detectTextureContainer(data: Uint8Array): TextureDoctorDetection | null {
  if (ASTCProtocol.validate(data)) {
    return { kind: 'container', container: 'astc', sourceLabel: 'ASTC' };
  }
  if (DDSProtocol.validate(data)) {
    return { kind: 'container', container: 'dds', sourceLabel: 'DDS' };
  }
  if (isKtx2(data)) {
    return { kind: 'container', container: 'ktx2', sourceLabel: 'KTX2' };
  }
  if (KTXProtocol.validate(data)) {
    return { kind: 'container', container: 'ktx', sourceLabel: 'KTX' };
  }
  if (PKMProtocol.validate(data)) {
    return { kind: 'container', container: 'pkm', sourceLabel: 'PKM' };
  }
  if (PVRProtocol.validate(data)) {
    return { kind: 'container', container: 'pvr', sourceLabel: 'PVR' };
  }
  if (BasisProtocol.validate(data)) {
    return { kind: 'container', container: 'basis', sourceLabel: 'Basis Universal' };
  }
  if (isCrn(data)) {
    return { kind: 'container', container: 'crn', sourceLabel: 'CRN' };
  }
  return null;
}

export function inspectTextureContainer(data: Uint8Array): TextureDoctorContainerDetails | null {
  const detection = detectTextureContainer(data);
  if (!detection?.container) {
    return null;
  }

  switch (detection.container) {
    case 'astc': {
      const header = ASTCProtocol.parseHeader(data);
      return {
        container: 'astc',
        format: `ASTC ${header.blockX}x${header.blockY}${header.blockZ > 1 ? `x${header.blockZ}` : ''}`,
        width: header.width,
        height: header.height,
        depth: header.depth,
        mipLevels: 1,
        layers: 1,
        faces: 1,
        blockWidth: header.blockX,
        blockHeight: header.blockY,
        hasAlphaFormat: true,
      };
    }
    case 'dds': {
      const header = DDSProtocol.parseHeader(data);
      const dx10 = DDSProtocol.parseDX10Header(data);
      const baseInfo = DDSProtocol.getFormatInfo(header);
      const format = dx10 ? mapDxgiFormat(dx10.dxgiFormat) : baseInfo.name;
      const isCubemap = (header.caps2 & DDSCaps2.CUBEMAP) !== 0;
      const isVolume = (header.caps2 & DDSCaps2.VOLUME) !== 0 || header.depth > 1;
      const isBlockFormat =
        header.pixelFormat.fourCC !== 0 ||
        /BC[1-7]|DXT|ATC/i.test(format);

      return {
        container: 'dds',
        format,
        width: header.width,
        height: header.height,
        depth: isVolume ? Math.max(1, header.depth) : 1,
        mipLevels: Math.max(1, header.mipMapCount || 1),
        layers: Math.max(1, dx10?.arraySize ?? 1),
        faces: isCubemap ? 6 : 1,
        blockWidth: isBlockFormat ? 4 : undefined,
        blockHeight: isBlockFormat ? 4 : undefined,
        hasAlphaFormat:
          baseInfo.channels.includes('A') ||
          /BC2|BC3|BC7|DXT3|DXT5|RGBA/i.test(format),
        notes: [
          dx10
            ? `DX10 header: ${mapDxgiFormat(dx10.dxgiFormat)}`
            : `FourCC: ${fourCcToString(header.pixelFormat.fourCC)}`,
        ],
      };
    }
    case 'ktx': {
      const header = KTXProtocol.parseHeader(data);
      const formatInfo = KTXProtocol.getFormatInfo(header.glInternalFormat);
      return {
        container: 'ktx',
        format: formatInfo.name,
        width: header.pixelWidth,
        height: header.pixelHeight,
        depth: Math.max(1, header.pixelDepth || 1),
        mipLevels: Math.max(1, header.numberOfMipmapLevels || 1),
        layers: Math.max(1, header.numberOfArrayElements || 1),
        faces: Math.max(1, header.numberOfFaces || 1),
        blockWidth: formatInfo.blockSize?.width,
        blockHeight: formatInfo.blockSize?.height,
        hasAlphaFormat: formatInfo.hasAlpha,
        metadataBytes: header.bytesOfKeyValueData,
      };
    }
    case 'ktx2': {
      const vkFormat = readU32LE(data, 12);
      const width = readU32LE(data, 20);
      const height = readU32LE(data, 24);
      const depth = readU32LE(data, 28);
      const layers = readU32LE(data, 32);
      const faces = readU32LE(data, 36);
      const levels = readU32LE(data, 40);
      const supercompression = readU32LE(data, 44);
      const mapped = mapKtx2VkFormat(vkFormat);

      return {
        container: 'ktx2',
        format: mapped.format,
        width,
        height,
        depth: Math.max(1, depth || 1),
        mipLevels: Math.max(1, levels || 1),
        layers: Math.max(1, layers || 1),
        faces: Math.max(1, faces || 1),
        blockWidth: mapped.blockWidth,
        blockHeight: mapped.blockHeight,
        hasAlphaFormat: mapped.hasAlphaFormat,
        supercompression: mapKtx2Supercompression(supercompression),
      };
    }
    case 'pkm': {
      const header = PKMProtocol.parseHeader(data);
      const formatInfo = PKMProtocol.getFormatInfo(header.format);
      return {
        container: 'pkm',
        format: formatInfo.name,
        width: header.originalWidth,
        height: header.originalHeight,
        depth: 1,
        mipLevels: 1,
        layers: 1,
        faces: 1,
        blockWidth: 4,
        blockHeight: 4,
        hasAlphaFormat: /RGBA|alpha/i.test(formatInfo.name),
        notes: [`Encoded size: ${header.extendedWidth}x${header.extendedHeight}`],
      };
    }
    case 'pvr': {
      const layout = PVRProtocol.inspect(data);
      const { header, formatInfo } = layout;
      return {
        container: 'pvr',
        format: formatInfo.name,
        width: header.width,
        height: header.height,
        depth: header.depth,
        mipLevels: Math.max(1, header.mipmapCount || 1),
        layers: Math.max(1, header.numSurfaces || 1),
        surfaces: Math.max(1, header.numSurfaces || 1),
        faces: Math.max(1, header.numFaces || 1),
        blockWidth: formatInfo.blockWidth,
        blockHeight: formatInfo.blockHeight,
        hasAlphaFormat: formatInfo.hasAlpha,
        metadataBytes: header.metadataSize,
      };
    }
    case 'basis': {
      const header = BasisProtocol.parseHeader(data);
      return {
        container: 'basis',
        format: BasisProtocol.getFormatName(header.textureFormat),
        width: header.width,
        height: header.height,
        mipLevels: Math.max(1, header.totalSlices || 1),
        layers: Math.max(1, header.totalImages || 1),
        faces: 1,
        hasAlphaFormat: header.hasAlpha,
        notes: [header.yFlipped ? 'Y-flipped source' : 'Y-up source'],
      };
    }
    case 'crn': {
      const width = readU16BE(data, 12);
      const height = readU16BE(data, 14);
      const mipLevels = Math.max(1, data[16] || 1);
      const faces = Math.max(1, data[17] || 1);
      const mapped = mapCrnFormat(data[18]);
      return {
        container: 'crn',
        format: mapped.format,
        width: width > 0 ? width : undefined,
        height: height > 0 ? height : undefined,
        depth: 1,
        mipLevels,
        layers: 1,
        faces,
        blockWidth: 4,
        blockHeight: 4,
        hasAlphaFormat: mapped.hasAlphaFormat,
      };
    }
    default:
      return null;
  }
}

export function safeInspectTextureContainer(data: Uint8Array): {
  detection: TextureDoctorDetection | null;
  details: TextureDoctorContainerDetails | null;
  inspectError?: string;
} {
  const detection = detectTextureContainer(data);
  if (!detection?.container) {
    return { detection, details: null };
  }

  try {
    return {
      detection,
      details: inspectTextureContainer(data),
    };
  } catch (error) {
    return {
      detection,
      details: null,
      inspectError: error instanceof Error ? error.message : String(error),
    };
  }
}
