import type { CompressOptions } from '../../../core/index';
import type { PVRSignedBCNAssetFormat, PVRSignedEACAssetFormat } from './policy';
import type { TextureAsset } from '../../../core/index';
import { PVR_ASTC_FORMATS, PVRTC_FORMATS } from '../../../core/index';
import { PVR_V3_FOURCC, PVRColorSpace, PVRMetadataKey, PVRProtocol } from '../../../core/index';
import { assertTextureDimensions } from '../../../core/index';
import { concatenateLevels, encodeLevel } from './source-codec';
import { createRangeMetadataValue } from './asset-validation';
import { encodePVRSignedBC4Level, encodePVRSignedBC5Level } from '../../codecs/pvr-signed-bcn-codec';
import { encodePVRSignedEACR11Level, encodePVRSignedEACRG11Level } from '../../codecs/pvr-signed-eac-codec';
import { getSignedBcnPerChannelTypes, getSignedEacPerChannelTypes, isPvrSignedBcnFormat, isPvrSignedEacFormat, isPvrtcFormat } from './policy';
import { isPowerOfTwo } from '../../../core/index';

export const CANONICAL_PVR_ORIENTATION = 'S=r,T=d,R=i';

export interface ValidatedAsset {
  width: number;
  height: number;
  depth: number;
  mipmapCount: number;
  numSurfaces: number;
  numFaces: 1 | 6;
  metadata?: Uint8Array;
  payloads: readonly Uint8Array[];
}

export type PVRCompressedAssetFormat =
  | (typeof PVRTC_FORMATS)[number]
  | (typeof PVR_ASTC_FORMATS)[number]
  | PVRSignedEACAssetFormat
  | PVRSignedBCNAssetFormat
  | 'ETC1_RGB'
  | 'ETC2_RGB'
  | 'ETC2_RGBA'
  | 'ETC2_RGB_A1'
  | 'ETC2_R11'
  | 'ETC2_RG11'
  | 'BC1'
  | 'BC2'
  | 'BC3'
  | 'BC4'
  | 'BC5'
  | 'BC7';

export async function validateAndEncodeCompressedAssetMipChain(
  asset: TextureAsset,
  format: PVRCompressedAssetFormat,
  quality: CompressOptions['quality'] | undefined
): Promise<ValidatedAsset> {
  const signedEac = isPvrSignedEacFormat(format);
  const signedBcn = isPvrSignedBcnFormat(format);
  const signedCompressed = signedEac || signedBcn;
  if (
    asset.dimension !== '2d' &&
    asset.dimension !== 'cube' &&
    asset.dimension !== '2d-array' &&
    asset.dimension !== 'cube-array'
  ) {
    throw new Error(
      `PVR ${format} asset encode supports only 2D, cubemap, or array textures, got ${asset.dimension}`
    );
  }
  if (asset.completeness !== 'complete') {
    throw new Error(
      `PVR ${format} asset encode requires a complete mip chain, got ${asset.completeness}`
    );
  }
  if (asset.pixelFormat !== format) {
    throw new Error(
      `PVR ${format} asset encode requires a ${format} source asset to avoid an implicit cross-format recompression, got ${asset.pixelFormat}`
    );
  }
  const expectedChannelType = signedCompressed ? 'snorm' : 'unorm';
  if (asset.channelType !== expectedChannelType) {
    throw new Error(
      `PVR ${format} asset encode requires ${expectedChannelType} channel semantics, got ${asset.channelType}`
    );
  }
  const requiresLinear =
    signedCompressed ||
    format === 'ETC2_R11' ||
    format === 'ETC2_RG11' ||
    format === 'BC4' ||
    format === 'BC5';
  if (
    (requiresLinear && asset.colorSpace !== 'linear') ||
    (!requiresLinear && asset.colorSpace !== 'linear' && asset.colorSpace !== 'srgb')
  ) {
    throw new Error(
      `PVR ${format} asset encode requires ${requiresLinear ? 'linear' : 'linear or srgb'} color space, got ${asset.colorSpace}`
    );
  }
  const requiresOpaque =
    signedCompressed ||
    format === 'PVRTC_2BPP_RGB' ||
    format === 'PVRTC_4BPP_RGB' ||
    format === 'ETC1_RGB' ||
    format === 'ETC2_RGB' ||
    format === 'ETC2_R11' ||
    format === 'ETC2_RG11' ||
    format === 'BC4' ||
    format === 'BC5';
  if (
    (requiresOpaque && asset.alphaMode !== 'opaque') ||
    (!requiresOpaque && asset.alphaMode !== 'straight' && asset.alphaMode !== 'opaque')
  ) {
    throw new Error(
      `PVR ${format} asset encode ${requiresOpaque ? 'requires opaque alpha' : 'supports only straight or opaque alpha'}, got ${asset.alphaMode}`
    );
  }
  if (asset.swizzle !== undefined && asset.swizzle !== 'rgba') {
    throw new Error(`PVR ${format} asset encode does not support swizzle=${asset.swizzle}`);
  }

  const isArray = asset.dimension === '2d-array' || asset.dimension === 'cube-array';
  if (
    asset.layers.length === 0 ||
    (!isArray && asset.layers.length !== 1) ||
    (isArray && asset.layers.length < 2) ||
    asset.layers.some((layer, layerIndex) => layer.layer !== layerIndex)
  ) {
    throw new Error(
      `PVR ${format} ${asset.dimension} asset requires ${isArray ? 'two or more consecutive layers' : 'exactly layer=0'}`
    );
  }
  const numFaces =
    asset.dimension === 'cube' || asset.dimension === 'cube-array' ? 6 : 1;
  if (
    asset.layers.some(
      (layer) =>
        layer.faces.length !== numFaces ||
        layer.faces.some((face, faceIndex) => face.face !== faceIndex)
    )
  ) {
    throw new Error(
      `PVR ${format} ${asset.dimension} asset requires faces 0..${numFaces - 1}`
    );
  }

  const firstLevels = asset.layers[0].faces[0].levels;
  if (firstLevels.length === 0) {
    throw new Error(`PVR ${format} asset encode requires at least one mip level`);
  }
  if (
    !Number.isSafeInteger(asset.sourceMipLevelCount) ||
    asset.sourceMipLevelCount < 1 ||
    asset.layers.some((layer) =>
      layer.faces.some((face) => face.levels.length !== asset.sourceMipLevelCount)
    )
  ) {
    throw new Error(
      `PVR ${format} asset mip count mismatch: declared=${asset.sourceMipLevelCount}, supplied=${asset.layers.flatMap((layer) => layer.faces.map((face) => face.levels.length)).join(',')}`
    );
  }
  const baseWidth = firstLevels[0].width;
  const baseHeight = firstLevels[0].height;
  const minimumPvrtcBaseSize =
    format === 'PVRTC_2BPP_RGB' || format === 'PVRTC_2BPP_RGBA' ? 16 : 8;
  if (
    isPvrtcFormat(format) &&
    (baseWidth !== baseHeight ||
      baseWidth < minimumPvrtcBaseSize ||
      !isPowerOfTwo(baseWidth))
  ) {
    throw new Error(
      `PVR ${format} asset encode requires square power-of-two base dimensions of at least ${minimumPvrtcBaseSize}x${minimumPvrtcBaseSize}, got ${baseWidth}x${baseHeight}`
    );
  }
  const maximumMipCount =
    Math.floor(Math.log2(Math.max(baseWidth, baseHeight))) + 1;
  if (asset.sourceMipLevelCount > maximumMipCount) {
    throw new Error(
      `PVR ${format} asset mip count ${asset.sourceMipLevelCount} exceeds full chain length ${maximumMipCount}`
    );
  }

  const colorSpace =
    asset.colorSpace === 'srgb' ? PVRColorSpace.SRGB : PVRColorSpace.LINEAR_RGB;
  const payloads: Uint8Array[] = [];
  for (let mipLevel = 0; mipLevel < asset.sourceMipLevelCount; mipLevel += 1) {
    const expectedWidth = Math.max(1, Math.floor(baseWidth / 2 ** mipLevel));
    const expectedHeight = Math.max(1, Math.floor(baseHeight / 2 ** mipLevel));
    for (let layerIndex = 0; layerIndex < asset.layers.length; layerIndex += 1) {
      const faces = asset.layers[layerIndex].faces;
      for (let faceIndex = 0; faceIndex < faces.length; faceIndex += 1) {
        const level = faces[faceIndex].levels[mipLevel];
        if (
          level.level !== mipLevel ||
          level.width !== expectedWidth ||
          level.height !== expectedHeight ||
          level.depth !== 1
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} topology mismatch: expected level=${mipLevel} ${expectedWidth}x${expectedHeight}x1, got level=${level.level} ${level.width}x${level.height}x${level.depth}`
          );
        }
        if (
          signedCompressed
            ? level.pixelFormat !== 'rgba32f' || !(level.data instanceof Float32Array)
            : level.pixelFormat !== 'rgba8' || !(level.data instanceof Uint8Array)
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires ${signedCompressed ? 'rgba32f Float32Array' : 'rgba8 Uint8Array'} pixels`
          );
        }
        const { decodedBytes } = assertTextureDimensions(
          level.width,
          level.height,
          1,
          signedCompressed ? Float32Array.BYTES_PER_ELEMENT * 4 : 4,
          `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel}`
        );
        if (level.data.byteLength !== decodedBytes) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} byte length mismatch: expected=${decodedBytes}, got=${level.data.byteLength}`
          );
        }
        if (signedCompressed) {
          const channelCount =
            format === 'ETC2_R11_SIGNED' || format === 'BC4_SIGNED' ? 1 : 2;
          for (let offset = 0; offset < level.data.length; offset += 4) {
            for (let channel = 0; channel < channelCount; channel += 1) {
              const value = level.data[offset + channel];
              const channelName = channel === 0 ? 'R' : 'G';
              if (!Number.isFinite(value)) {
                throw new Error(
                  `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains a non-finite ${channelName} sample at texel=${offset / 4}`
                );
              }
              if (value < -1 || value > 1) {
                throw new Error(
                  `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} ${channelName} sample must be within -1..1 at texel=${offset / 4}: ${value}`
                );
              }
            }
            if (
              (format === 'ETC2_R11_SIGNED' || format === 'BC4_SIGNED') &&
              level.data[offset + 1] !== 0
            ) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires logical G=0, got ${level.data[offset + 1]} at texel=${offset / 4}`
              );
            }
            if (level.data[offset + 2] !== 0) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires logical B=0, got ${level.data[offset + 2]} at texel=${offset / 4}`
              );
            }
            if (level.data[offset + 3] !== 1) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires alpha=1, got ${level.data[offset + 3]} at texel=${offset / 4}`
              );
            }
          }
        }
        if (!signedCompressed && (format === 'ETC2_R11' || format === 'BC4')) {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (
              level.data[offset] === level.data[offset + 1] &&
              level.data[offset] === level.data[offset + 2]
            ) {
              continue;
            }
            throw new Error(
              `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires equal logical RGB channels, got ${level.data[offset]},${level.data[offset + 1]},${level.data[offset + 2]} at texel=${offset / 4}`
            );
          }
        }
        if (!signedCompressed && (format === 'ETC2_RG11' || format === 'BC5')) {
          for (let offset = 2; offset < level.data.length; offset += 4) {
            if (level.data[offset] === 0) continue;
            throw new Error(
              `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires logical B=0, got ${level.data[offset]} at texel=${Math.floor(offset / 4)}`
            );
          }
        }
        if (format === 'ETC2_RGB_A1') {
          for (let offset = 3; offset < level.data.length; offset += 4) {
            if (level.data[offset] === 0 || level.data[offset] === 255) continue;
            throw new Error(
              `PVR ETC2_RGB_A1 asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires binary alpha=0 or 255, got ${level.data[offset]} at texel=${Math.floor(offset / 4)}`
            );
          }
        }
        if (
          !signedCompressed &&
          (format === 'ETC1_RGB' || format === 'BC1' || asset.alphaMode === 'opaque')
        ) {
          for (let offset = 3; offset < level.data.length; offset += 4) {
            if (level.data[offset] === 255) continue;
            throw new Error(
              `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} ${format === 'BC1' ? 'requires alpha=255' : 'declares opaque alpha but contains transparency'}, got ${level.data[offset]} at texel=${Math.floor(offset / 4)}`
            );
          }
        }
        if (signedEac) {
          payloads.push(
            format === 'ETC2_R11_SIGNED'
              ? await encodePVRSignedEACR11Level(
                level.data as Float32Array,
                level.width,
                level.height
              )
              : await encodePVRSignedEACRG11Level(
                level.data as Float32Array,
                level.width,
                level.height
              )
          );
        } else if (signedBcn) {
          payloads.push(
            format === 'BC4_SIGNED'
              ? await encodePVRSignedBC4Level(
                level.data as Float32Array,
                level.width,
                level.height
              )
              : await encodePVRSignedBC5Level(
                level.data as Float32Array,
                level.width,
                level.height
              )
          );
        } else {
          payloads.push(
            await encodeLevel(
              {
                width: level.width,
                height: level.height,
                data: level.data as Uint8Array,
              },
              format,
              colorSpace,
              quality
            )
          );
        }
      }
    }
  }

  return {
    width: baseWidth,
    height: baseHeight,
    depth: 1,
    mipmapCount: asset.sourceMipLevelCount,
    numSurfaces: asset.layers.length,
    numFaces,
    metadata: signedEac
      ? buildAssetMetadata(
        asset.rawMetadata,
        getSignedEacPerChannelTypes(format),
        undefined,
        asset.orientation
      )
      : signedBcn
        ? buildAssetMetadata(
          asset.rawMetadata,
          getSignedBcnPerChannelTypes(),
          undefined,
          asset.orientation
        )
        : buildAssetMetadata(asset.rawMetadata, undefined, undefined, asset.orientation),
    payloads,
  };
}

export type PVRUint8AssetFormat =
  | 'A8'
  | 'R8'
  | 'RG8'
  | 'L8'
  | 'LA8'
  | 'AL8'
  | 'AL4'
  | 'RGB8'
  | 'RGBA8'
  | 'BGRA8'
  | 'R5G6B5'
  | 'RGBA4'
  | 'ARGB4'
  | 'R5G5B5A1'
  | 'A1R5G5B5';

export function packUint8AssetLevel(
  data: Uint8Array,
  format: PVRUint8AssetFormat
): Uint8Array {
  if (format === 'RGBA8') {
    return data;
  }
  if (format === 'A8') {
    const output = new Uint8Array(data.byteLength / 4);
    for (let texel = 0; texel < output.length; texel += 1) {
      output[texel] = data[texel * 4 + 3];
    }
    return output;
  }
  if (format === 'R8') {
    const output = new Uint8Array(data.byteLength / 4);
    for (let texel = 0; texel < output.length; texel += 1) {
      output[texel] = data[texel * 4];
    }
    return output;
  }
  if (format === 'RG8') {
    const output = new Uint8Array(data.byteLength / 2);
    for (
      let sourceOffset = 0, targetOffset = 0;
      sourceOffset < data.length;
      sourceOffset += 4
    ) {
      output[targetOffset] = data[sourceOffset];
      output[targetOffset + 1] = data[sourceOffset + 1];
      targetOffset += 2;
    }
    return output;
  }
  if (format === 'L8') {
    const output = new Uint8Array(data.byteLength / 4);
    for (let texel = 0; texel < output.length; texel += 1) {
      output[texel] = data[texel * 4];
    }
    return output;
  }
  if (format === 'LA8') {
    const output = new Uint8Array(data.byteLength / 2);
    for (
      let sourceOffset = 0, targetOffset = 0;
      sourceOffset < data.length;
      sourceOffset += 4
    ) {
      output[targetOffset] = data[sourceOffset];
      output[targetOffset + 1] = data[sourceOffset + 3];
      targetOffset += 2;
    }
    return output;
  }
  if (format === 'AL8') {
    const output = new Uint8Array(data.byteLength / 2);
    for (
      let sourceOffset = 0, targetOffset = 0;
      sourceOffset < data.length;
      sourceOffset += 4
    ) {
      output[targetOffset] = data[sourceOffset + 3];
      output[targetOffset + 1] = data[sourceOffset];
      targetOffset += 2;
    }
    return output;
  }
  if (format === 'AL4') {
    const output = new Uint8Array(data.byteLength / 4);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const alpha4 = Math.round((data[sourceOffset + 3] * 15) / 255);
      const luminance4 = Math.round((data[sourceOffset] * 15) / 255);
      output[texel] = (alpha4 << 4) | luminance4;
    }
    return output;
  }
  if (format === 'RGB8') {
    const output = new Uint8Array((data.byteLength / 4) * 3);
    for (
      let sourceOffset = 0, targetOffset = 0;
      sourceOffset < data.length;
      sourceOffset += 4
    ) {
      output[targetOffset] = data[sourceOffset];
      output[targetOffset + 1] = data[sourceOffset + 1];
      output[targetOffset + 2] = data[sourceOffset + 2];
      targetOffset += 3;
    }
    return output;
  }
  if (format === 'R5G6B5') {
    const output = new Uint8Array(data.byteLength / 2);
    const view = new DataView(output.buffer);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const red = Math.round((data[sourceOffset] * 31) / 255);
      const green = Math.round((data[sourceOffset + 1] * 63) / 255);
      const blue = Math.round((data[sourceOffset + 2] * 31) / 255);
      view.setUint16(texel * 2, (red << 11) | (green << 5) | blue, true);
    }
    return output;
  }
  if (format === 'RGBA4') {
    const output = new Uint8Array(data.byteLength / 2);
    const view = new DataView(output.buffer);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const red = Math.round((data[sourceOffset] * 15) / 255);
      const green = Math.round((data[sourceOffset + 1] * 15) / 255);
      const blue = Math.round((data[sourceOffset + 2] * 15) / 255);
      const alpha = Math.round((data[sourceOffset + 3] * 15) / 255);
      view.setUint16(
        texel * 2,
        (red << 12) | (green << 8) | (blue << 4) | alpha,
        true
      );
    }
    return output;
  }
  if (format === 'ARGB4') {
    const output = new Uint8Array(data.byteLength / 2);
    const view = new DataView(output.buffer);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const alpha = Math.round((data[sourceOffset + 3] * 15) / 255);
      const red = Math.round((data[sourceOffset] * 15) / 255);
      const green = Math.round((data[sourceOffset + 1] * 15) / 255);
      const blue = Math.round((data[sourceOffset + 2] * 15) / 255);
      view.setUint16(
        texel * 2,
        (alpha << 12) | (red << 8) | (green << 4) | blue,
        true
      );
    }
    return output;
  }
  if (format === 'R5G5B5A1') {
    const output = new Uint8Array(data.byteLength / 2);
    const view = new DataView(output.buffer);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const red = Math.round((data[sourceOffset] * 31) / 255);
      const green = Math.round((data[sourceOffset + 1] * 31) / 255);
      const blue = Math.round((data[sourceOffset + 2] * 31) / 255);
      const alpha = data[sourceOffset + 3] === 255 ? 1 : 0;
      view.setUint16(
        texel * 2,
        (red << 11) | (green << 6) | (blue << 1) | alpha,
        true
      );
    }
    return output;
  }
  if (format === 'A1R5G5B5') {
    const output = new Uint8Array(data.byteLength / 2);
    const view = new DataView(output.buffer);
    for (let texel = 0; texel < data.length / 4; texel += 1) {
      const sourceOffset = texel * 4;
      const alpha = data[sourceOffset + 3] === 255 ? 1 : 0;
      const red = Math.round((data[sourceOffset] * 31) / 255);
      const green = Math.round((data[sourceOffset + 1] * 31) / 255);
      const blue = Math.round((data[sourceOffset + 2] * 31) / 255);
      view.setUint16(
        texel * 2,
        (alpha << 15) | (red << 10) | (green << 5) | blue,
        true
      );
    }
    return output;
  }
  const output = new Uint8Array(data.byteLength);
  for (let offset = 0; offset < data.length; offset += 4) {
    output[offset] = data[offset + 2];
    output[offset + 1] = data[offset + 1];
    output[offset + 2] = data[offset];
    output[offset + 3] = data[offset + 3];
  }
  return output;
}

export function buildAssetMetadata(
  rawMetadata: TextureAsset['rawMetadata'],
  canonicalPerChannelTypes?: Uint8Array,
  canonicalMaxRange?: number,
  assetOrientation?: string
): Uint8Array | undefined {
  const blocks: Uint8Array[] = [];
  let wroteCanonicalPerChannelTypes = false;
  let wroteCanonicalMaxRange = false;
  let wroteAssetOrientation = false;
  let assetOrientationValue: Uint8Array | undefined;
  if (assetOrientation !== undefined && assetOrientation !== CANONICAL_PVR_ORIENTATION) {
    const match = /^S=([rl]),T=([du]),R=([io])$/.exec(assetOrientation);
    if (!match) {
      throw new Error(`Invalid PVR asset orientation: ${assetOrientation}`);
    }
    assetOrientationValue = Uint8Array.of(
      match[1] === 'l' ? 1 : 0,
      match[2] === 'u' ? 1 : 0,
      match[3] === 'o' ? 1 : 0
    );
  }
  for (const [identifier, data] of rawMetadata) {
    const match = /^([0-9a-f]{1,8}):(\d+)$/i.exec(identifier);
    const fourCC = match ? Number.parseInt(match[1], 16) : Number.NaN;
    const key = match ? Number.parseInt(match[2], 10) : Number.NaN;
    if (
      !Number.isSafeInteger(fourCC) ||
      fourCC < 0 ||
      fourCC > 0xffffffff ||
      !Number.isSafeInteger(key) ||
      key < 0 ||
      key > 0xffffffff ||
      !(data instanceof Uint8Array)
    ) {
      throw new Error(`Invalid PVR raw metadata entry: ${identifier}`);
    }
    if (
      canonicalPerChannelTypes !== undefined &&
      fourCC === PVR_V3_FOURCC &&
      key === PVRMetadataKey.PER_CHANNEL_TYPE
    ) {
      if (!wroteCanonicalPerChannelTypes) {
        blocks.push(
          PVRProtocol.buildMetadataBlock(
            PVR_V3_FOURCC,
            PVRMetadataKey.PER_CHANNEL_TYPE,
            canonicalPerChannelTypes
          )
        );
        wroteCanonicalPerChannelTypes = true;
      }
      continue;
    }
    if (
      canonicalMaxRange !== undefined &&
      fourCC === PVR_V3_FOURCC &&
      key === PVRMetadataKey.MAX_RANGE
    ) {
      if (!wroteCanonicalMaxRange) {
        blocks.push(
          PVRProtocol.buildMetadataBlock(
            PVR_V3_FOURCC,
            PVRMetadataKey.MAX_RANGE,
            createRangeMetadataValue(canonicalMaxRange)
          )
        );
        wroteCanonicalMaxRange = true;
      }
      continue;
    }
    if (
      assetOrientationValue !== undefined &&
      fourCC === PVR_V3_FOURCC &&
      key === PVRMetadataKey.TEXTURE_ORIENTATION
    ) {
      if (
        data.byteLength !== 3 ||
        data.some(
          (value, index) =>
            (value === 0) !== (assetOrientationValue![index] === 0)
        )
      ) {
        throw new Error(
          `PVR asset orientation metadata does not match orientation=${assetOrientation}`
        );
      }
      blocks.push(PVRProtocol.buildMetadataBlock(fourCC, key, data));
      wroteAssetOrientation = true;
      continue;
    }
    blocks.push(PVRProtocol.buildMetadataBlock(fourCC, key, data));
  }
  if (canonicalPerChannelTypes !== undefined && !wroteCanonicalPerChannelTypes) {
    blocks.push(
      PVRProtocol.buildMetadataBlock(
        PVR_V3_FOURCC,
        PVRMetadataKey.PER_CHANNEL_TYPE,
        canonicalPerChannelTypes
      )
    );
  }
  if (canonicalMaxRange !== undefined && !wroteCanonicalMaxRange) {
    blocks.push(
      PVRProtocol.buildMetadataBlock(
        PVR_V3_FOURCC,
        PVRMetadataKey.MAX_RANGE,
        createRangeMetadataValue(canonicalMaxRange)
      )
    );
  }
  if (assetOrientationValue !== undefined && !wroteAssetOrientation) {
    blocks.push(
      PVRProtocol.buildMetadataBlock(
        PVR_V3_FOURCC,
        PVRMetadataKey.TEXTURE_ORIENTATION,
        assetOrientationValue
      )
    );
  }
  return blocks.length > 0 ? concatenateLevels(blocks) : undefined;
}
