/**
 * Certified PVR decoder. Public output targets v3 plus narrow PVR v2
 * PVRTC4 RGB/RGBA, ETC1 RGB, and raw RGBA8/BGRA8 import boundaries, plus the
 * certified PVR v3 raw and compressed capability sets.
 *
 * Container and raw pixel semantics are handled locally and cross-checked by
 * official PVRCore. Compressed payloads are delegated through codec-service.
 */

import {
  PVR_ASTC_FORMATS,
  PVR_BCN_DECODE_FORMATS,
  PVR_ETC_DECODE_FORMATS,
  PVR_PACKED_FLOAT_CERTIFIED_FORMATS,
  PVR_RAW_CERTIFIED_FORMATS,
  PVR_RANGE_CERTIFIED_FORMATS,
  PVRTC_DECODE_FORMATS,
} from '../../core/index';
import { decompressByFormat } from '../codecs/decompress-service';
import { getTextureFormatDescriptor } from '../../core/index';
import {
  convertPVRAstcHdrLevelToRGBA8,
  decodePVRAstcHdrSubresources,
  type PVRAstcHdrDecodedLevel,
} from '../codecs/pvr-astc-hdr-decode';
import {
  convertPVRBC6HLevelToRGBA8,
  decodePVRBC6HSfloatSubresources,
  decodePVRBC6HUfloatSubresources,
  type PVRBC6HDecodedLevel,
} from '../codecs/pvr-bc6h-codec';
import {
  decodePVRBC7Subresources,
  type PVRBC7DecodedLevel,
} from '../codecs/pvr-bc7-codec';
import {
  convertPVRPackedFloatLevelToRGBA8,
  decodePVRPackedFloatSubresources,
  type PVRPackedFloatDecodedLevel,
} from '../codecs/pvr-packed-float-codec';
import {
  convertPVRSignedBCNLevelToRGBA8,
  decodePVRSignedBCNSubresources,
  type PVRSignedBCNDecodedLevel,
  type PVRSignedBCNFormat,
} from '../codecs/pvr-signed-bcn-decode';
import {
  convertPVRSignedEACLevelToRGBA8,
  decodePVRSignedEACSubresources,
  type PVRSignedEACDecodedLevel,
  type PVRSignedEACFormat,
} from '../codecs/pvr-signed-eac-decode';
import {
  assertPVRRawFormatSupported,
  convertPVRRawLevelToRGBA8,
  decodePVRRawSubresources,
} from '../codecs/pvr-raw-codec';
import {
  decodePVRRangeSubresources,
  type PVRRangeFormat,
} from '../codecs/pvr-range-codec';
import {
  PVRChannelType,
  PVRColorSpace,
  PVRFlags,
  PVRProtocol,
  type PVRFormatInfo,
  type PVRTextureOrientation,
  type PVRTextureLayout,
} from '../../core/index';
import { assertPVRLayoutMatchesOfficialCore } from '../protocols/pvr-official-core';
import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import type {
  TextureAsset,
  TextureChannelType,
  TextureDimension,
  TextureFace,
  TextureLayer,
  TextureLevel,
} from '../../core/index';
import { flipRgbaColumns, flipRgbaRows } from '../../core/index';
import { isPowerOfTwo } from '../../core/index';

const SUPPORTED_COMPRESSED_FORMATS = new Set<string>([
  ...PVRTC_DECODE_FORMATS,
  ...PVR_ASTC_FORMATS,
  ...PVR_ETC_DECODE_FORMATS,
  ...PVR_BCN_DECODE_FORMATS,
]);
const SUPPORTED_PVRTC_FORMATS = new Set<string>(PVRTC_DECODE_FORMATS);
const SUPPORTED_ASTC_FORMATS = new Set<string>(PVR_ASTC_FORMATS);
const SUPPORTED_ETC_FORMATS = new Set<string>(PVR_ETC_DECODE_FORMATS);
const SUPPORTED_BCN_FORMATS = new Set<string>(PVR_BCN_DECODE_FORMATS);
const SUPPORTED_RAW_FORMATS = new Set<string>(PVR_RAW_CERTIFIED_FORMATS);
const SUPPORTED_PACKED_FLOAT_FORMATS = new Set<string>(PVR_PACKED_FLOAT_CERTIFIED_FORMATS);
const SUPPORTED_RANGE_FORMATS = new Set<PVRRangeFormat>(PVR_RANGE_CERTIFIED_FORMATS);
const SUPPORTED_PREMULTIPLIED_FORMATS = new Set<string>(['RGBA4', 'ARGB4']);
const CANONICAL_PVR_ORIENTATION = 'S=r,T=d,R=i';

function formatPVROrientation(orientation: PVRTextureOrientation): string {
  const s = orientation.x === 'left' ? 'l' : 'r';
  const t = orientation.y === 'up' ? 'u' : 'd';
  const r = orientation.z === 'out' ? 'o' : 'i';
  return `S=${s},T=${t},R=${r}`;
}

function normalizePVRPreviewOrientation(
  data: Uint8Array,
  width: number,
  height: number,
  orientation: PVRTextureOrientation
): Uint8Array {
  let output = data;
  if (orientation.x === 'left') {
    output = flipRgbaColumns(output, width, height);
  }
  if (orientation.y === 'up') {
    output = flipRgbaRows(output, width, height);
  }
  return output;
}

function assertPremultipliedRgba8(data: Uint8Array, format: string): void {
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3];
    if (data[offset] > alpha || data[offset + 1] > alpha || data[offset + 2] > alpha) {
      throw new Error(
        `Invalid PVR premultiplied ${format} sample at texel=${offset / 4}: RGB exceeds alpha`
      );
    }
  }
}

function unpremultiplyRgba8(data: Uint8Array): Uint8Array {
  const output = data.slice();
  for (let offset = 0; offset < output.length; offset += 4) {
    const alpha = output[offset + 3];
    if (alpha === 0) {
      output[offset] = 0;
      output[offset + 1] = 0;
      output[offset + 2] = 0;
      continue;
    }
    output[offset] = Math.min(255, Math.round((output[offset] * 255) / alpha));
    output[offset + 1] = Math.min(255, Math.round((output[offset + 1] * 255) / alpha));
    output[offset + 2] = Math.min(255, Math.round((output[offset + 2] * 255) / alpha));
  }
  return output;
}

export class PVRDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'PVR';
  }

  getExtension(): string {
    return '.pvr';
  }

  validate(fileData: Uint8Array): boolean {
    try {
      this.inspectSupported(fileData);
      return true;
    } catch {
      return false;
    }
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    const layout = this.inspectSupported(fileData);
    await assertPVRLayoutMatchesOfficialCore(fileData, layout);
    const { header, formatInfo } = layout;
    const effectiveChannelType = this.getEffectiveChannelType(layout);
    const baseSubresource = this.getSubresource(layout, 0, 0, 0, 0);
    const payload = fileData.subarray(
      baseSubresource.offset,
      baseSubresource.offset + baseSubresource.byteLength
    );
    const decodedLevel = this.isBC6HFormat(formatInfo.name)
      ? await this.decodeBC6HSubresources(
          [payload],
          baseSubresource.width,
          baseSubresource.height,
          formatInfo.name
        )
      : this.isAstcHdrFormat(formatInfo.name, effectiveChannelType)
      ? await decodePVRAstcHdrSubresources(
          [payload],
          baseSubresource.width,
          baseSubresource.height,
          {
            blockWidth: formatInfo.blockWidth,
            blockHeight: formatInfo.blockHeight,
            blockDepth: formatInfo.blockDepth,
          }
        )
      : this.isBC7Format(formatInfo.name)
      ? await decodePVRBC7Subresources(
          [payload],
          baseSubresource.width,
          baseSubresource.height
        )
      : this.isSignedEacFormat(formatInfo.name)
      ? await decodePVRSignedEACSubresources(
          [payload],
          baseSubresource.width,
          baseSubresource.height,
          formatInfo.name
        )
      : this.isSignedBcnFormat(formatInfo.name)
        ? await decodePVRSignedBCNSubresources(
            [payload],
            baseSubresource.width,
            baseSubresource.height,
            formatInfo.name
          )
      : formatInfo.algorithm === 'RAW'
      ? decodePVRRawSubresources(
          [payload],
          baseSubresource.width,
          baseSubresource.height,
          formatInfo,
          effectiveChannelType
        )
      : formatInfo.algorithm === 'PACKED_FLOAT'
        ? decodePVRPackedFloatSubresources(
            [payload],
            baseSubresource.width,
            baseSubresource.height,
            formatInfo
          )
      : this.isRangeFormat(formatInfo.name)
        ? decodePVRRangeSubresources(
            [payload],
            baseSubresource.width,
            baseSubresource.height,
            formatInfo.name,
            this.getRequiredMaxRange(layout)
          )
      : null;
    const sourceAlphaMode =
      header.flags === PVRFlags.PREMULTIPLIED_ALPHA
        ? 'premultiplied'
        : formatInfo.hasAlpha
          ? 'straight'
          : 'opaque';
    const sourceData = decodedLevel
      ? this.isAstcHdrFormat(formatInfo.name, effectiveChannelType)
        ? convertPVRAstcHdrLevelToRGBA8(decodedLevel as PVRAstcHdrDecodedLevel)
        : this.isBC6HFormat(formatInfo.name)
        ? convertPVRBC6HLevelToRGBA8(
            decodedLevel as PVRBC6HDecodedLevel
          )
        : this.isBC7Format(formatInfo.name)
        ? (decodedLevel as PVRBC7DecodedLevel).data
        : this.isSignedEacFormat(formatInfo.name)
        ? convertPVRSignedEACLevelToRGBA8(
            decodedLevel as PVRSignedEACDecodedLevel,
            formatInfo.name
          )
        : this.isSignedBcnFormat(formatInfo.name)
          ? convertPVRSignedBCNLevelToRGBA8(
              decodedLevel as PVRSignedBCNDecodedLevel,
              formatInfo.name
            )
        : formatInfo.algorithm === 'PACKED_FLOAT'
          ? convertPVRPackedFloatLevelToRGBA8(decodedLevel as PVRPackedFloatDecodedLevel)
          : convertPVRRawLevelToRGBA8(decodedLevel)
      : await this.decodeCompressedSubresource(
          payload,
          header.width,
          header.height,
          formatInfo,
          header.colorSpace
        );
    if (sourceAlphaMode === 'premultiplied') {
      assertPremultipliedRgba8(sourceData, formatInfo.name);
    }
    const decodedData =
      sourceAlphaMode === 'premultiplied' ? unpremultiplyRgba8(sourceData) : sourceData;
    const sourceOrientation = formatPVROrientation(layout.orientation);
    const previewData = normalizePVRPreviewOrientation(
      decodedData,
      header.width,
      header.height,
      layout.orientation
    );
    const decodedChannelType: TextureChannelType = decodedLevel?.channelType ?? 'unorm';

    return {
      width: header.width,
      height: header.height,
      format: `PVR (${formatInfo.name})`,
      data: previewData,
      metadata: {
        containerVersion: layout.containerVersion,
        pixelFormat: formatInfo.name,
        colorSpace: header.colorSpace === PVRColorSpace.SRGB ? 'srgb' : 'linear',
        channelType: decodedChannelType,
        headerChannelType: header.channelType,
        perChannelTypes: [...layout.perChannelTypes.values],
        perChannelTypeMetadataPresent: layout.perChannelTypes.metadataPresent,
        effectiveChannelType,
        maxRange: layout.maxRange.value,
        maxRangeMetadataPresent: layout.maxRange.metadataPresent,
        sourceAlphaMode,
        outputAlphaMode: sourceAlphaMode === 'premultiplied' ? 'straight' : sourceAlphaMode,
        sourceOrientation,
        outputOrientation: CANONICAL_PVR_ORIENTATION,
        orientationMetadataPresent: layout.orientation.metadataPresent,
        orientationNormalized: sourceOrientation !== CANONICAL_PVR_ORIENTATION,
        mipLevelCount: header.mipmapCount,
        decodedMipLevel: 0,
      },
    };
  }

  async decodeAsset(fileData: Uint8Array): Promise<TextureAsset> {
    const layout = this.inspectAssetSupported(fileData);
    await assertPVRLayoutMatchesOfficialCore(fileData, layout);
    const { header, formatInfo } = layout;
    const effectiveChannelType = this.getEffectiveChannelType(layout);
    const dimension: TextureDimension =
      header.depth > 1
        ? '3d'
        : header.numFaces === 6
        ? header.numSurfaces === 1
          ? 'cube'
          : 'cube-array'
        : header.numSurfaces === 1
          ? '2d'
          : '2d-array';
    const layers: TextureLayer[] = [];
    let decodedChannelType: TextureChannelType = 'unorm';

    for (let surface = 0; surface < header.numSurfaces; surface += 1) {
      const faces: TextureFace[] = [];
      for (let face = 0; face < header.numFaces; face += 1) {
        const levels: TextureLevel[] = [];
        for (let mipLevel = 0; mipLevel < header.mipmapCount; mipLevel += 1) {
          const depth = Math.max(1, Math.floor(header.depth / 2 ** mipLevel));
          const subresources = Array.from({ length: depth }, (_, depthSlice) =>
            this.getSubresource(layout, mipLevel, surface, face, depthSlice)
          );
          const payloads = subresources.map((subresource) =>
            fileData.subarray(
              subresource.offset,
              subresource.offset + subresource.byteLength
            )
          );
          const firstSubresource = subresources[0];
          const decodedLevel = this.isBC6HFormat(formatInfo.name)
            ? await this.decodeBC6HSubresources(
                payloads,
                firstSubresource.width,
                firstSubresource.height,
                formatInfo.name
              )
            : this.isAstcHdrFormat(formatInfo.name, effectiveChannelType)
            ? await decodePVRAstcHdrSubresources(
                payloads,
                firstSubresource.width,
                firstSubresource.height,
                {
                  blockWidth: formatInfo.blockWidth,
                  blockHeight: formatInfo.blockHeight,
                  blockDepth: formatInfo.blockDepth,
                }
              )
            : this.isBC7Format(formatInfo.name)
            ? await decodePVRBC7Subresources(
                payloads,
                firstSubresource.width,
                firstSubresource.height
              )
            : this.isSignedEacFormat(formatInfo.name)
            ? await decodePVRSignedEACSubresources(
                payloads,
                firstSubresource.width,
                firstSubresource.height,
                formatInfo.name
              )
            : this.isSignedBcnFormat(formatInfo.name)
              ? await decodePVRSignedBCNSubresources(
                  payloads,
                  firstSubresource.width,
                  firstSubresource.height,
                  formatInfo.name
                )
            : formatInfo.algorithm === 'RAW'
            ? decodePVRRawSubresources(
                payloads,
                firstSubresource.width,
                firstSubresource.height,
                formatInfo,
                effectiveChannelType
              )
            : formatInfo.algorithm === 'PACKED_FLOAT'
              ? decodePVRPackedFloatSubresources(
                  payloads,
                  firstSubresource.width,
                  firstSubresource.height,
                  formatInfo
                )
            : this.isRangeFormat(formatInfo.name)
              ? decodePVRRangeSubresources(
                  payloads,
                  firstSubresource.width,
                  firstSubresource.height,
                  formatInfo.name,
                  this.getRequiredMaxRange(layout)
                )
            : null;
          if (decodedLevel) {
            decodedChannelType = decodedLevel.channelType;
            if (header.flags === PVRFlags.PREMULTIPLIED_ALPHA) {
              if (!(decodedLevel.data instanceof Uint8Array)) {
                throw new Error(
                  `Unsupported PVR premultiplied decoded pixel type: ${decodedLevel.pixelFormat}`
                );
              }
              assertPremultipliedRgba8(decodedLevel.data, formatInfo.name);
            }
          }
          levels.push({
            level: mipLevel,
            width: firstSubresource.width,
            height: firstSubresource.height,
            depth,
            pixelFormat: decodedLevel?.pixelFormat ?? 'rgba8',
            data: decodedLevel
              ? decodedLevel.data
              : await this.decodeCompressedSubresource(
                  payloads[0],
                  firstSubresource.width,
                  firstSubresource.height,
                  formatInfo,
                  header.colorSpace
                ),
          });
        }
        faces.push({ face, levels });
      }
      layers.push({ layer: surface, faces });
    }

    const colorSpace = header.colorSpace === PVRColorSpace.SRGB ? 'srgb' : 'linear';
    const orientation = formatPVROrientation(layout.orientation);
    return {
      container: 'pvr',
      dimension,
      sourceFormat: `PVR (${formatInfo.name})`,
      pixelFormat: formatInfo.name,
      colorSpace,
      channelType: decodedChannelType,
      alphaMode:
        header.flags === PVRFlags.PREMULTIPLIED_ALPHA
          ? 'premultiplied'
          : formatInfo.hasAlpha
            ? 'straight'
            : 'opaque',
      orientation,
      semantic: 'unknown',
      sourceMipLevelCount: header.mipmapCount,
      completeness: 'complete',
      layers,
      metadata: {
        containerVersion: layout.containerVersion,
        pixelFormat: formatInfo.name,
        colorSpace,
        channelType: decodedChannelType,
        headerChannelType: header.channelType,
        perChannelTypes: [...layout.perChannelTypes.values],
        perChannelTypeMetadataPresent: layout.perChannelTypes.metadataPresent,
        effectiveChannelType,
        maxRange: layout.maxRange.value,
        maxRangeMetadataPresent: layout.maxRange.metadataPresent,
        channelOrder: formatInfo.channelOrder,
        flags: header.flags,
        topology: dimension,
        mipLevelCount: header.mipmapCount,
        layerCount: header.numSurfaces,
        faceCount: header.numFaces,
        orientation,
        sourceOrientation: orientation,
        orientationMetadataPresent: layout.orientation.metadataPresent,
      },
      rawMetadata: new Map(
        layout.metadataBlocks.map((block) => [
          `${block.fourCC.toString(16)}:${block.key}`,
          block.data.slice(),
        ])
      ),
    };
  }

  private inspectSupported(fileData: Uint8Array): PVRTextureLayout {
    const layout = this.inspectAssetSupported(fileData);
    const { header } = layout;

    if (header.numSurfaces !== 1 || header.numFaces !== 1) {
      throw new Error('PVR preview decode supports only one 2D surface with one face');
    }
    if (header.depth > 1 && layout.orientation.z === 'out') {
      throw new Error('PVR preview decode does not support Z-out volume orientation');
    }

    return layout;
  }

  private inspectAssetSupported(fileData: Uint8Array): PVRTextureLayout {
    const layout = PVRProtocol.inspect(fileData);
    const { header, formatInfo } = layout;
    const effectiveChannelType = this.getEffectiveChannelType(layout);

    const unsupportedFlags =
      (header.flags & ~PVRFlags.PREMULTIPLIED_ALPHA) >>> 0;
    if (unsupportedFlags !== 0) {
      throw new Error(`Unsupported PVR flags: 0x${header.flags.toString(16)}`);
    }
    if (
      header.flags === PVRFlags.PREMULTIPLIED_ALPHA &&
      !SUPPORTED_PREMULTIPLIED_FORMATS.has(formatInfo.name)
    ) {
      throw new Error(
        `Unsupported PVR premultiplied alpha decode format: ${formatInfo.name}`
      );
    }
    if (
      header.flags === PVRFlags.PREMULTIPLIED_ALPHA &&
      header.colorSpace !== PVRColorSpace.LINEAR_RGB
    ) {
      throw new Error('PVR premultiplied alpha decode requires linear color space');
    }
    if (formatInfo.algorithm === 'RAW') {
      if (!SUPPORTED_RAW_FORMATS.has(formatInfo.name)) {
        throw new Error(`Unsupported PVR raw decode format: ${formatInfo.name}`);
      }
      assertPVRRawFormatSupported(formatInfo, effectiveChannelType);
      if (
        (formatInfo.name === 'R8' ||
          formatInfo.name === 'RG8' ||
          formatInfo.name === 'L32' ||
          formatInfo.name === 'R16_UINT' ||
          formatInfo.name === 'R32_UINT' ||
          formatInfo.name === 'R16F' ||
          formatInfo.name === 'R32F' ||
          formatInfo.name === 'RG32F' ||
          formatInfo.name === 'RGB16F' ||
          formatInfo.name === 'RGB32F' ||
          formatInfo.name === 'RGBA16F') &&
        header.colorSpace !== PVRColorSpace.LINEAR_RGB
      ) {
        throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
      }
      if (header.depth > 1 && (header.numSurfaces !== 1 || header.numFaces !== 1)) {
        throw new Error('Unsupported PVR topology: 3D textures cannot also be arrays or cubemaps');
      }
      return layout;
    }
    if (formatInfo.algorithm === 'PACKED_FLOAT') {
      if (!SUPPORTED_PACKED_FLOAT_FORMATS.has(formatInfo.name)) {
        throw new Error(`Unsupported PVR packed float decode format: ${formatInfo.name}`);
      }
      const expectedChannelType =
        formatInfo.name === 'B10G11R11_UFLOAT'
          ? PVRChannelType.UFLOAT
          : PVRChannelType.UINT_NORM;
      this.assertChannelType(effectiveChannelType, expectedChannelType, formatInfo.name);
      if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
        throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
      }
      if (header.depth !== 1) {
        throw new Error(
          `PVR ${formatInfo.name} decode currently supports only 2D textures`
        );
      }
      return layout;
    }
    if (this.isRangeFormat(formatInfo.name)) {
      this.assertChannelType(
        effectiveChannelType,
        PVRChannelType.UBYTE_NORM,
        formatInfo.name
      );
      this.getRequiredMaxRange(layout);
      if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
        throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
      }
      if (header.depth !== 1) {
        throw new Error(
          `PVR ${formatInfo.name} decode currently supports only 2D textures`
        );
      }
      return layout;
    }
    if (!SUPPORTED_COMPRESSED_FORMATS.has(formatInfo.name)) {
      throw new Error(`Unsupported PVR decode format: ${formatInfo.name}`);
    }
    if (header.depth !== 1) {
      throw new Error(
        `Unsupported PVR topology: ${formatInfo.algorithm} 3D textures require a volume decode API`
      );
    }
    if (this.isBC6HFormat(formatInfo.name)) {
      this.assertChannelType(
        effectiveChannelType,
        formatInfo.name === 'BC6H_SFLOAT'
          ? PVRChannelType.FLOAT
          : PVRChannelType.UFLOAT,
        formatInfo.name
      );
      if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
        throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
      }
      return layout;
    }
    if (SUPPORTED_PVRTC_FORMATS.has(formatInfo.name)) {
      this.assertChannelType(effectiveChannelType, PVRChannelType.UBYTE_NORM, formatInfo.name);
      const is2Bpp = getTextureFormatDescriptor(formatInfo.name)?.block?.width === 8;
      if (is2Bpp) {
        if (
          header.width < 16 ||
          header.height < 8 ||
          !isPowerOfTwo(header.width) ||
          !isPowerOfTwo(header.height)
        ) {
          throw new Error(
            `PVR PVRTC1 2bpp decode requires power-of-two dimensions of at least 16x8, got ${header.width}x${header.height}`
          );
        }
      } else if (
        header.width < 8 ||
        header.height < 8 ||
        !isPowerOfTwo(header.width) ||
        !isPowerOfTwo(header.height)
      ) {
        throw new Error(
          `PVR PVRTC1 4bpp decode requires power-of-two dimensions of at least 8x8, got ${header.width}x${header.height}`
        );
      }
      return layout;
    }
    if (SUPPORTED_ASTC_FORMATS.has(formatInfo.name)) {
      if (effectiveChannelType === PVRChannelType.UBYTE_NORM) {
        return layout;
      }
      if (!this.isAstcHdrFormat(formatInfo.name, effectiveChannelType)) {
        throw new Error(
          `Unsupported PVR ASTC channel type for ${formatInfo.name}: ${effectiveChannelType}`
        );
      }
      if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
        throw new Error(
          `PVR ASTC ${formatInfo.blockWidth}x${formatInfo.blockHeight} HDR decode requires linear color space`
        );
      }
      return layout;
    }
    if (SUPPORTED_ETC_FORMATS.has(formatInfo.name)) {
      if (this.isSignedEacFormat(formatInfo.name)) {
        const expectedChannelType =
          formatInfo.name === 'ETC2_R11_SIGNED'
            ? PVRChannelType.SSHORT_NORM
            : PVRChannelType.SINT_NORM;
        this.assertChannelType(effectiveChannelType, expectedChannelType, formatInfo.name);
        if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
          throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
        }
      } else if (formatInfo.name === 'ETC2_R11') {
        this.assertChannelType(effectiveChannelType, PVRChannelType.USHORT_NORM, formatInfo.name);
        if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
          throw new Error('PVR EAC R11 decode requires linear color space');
        }
      } else if (formatInfo.name === 'ETC2_RG11') {
        this.assertChannelType(effectiveChannelType, PVRChannelType.UINT_NORM, formatInfo.name);
        if (header.colorSpace !== PVRColorSpace.LINEAR_RGB) {
          throw new Error('PVR EAC RG11 decode requires linear color space');
        }
      } else {
        this.assertChannelType(effectiveChannelType, PVRChannelType.UBYTE_NORM, formatInfo.name);
      }
      return layout;
    }
    if (SUPPORTED_BCN_FORMATS.has(formatInfo.name)) {
      if (this.isSignedBcnFormat(formatInfo.name)) {
        this.assertChannelType(
          effectiveChannelType,
          PVRChannelType.SBYTE_NORM,
          formatInfo.name
        );
      } else {
        this.assertChannelType(
          effectiveChannelType,
          PVRChannelType.UBYTE_NORM,
          formatInfo.name
        );
      }
      if (
        (formatInfo.name === 'BC4' ||
          formatInfo.name === 'BC5' ||
          this.isSignedBcnFormat(formatInfo.name)) &&
        header.colorSpace !== PVRColorSpace.LINEAR_RGB
      ) {
        throw new Error(`PVR ${formatInfo.name} decode requires linear color space`);
      }
      return layout;
    }

    throw new Error(`Unsupported PVR compressed decode route: ${formatInfo.name}`);
  }

  private getEffectiveChannelType(layout: PVRTextureLayout): number {
    const effective = layout.perChannelTypes.effectiveChannelType;
    if (effective === null) {
      throw new Error(
        `Unsupported mixed PVR per-channel types for ${layout.formatInfo.name}: ` +
          layout.perChannelTypes.values
            .slice(0, layout.perChannelTypes.activeChannelCount)
            .join(',')
      );
    }
    return effective;
  }

  private getRequiredMaxRange(layout: PVRTextureLayout): number {
    if (layout.maxRange.value === null) {
      throw new Error(`PVR ${layout.formatInfo.name} decode requires max-range metadata`);
    }
    return layout.maxRange.value;
  }

  private isRangeFormat(format: string): format is PVRRangeFormat {
    return SUPPORTED_RANGE_FORMATS.has(format as PVRRangeFormat);
  }

  private isSignedEacFormat(format: string): format is PVRSignedEACFormat {
    return format === 'ETC2_R11_SIGNED' || format === 'ETC2_RG11_SIGNED';
  }

  private isSignedBcnFormat(format: string): format is PVRSignedBCNFormat {
    return format === 'BC4_SIGNED' || format === 'BC5_SIGNED';
  }

  private isBC7Format(format: string): format is 'BC7' {
    return format === 'BC7';
  }

  private isBC6HFormat(format: string): format is 'BC6H_UFLOAT' | 'BC6H_SFLOAT' {
    return format === 'BC6H_UFLOAT' || format === 'BC6H_SFLOAT';
  }

  private isAstcHdrFormat(
    format: string,
    effectiveChannelType: number
  ): boolean {
    return SUPPORTED_ASTC_FORMATS.has(format) && effectiveChannelType === PVRChannelType.FLOAT;
  }

  private decodeBC6HSubresources(
    payloads: readonly Uint8Array[],
    width: number,
    height: number,
    format: 'BC6H_UFLOAT' | 'BC6H_SFLOAT'
  ): Promise<PVRBC6HDecodedLevel> {
    return format === 'BC6H_SFLOAT'
      ? decodePVRBC6HSfloatSubresources(payloads, width, height)
      : decodePVRBC6HUfloatSubresources(payloads, width, height);
  }

  private assertChannelType(actual: number, expected: PVRChannelType, format: string): void {
    if (actual !== expected) {
      throw new Error(
        `Unsupported PVR channel type for ${format}: expected ${expected}, got ${actual}`
      );
    }
  }

  private getSubresource(
    layout: PVRTextureLayout,
    mipLevel: number,
    surface: number,
    face: number,
    depthSlice: number
  ) {
    const subresource = layout.subresources.find(
      (entry) =>
        entry.mipLevel === mipLevel &&
        entry.surface === surface &&
        entry.face === face &&
        entry.depthSlice === depthSlice
    );
    if (!subresource) {
      throw new Error(
        `Missing PVR subresource: mip=${mipLevel}, surface=${surface}, ` +
          `face=${face}, depthSlice=${depthSlice}`
      );
    }
    return subresource;
  }

  private async decodePvrtcSubresource(
    payload: Uint8Array,
    width: number,
    height: number,
    format: string,
    hasAlpha: boolean
  ): Promise<Uint8Array> {
    return (
      await decompressByFormat(payload, {
        format,
        width,
        height,
        channels: hasAlpha ? 'RGBA' : 'RGB',
      })
    ).data;
  }

  private async decodeCompressedSubresource(
    payload: Uint8Array,
    width: number,
    height: number,
    formatInfo: PVRFormatInfo,
    colorSpace: number
  ): Promise<Uint8Array> {
    if (SUPPORTED_PVRTC_FORMATS.has(formatInfo.name)) {
      return this.decodePvrtcSubresource(
        payload,
        width,
        height,
        formatInfo.name,
        formatInfo.hasAlpha
      );
    }
    if (SUPPORTED_ASTC_FORMATS.has(formatInfo.name)) {
      const codecFormat = formatInfo.name.slice('ASTC_'.length);
      return (
        await decompressByFormat(payload, {
          format: codecFormat,
          width,
          height,
          channels: 'RGBA',
        })
      ).data;
    }
    if (SUPPORTED_ETC_FORMATS.has(formatInfo.name)) {
      return this.decodeEtcSubresource(payload, width, height, formatInfo.name, colorSpace);
    }
    if (SUPPORTED_BCN_FORMATS.has(formatInfo.name)) {
      return this.decodeBcnSubresource(payload, width, height, formatInfo.name);
    }
    throw new Error(`Unsupported PVR compressed decode route: ${formatInfo.name}`);
  }

  private async decodeEtcSubresource(
    payload: Uint8Array,
    width: number,
    height: number,
    format: string,
    colorSpace: number
  ): Promise<Uint8Array> {
    const codecFormat = this.getEtcCodecFormat(format, colorSpace);
    const physicalWidth = Math.max(4, Math.ceil(width / 4) * 4);
    const physicalHeight = Math.max(4, Math.ceil(height / 4) * 4);
    const decompressed = await decompressByFormat(payload, {
      format: codecFormat,
      width: physicalWidth,
      height: physicalHeight,
      channels: 'RGBA',
    });
    if (physicalWidth === width && physicalHeight === height) {
      return decompressed.data;
    }

    const cropped = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      const sourceOffset = row * physicalWidth * 4;
      cropped.set(
        decompressed.data.subarray(sourceOffset, sourceOffset + width * 4),
        row * width * 4
      );
    }
    return cropped;
  }

  private getEtcCodecFormat(format: string, colorSpace: number): string {
    const srgb = colorSpace === PVRColorSpace.SRGB;
    switch (format) {
      case 'ETC1_RGB':
      case 'ETC2_R11':
      case 'ETC2_RG11':
        return format;
      case 'ETC2_RGB':
        return srgb ? 'ETC2_SRGB' : 'ETC2_RGB';
      case 'ETC2_RGBA':
        return srgb ? 'ETC2_SRGBA8' : 'ETC2_RGBA';
      case 'ETC2_RGB_A1':
        return srgb ? 'ETC2_SRGBA1' : 'ETC2_RGB_A1';
      default:
        throw new Error(`Unsupported PVR ETC decode route: ${format}`);
    }
  }

  private async decodeBcnSubresource(
    payload: Uint8Array,
    width: number,
    height: number,
    format: string
  ): Promise<Uint8Array> {
    const physicalWidth = Math.max(4, Math.ceil(width / 4) * 4);
    const physicalHeight = Math.max(4, Math.ceil(height / 4) * 4);
    const decompressed = await decompressByFormat(payload, {
      format,
      width: physicalWidth,
      height: physicalHeight,
      channels: 'RGBA',
    });
    if (physicalWidth === width && physicalHeight === height) {
      return decompressed.data;
    }

    const cropped = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      const sourceOffset = row * physicalWidth * 4;
      cropped.set(
        decompressed.data.subarray(sourceOffset, sourceOffset + width * 4),
        row * width * 4
      );
    }
    return cropped;
  }
}
