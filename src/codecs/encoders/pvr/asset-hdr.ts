import type { CompressOptions } from '../../../core/index';
import type { PVRHdrAssetFormat } from './policy';
import type { SourceImageData } from '../../../core/index';
import type { TextureAsset } from '../../../core/index';
import type { ValidatedAsset } from './asset-common';
import { PVR_BC6H_SFLOAT_ENCODE_FORMATS, PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS, PVR_RANGE_SOURCE_ENCODE_FORMATS } from '../../../core/index';
import { buildAssetMetadata } from './asset-common';
import { createAstcHdrBaseLevel, createBc6hBaseLevel, createPackedFloatBaseLevel, createRangeBaseLevel, encodeBc6hLevel, getAstcHdrQuality, getRangeAssetMaxRange } from './hdr-levels';
import { encodePVRAstcHdrLevel } from '../../codecs/pvr-astc-hdr-codec';
import { encodePVRB10G11R11Level, encodePVRRGB9E5Level } from '../../codecs/pvr-packed-float-codec';
import { encodePVRRGBDLevel, encodePVRRGBMLevel } from '../../codecs/pvr-range-codec';
import { getPackedFloatPerChannelTypes, isPvrAstcHdrFormat, isPvrPackedFloatFormat, isPvrRangeFormat } from './policy';
import { getRangePerChannelTypes } from './asset-validation';

export async function validateAndEncodeHdrAssetMipChain(
  asset: TextureAsset,
  format: PVRHdrAssetFormat,
  quality?: CompressOptions['quality']
): Promise<ValidatedAsset> {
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
  const expectedChannelType =
    isPvrAstcHdrFormat(format) ||
      isPvrPackedFloatFormat(format) ||
      isPvrRangeFormat(format) ||
      format === PVR_BC6H_SFLOAT_ENCODE_FORMATS[0]
      ? 'float'
      : 'ufloat';
  if (asset.channelType !== expectedChannelType) {
    throw new Error(
      `PVR ${format} asset encode requires ${expectedChannelType} channel semantics, got ${asset.channelType}`
    );
  }
  if (asset.colorSpace !== 'linear') {
    throw new Error(
      `PVR ${format} asset encode requires linear color space, got ${asset.colorSpace}`
    );
  }
  if (
    isPvrAstcHdrFormat(format)
      ? asset.alphaMode !== 'straight' && asset.alphaMode !== 'opaque'
      : asset.alphaMode !== 'opaque'
  ) {
    throw new Error(
      `PVR ${format} asset encode requires ${isPvrAstcHdrFormat(format) ? 'straight or opaque' : 'opaque'} alpha, got ${asset.alphaMode}`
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
  const maximumMipCount =
    Math.floor(Math.log2(Math.max(baseWidth, baseHeight))) + 1;
  if (asset.sourceMipLevelCount > maximumMipCount) {
    throw new Error(
      `PVR ${format} asset mip count ${asset.sourceMipLevelCount} exceeds full chain length ${maximumMipCount}`
    );
  }

  const maxRange = isPvrRangeFormat(format)
    ? getRangeAssetMaxRange(asset, format)
    : undefined;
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
        if (level.pixelFormat !== 'rgba32f' || !(level.data instanceof Float32Array)) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires rgba32f Float32Array pixels`
          );
        }
        const source: SourceImageData = {
          width: level.width,
          height: level.height,
          pixelFormat: 'rgba32f',
          dynamicRange: 'hdr',
          colorSpace: 'linear',
          data: level.data,
        };
        const logicalLevel = isPvrPackedFloatFormat(format)
          ? createPackedFloatBaseLevel(source, format)
          : isPvrRangeFormat(format)
            ? createRangeBaseLevel(source, format, maxRange!)
            : isPvrAstcHdrFormat(format)
              ? createAstcHdrBaseLevel(source)
              : createBc6hBaseLevel(source, format);
        for (let offset = 3; offset < level.data.length; offset += 4) {
          if (level.data[offset] === 1) continue;
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires alpha=1, got ${level.data[offset]} at texel=${Math.floor(offset / 4)}`
          );
        }
        let encodedPayload: Uint8Array;
        if (isPvrAstcHdrFormat(format)) {
          encodedPayload = await encodePVRAstcHdrLevel(
            logicalLevel.data,
            logicalLevel.width,
            logicalLevel.height,
            getAstcHdrQuality(quality)
          );
        } else if (isPvrPackedFloatFormat(format)) {
          encodedPayload =
            format === PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS[1]
              ? encodePVRRGB9E5Level(logicalLevel.data, logicalLevel.width, logicalLevel.height)
              : encodePVRB10G11R11Level(
                logicalLevel.data,
                logicalLevel.width,
                logicalLevel.height
              );
        } else if (isPvrRangeFormat(format)) {
          encodedPayload =
            format === PVR_RANGE_SOURCE_ENCODE_FORMATS[0]
              ? encodePVRRGBMLevel(
                logicalLevel.data,
                logicalLevel.width,
                logicalLevel.height,
                maxRange!
              )
              : encodePVRRGBDLevel(
                logicalLevel.data,
                logicalLevel.width,
                logicalLevel.height,
                maxRange!
              );
        } else {
          encodedPayload = await encodeBc6hLevel(logicalLevel, format);
        }
        payloads.push(encodedPayload);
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
    metadata: isPvrPackedFloatFormat(format)
      ? buildAssetMetadata(
        asset.rawMetadata,
        getPackedFloatPerChannelTypes(format),
        undefined,
        asset.orientation
      )
      : isPvrRangeFormat(format)
        ? buildAssetMetadata(
          asset.rawMetadata,
          getRangePerChannelTypes(),
          maxRange,
          asset.orientation
        )
        : buildAssetMetadata(asset.rawMetadata, undefined, undefined, asset.orientation),
    payloads,
  };
}
