import type { PVRUint8AssetFormat, ValidatedAsset } from './asset-common';
import type { TextureAsset, TextureLevel } from '../../../core/index';
import { MAX_FINITE_FLOAT16 } from './policy';
import { PVRChannelType } from '../../../core/index';
import { assertTextureDimensions } from '../../../core/index';
import { buildAssetMetadata, packUint8AssetLevel } from './asset-common';
import { packL16AssetLevel, packL32AssetLevel, packR16UintAssetLevel, packR32UintAssetLevel, packRg16UintAssetLevel, packRg32UintAssetLevel } from './integer-levels';
import { packR16fAssetLevel, packR32fAssetLevel, packRg16fAssetLevel, packRg32fAssetLevel, packRgb16fLevel, packRgb32fLevel, packRgba16fLevel, packRgba32fLevel } from './float-levels';

export function validateUint8AssetMipChain(
  asset: TextureAsset,
  format: PVRUint8AssetFormat
): ValidatedAsset {
  if (
    asset.dimension !== '2d' &&
    asset.dimension !== 'cube' &&
    asset.dimension !== '2d-array' &&
    asset.dimension !== 'cube-array' &&
    asset.dimension !== '3d'
  ) {
    throw new Error(
      `PVR ${format} asset encode supports only 2D, cubemap, array, or 3D textures, got ${asset.dimension}`
    );
  }
  if (asset.completeness !== 'complete') {
    throw new Error(
      `PVR ${format} asset encode requires a complete mip chain, got ${asset.completeness}`
    );
  }
  if (asset.channelType !== 'unorm') {
    throw new Error(
      `PVR ${format} asset encode requires unorm channel semantics, got ${asset.channelType}`
    );
  }
  if (
    ((format === 'A8' ||
      format === 'R8' ||
      format === 'RG8' ||
      format === 'L8' ||
      format === 'AL4' ||
      format === 'R5G6B5' ||
      format === 'RGBA4' ||
      format === 'ARGB4' ||
      format === 'R5G5B5A1' ||
      format === 'A1R5G5B5') &&
      asset.colorSpace !== 'linear') ||
    (format !== 'A8' &&
      format !== 'R8' &&
      format !== 'RG8' &&
      format !== 'L8' &&
      format !== 'AL4' &&
      format !== 'R5G6B5' &&
      format !== 'RGBA4' &&
      format !== 'ARGB4' &&
      format !== 'R5G5B5A1' &&
      format !== 'A1R5G5B5' &&
      asset.colorSpace !== 'linear' &&
      asset.colorSpace !== 'srgb')
  ) {
    throw new Error(
      `PVR ${format} asset encode requires ${format === 'A8' || format === 'R8' || format === 'RG8' || format === 'L8' || format === 'AL4' || format === 'R5G6B5' || format === 'RGBA4' || format === 'ARGB4' || format === 'R5G5B5A1' || format === 'A1R5G5B5' ? 'linear' : 'linear or srgb'} color space, got ${asset.colorSpace}`
    );
  }
  if (format === 'A8' && asset.pixelFormat !== 'A8') {
    throw new Error(
      `PVR A8 asset encode requires an A8 source asset to avoid dropping logical RGB channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'R8' && asset.pixelFormat !== 'R8') {
    throw new Error(
      `PVR R8 asset encode requires an R8 source asset to avoid dropping logical G/B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RG8' && asset.pixelFormat !== 'RG8') {
    throw new Error(
      `PVR RG8 asset encode requires an RG8 source asset to avoid dropping logical B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'L8' && asset.pixelFormat !== 'L8') {
    throw new Error(
      `PVR L8 asset encode requires an L8 source asset to avoid collapsing distinct RGB channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'LA8' && asset.pixelFormat !== 'LA8') {
    throw new Error(
      `PVR LA8 asset encode requires an LA8 source asset to avoid collapsing distinct RGB channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'AL8' && asset.pixelFormat !== 'AL8') {
    throw new Error(
      `PVR AL8 asset encode requires an AL8 source asset to preserve alpha-first channel order, got ${asset.pixelFormat}`
    );
  }
  if (format === 'AL4' && asset.pixelFormat !== 'AL4') {
    throw new Error(
      `PVR AL4 asset encode requires an AL4 source asset to preserve alpha-first A4L4 semantics, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RGB8' && asset.pixelFormat !== 'RGB8') {
    throw new Error(
      `PVR RGB8 asset encode requires an RGB8 source asset to avoid dropping alpha, got ${asset.pixelFormat}`
    );
  }
  if (format === 'R5G6B5' && asset.pixelFormat !== 'R5G6B5') {
    throw new Error(
      `PVR R5G6B5 asset encode requires an R5G6B5 source asset to avoid dropping alpha, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RGBA4' && asset.pixelFormat !== 'RGBA4') {
    throw new Error(
      `PVR RGBA4 asset encode requires an RGBA4 source asset, got ${asset.pixelFormat}`
    );
  }
  if (format === 'ARGB4' && asset.pixelFormat !== 'ARGB4') {
    throw new Error(
      `PVR ARGB4 asset encode requires an ARGB4 source asset, got ${asset.pixelFormat}`
    );
  }
  if (format === 'R5G5B5A1' && asset.pixelFormat !== 'R5G5B5A1') {
    throw new Error(
      `PVR R5G5B5A1 asset encode requires an R5G5B5A1 source asset, got ${asset.pixelFormat}`
    );
  }
  if (format === 'A1R5G5B5' && asset.pixelFormat !== 'A1R5G5B5') {
    throw new Error(
      `PVR A1R5G5B5 asset encode requires an A1R5G5B5 source asset, got ${asset.pixelFormat}`
    );
  }
  if ((format === 'R8' || format === 'RG8' || format === 'L8' || format === 'RGB8' || format === 'R5G6B5') && asset.alphaMode !== 'opaque') {
    throw new Error(
      `PVR ${format} asset encode requires opaque alpha semantics to avoid dropping alpha, got ${asset.alphaMode}`
    );
  }
  const isPremultipliedPacked4 =
    (format === 'RGBA4' || format === 'ARGB4') && asset.alphaMode === 'premultiplied';
  if (
    asset.alphaMode !== 'straight' &&
    asset.alphaMode !== 'opaque' &&
    !isPremultipliedPacked4
  ) {
    throw new Error(
      `PVR ${format} asset encode supports only straight or opaque alpha${format === 'RGBA4' || format === 'ARGB4' ? `, or premultiplied alpha for ${format} assets` : ''}, got ${asset.alphaMode}`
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
  const baseDepth = firstLevels[0].depth;
  if ((asset.dimension === '3d' && baseDepth < 2) || (asset.dimension !== '3d' && baseDepth !== 1)) {
    throw new Error(
      `PVR ${format} ${asset.dimension} asset requires base depth ${asset.dimension === '3d' ? 'of at least 2' : '1'}, got ${baseDepth}`
    );
  }
  const maximumMipCount =
    Math.floor(Math.log2(Math.max(baseWidth, baseHeight, baseDepth))) + 1;
  if (asset.sourceMipLevelCount > maximumMipCount) {
    throw new Error(
      `PVR ${format} asset mip count ${asset.sourceMipLevelCount} exceeds full chain length ${maximumMipCount}`
    );
  }

  const payloads: Uint8Array[] = [];
  for (let mipLevel = 0; mipLevel < asset.sourceMipLevelCount; mipLevel += 1) {
    const expectedWidth = Math.max(1, Math.floor(baseWidth / 2 ** mipLevel));
    const expectedHeight = Math.max(1, Math.floor(baseHeight / 2 ** mipLevel));
    const expectedDepth = Math.max(1, Math.floor(baseDepth / 2 ** mipLevel));
    for (let layerIndex = 0; layerIndex < asset.layers.length; layerIndex += 1) {
      const faces = asset.layers[layerIndex].faces;
      for (let faceIndex = 0; faceIndex < faces.length; faceIndex += 1) {
        const level: TextureLevel = faces[faceIndex].levels[mipLevel];
        if (
          level.level !== mipLevel ||
          level.width !== expectedWidth ||
          level.height !== expectedHeight ||
          level.depth !== expectedDepth
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} topology mismatch: expected level=${mipLevel} ${expectedWidth}x${expectedHeight}x${expectedDepth}, got level=${level.level} ${level.width}x${level.height}x${level.depth}`
          );
        }
        if (level.pixelFormat !== 'rgba8' || !(level.data instanceof Uint8Array)) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires rgba8 Uint8Array pixels`
          );
        }
        const { decodedBytes } = assertTextureDimensions(
          level.width,
          level.height,
          level.depth,
          4,
          `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel}`
        );
        if (level.data.byteLength !== decodedBytes) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} byte length mismatch: expected=${decodedBytes}, got=${level.data.byteLength}`
          );
        }
        if (isPremultipliedPacked4) {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            const alpha = level.data[offset + 3];
            if (
              level.data[offset] > alpha ||
              level.data[offset + 1] > alpha ||
              level.data[offset + 2] > alpha
            ) {
              throw new Error(
                `PVR ${format} premultiplied asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} RGB=${level.data[offset]}/${level.data[offset + 1]}/${level.data[offset + 2]} exceeds alpha=${alpha} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (asset.alphaMode === 'opaque') {
          for (let offset = 3; offset < level.data.length; offset += 4) {
            if (level.data[offset] !== 255) {
              throw new Error(
                `PVR ${format} opaque asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains alpha=${level.data[offset]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'A8') {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (
              level.data[offset] !== 0 ||
              level.data[offset + 1] !== 0 ||
              level.data[offset + 2] !== 0
            ) {
              throw new Error(
                `PVR A8 asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-zero RGB at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'R8') {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (
              level.data[offset + 1] !== 0 ||
              level.data[offset + 2] !== 0 ||
              level.data[offset + 3] !== 255
            ) {
              throw new Error(
                `PVR R8 asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires logical G=0, B=0, and opaque alpha, got ${level.data[offset]}/${level.data[offset + 1]}/${level.data[offset + 2]}/${level.data[offset + 3]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'RG8') {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (level.data[offset + 2] !== 0 || level.data[offset + 3] !== 255) {
              throw new Error(
                `PVR RG8 asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires logical B=0 and opaque alpha, got ${level.data[offset]}/${level.data[offset + 1]}/${level.data[offset + 2]}/${level.data[offset + 3]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'LA8' || format === 'AL8' || format === 'AL4') {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (
              level.data[offset] !== level.data[offset + 1] ||
              level.data[offset] !== level.data[offset + 2]
            ) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires equal logical RGB luminance channels, got ${level.data[offset]}/${level.data[offset + 1]}/${level.data[offset + 2]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'L8') {
          for (let offset = 0; offset < level.data.length; offset += 4) {
            if (
              level.data[offset] !== level.data[offset + 1] ||
              level.data[offset] !== level.data[offset + 2] ||
              level.data[offset + 3] !== 255
            ) {
              throw new Error(
                `PVR L8 asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires equal logical RGB luminance channels and opaque alpha, got ${level.data[offset]}/${level.data[offset + 1]}/${level.data[offset + 2]}/${level.data[offset + 3]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'RGB8' || format === 'R5G6B5') {
          for (let offset = 3; offset < level.data.length; offset += 4) {
            if (level.data[offset] !== 255) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-opaque alpha=${level.data[offset]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        if (format === 'R5G5B5A1' || format === 'A1R5G5B5') {
          for (let offset = 3; offset < level.data.length; offset += 4) {
            if (level.data[offset] !== 0 && level.data[offset] !== 255) {
              throw new Error(
                `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires binary alpha=0 or 255, got ${level.data[offset]} at texel=${Math.floor(offset / 4)}`
              );
            }
          }
        }
        payloads.push(packUint8AssetLevel(level.data, format));
      }
    }
  }

  return {
    width: baseWidth,
    height: baseHeight,
    depth: baseDepth,
    mipmapCount: asset.sourceMipLevelCount,
    numSurfaces: asset.layers.length,
    numFaces,
    metadata: buildAssetMetadata(asset.rawMetadata, undefined, undefined, asset.orientation),
    payloads,
  };
}

export function validateTyped16OrRgUintAssetMipChain(
  asset: TextureAsset,
  format: 'L16' | 'L32' | 'R16_UINT' | 'R32_UINT' | 'RG16_UINT' | 'RG32_UINT'
): ValidatedAsset {
  if (
    asset.dimension !== '2d' &&
    asset.dimension !== 'cube' &&
    asset.dimension !== '2d-array' &&
    asset.dimension !== 'cube-array' &&
    asset.dimension !== '3d'
  ) {
    throw new Error(
      `PVR ${format} asset encode supports only 2D, cubemap, array, or 3D textures, got ${asset.dimension}`
    );
  }
  if (asset.completeness !== 'complete') {
    throw new Error(
      `PVR ${format} asset encode requires a complete mip chain, got ${asset.completeness}`
    );
  }
  if (asset.pixelFormat !== format) {
    throw new Error(
      format === 'L16' || format === 'L32'
        ? `PVR ${format} asset encode requires an ${format} source asset, got ${asset.pixelFormat}`
        : format === 'R16_UINT' || format === 'R32_UINT'
          ? `PVR ${format} asset encode requires an ${format} source asset to avoid dropping logical G/B/A channels, got ${asset.pixelFormat}`
          : `PVR ${format} asset encode requires an ${format} source asset to avoid dropping logical B/A channels, got ${asset.pixelFormat}`
    );
  }
  const requiredChannelType = format === 'L16' || format === 'L32' ? 'unorm' : 'uint';
  if (asset.channelType !== requiredChannelType) {
    throw new Error(
      `PVR ${format} asset encode requires ${requiredChannelType} channel semantics, got ${asset.channelType}`
    );
  }
  if (asset.colorSpace !== 'linear') {
    throw new Error(
      `PVR ${format} asset encode requires linear color space, got ${asset.colorSpace}`
    );
  }
  if (asset.alphaMode !== 'opaque') {
    throw new Error(
      `PVR ${format} asset encode requires opaque alpha semantics, got ${asset.alphaMode}`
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
  const baseDepth = firstLevels[0].depth;
  if ((asset.dimension === '3d' && baseDepth < 2) || (asset.dimension !== '3d' && baseDepth !== 1)) {
    throw new Error(
      `PVR ${format} ${asset.dimension} asset requires base depth ${asset.dimension === '3d' ? 'of at least 2' : '1'}, got ${baseDepth}`
    );
  }
  const maximumMipCount =
    Math.floor(Math.log2(Math.max(baseWidth, baseHeight, baseDepth))) + 1;
  if (asset.sourceMipLevelCount > maximumMipCount) {
    throw new Error(
      `PVR ${format} asset mip count ${asset.sourceMipLevelCount} exceeds full chain length ${maximumMipCount}`
    );
  }

  const payloads: Uint8Array[] = [];
  for (let mipLevel = 0; mipLevel < asset.sourceMipLevelCount; mipLevel += 1) {
    const expectedWidth = Math.max(1, Math.floor(baseWidth / 2 ** mipLevel));
    const expectedHeight = Math.max(1, Math.floor(baseHeight / 2 ** mipLevel));
    const expectedDepth = Math.max(1, Math.floor(baseDepth / 2 ** mipLevel));
    for (let layerIndex = 0; layerIndex < asset.layers.length; layerIndex += 1) {
      const faces = asset.layers[layerIndex].faces;
      for (let faceIndex = 0; faceIndex < faces.length; faceIndex += 1) {
        const level = faces[faceIndex].levels[mipLevel];
        if (
          level.level !== mipLevel ||
          level.width !== expectedWidth ||
          level.height !== expectedHeight ||
          level.depth !== expectedDepth
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} topology mismatch: expected level=${mipLevel} ${expectedWidth}x${expectedHeight}x${expectedDepth}, got level=${level.level} ${level.width}x${level.height}x${level.depth}`
          );
        }
        const is16Bit = format === 'L16' || format === 'R16_UINT' || format === 'RG16_UINT';
        if (
          (is16Bit &&
            (level.pixelFormat !== 'rgba16' || !(level.data instanceof Uint16Array))) ||
          (!is16Bit &&
            (level.pixelFormat !== 'rgba32u' || !(level.data instanceof Uint32Array)))
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires ${is16Bit ? 'rgba16 Uint16Array' : 'rgba32u Uint32Array'} pixels`
          );
        }
        const pixels = level.data as Uint16Array | Uint32Array;
        const bytesPerElement = is16Bit
          ? Uint16Array.BYTES_PER_ELEMENT
          : Uint32Array.BYTES_PER_ELEMENT;
        const maximumAlpha = is16Bit ? 0xffff : 0xffffffff;
        const { decodedBytes } = assertTextureDimensions(
          level.width,
          level.height,
          level.depth,
          4 * bytesPerElement,
          `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel}`
        );
        if (pixels.byteLength !== decodedBytes) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} byte length mismatch: expected=${decodedBytes}, got=${pixels.byteLength}`
          );
        }
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (
            format === 'L16' || format === 'L32'
              ? pixels[offset] !== pixels[offset + 1] ||
              pixels[offset] !== pixels[offset + 2] ||
              pixels[offset + 3] !== maximumAlpha
              : format === 'R16_UINT' || format === 'R32_UINT'
                ? pixels[offset + 1] !== 0 ||
                pixels[offset + 2] !== 0 ||
                pixels[offset + 3] !== maximumAlpha
                : pixels[offset + 2] !== 0 || pixels[offset + 3] !== maximumAlpha
          ) {
            throw new Error(
              format === 'L16' || format === 'L32'
                ? `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires R=G=B and A=${maximumAlpha} at texel=${Math.floor(offset / 4)}, got ${pixels[offset]}/${pixels[offset + 1]}/${pixels[offset + 2]}/${pixels[offset + 3]}`
                : format === 'R16_UINT' || format === 'R32_UINT'
                  ? `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires G=0/B=0/A=${maximumAlpha} at texel=${Math.floor(offset / 4)}, got G=${pixels[offset + 1]}/B=${pixels[offset + 2]}/A=${pixels[offset + 3]}`
                  : `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires B=0/A=${maximumAlpha} at texel=${Math.floor(offset / 4)}, got B=${pixels[offset + 2]}/A=${pixels[offset + 3]}`
            );
          }
        }
        payloads.push(
          format === 'L16'
            ? packL16AssetLevel({
              width: level.width,
              height: level.height,
              depth: level.depth,
              data: pixels as Uint16Array,
            })
            : format === 'L32'
              ? packL32AssetLevel({
                width: level.width,
                height: level.height,
                depth: level.depth,
                data: pixels as Uint32Array,
              })
              : format === 'R16_UINT'
                ? packR16UintAssetLevel({
                  width: level.width,
                  height: level.height,
                  depth: level.depth,
                  data: pixels as Uint16Array,
                })
                : format === 'R32_UINT'
                  ? packR32UintAssetLevel({
                    width: level.width,
                    height: level.height,
                    depth: level.depth,
                    data: pixels as Uint32Array,
                  })
                  : pixels instanceof Uint16Array
                    ? packRg16UintAssetLevel({
                      width: level.width,
                      height: level.height,
                      depth: level.depth,
                      data: pixels,
                    })
                    : packRg32UintAssetLevel({
                      width: level.width,
                      height: level.height,
                      depth: level.depth,
                      data: pixels,
                    })
        );
      }
    }
  }

  return {
    width: baseWidth,
    height: baseHeight,
    depth: baseDepth,
    mipmapCount: asset.sourceMipLevelCount,
    numSurfaces: asset.layers.length,
    numFaces,
    metadata: buildAssetMetadata(asset.rawMetadata, undefined, undefined, asset.orientation),
    payloads,
  };
}

export function validateFloatAssetMipChain(
  asset: TextureAsset,
  format: 'R16F' | 'R32F' | 'RG16F' | 'RG32F' | 'RGB16F' | 'RGB32F' | 'RGBA16F' | 'RGBA32F'
): ValidatedAsset {
  if (
    asset.dimension !== '2d' &&
    asset.dimension !== 'cube' &&
    asset.dimension !== '2d-array' &&
    asset.dimension !== 'cube-array' &&
    asset.dimension !== '3d'
  ) {
    throw new Error(
      `PVR ${format} asset encode supports only 2D, cubemap, array, or 3D textures, got ${asset.dimension}`
    );
  }
  if (asset.completeness !== 'complete') {
    throw new Error(
      `PVR ${format} asset encode requires a complete mip chain, got ${asset.completeness}`
    );
  }
  if (asset.channelType !== 'float') {
    throw new Error(
      `PVR ${format} asset encode requires float channel semantics, got ${asset.channelType}`
    );
  }
  if (asset.colorSpace !== 'linear') {
    throw new Error(
      `PVR ${format} asset encode requires linear color space, got ${asset.colorSpace}`
    );
  }
  if (format === 'RG16F' && asset.pixelFormat !== 'RG16F') {
    throw new Error(
      `PVR RG16F asset encode requires an RG16F source asset to avoid dropping logical B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RG32F' && asset.pixelFormat !== 'RG32F') {
    throw new Error(
      `PVR RG32F asset encode requires an RG32F source asset to avoid dropping logical B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RGB16F' && asset.pixelFormat !== 'RGB16F') {
    throw new Error(
      `PVR RGB16F asset encode requires an RGB16F source asset to avoid dropping logical alpha, got ${asset.pixelFormat}`
    );
  }
  if (format === 'RGB32F' && asset.pixelFormat !== 'RGB32F') {
    throw new Error(
      `PVR RGB32F asset encode requires an RGB32F source asset to avoid dropping logical alpha, got ${asset.pixelFormat}`
    );
  }
  if (format === 'R16F' && asset.pixelFormat !== 'R16F') {
    throw new Error(
      `PVR R16F asset encode requires an R16F source asset to avoid dropping logical G/B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (format === 'R32F' && asset.pixelFormat !== 'R32F') {
    throw new Error(
      `PVR R32F asset encode requires an R32F source asset to avoid dropping logical G/B/A channels, got ${asset.pixelFormat}`
    );
  }
  if (
    (format === 'R16F' ||
      format === 'R32F' ||
      format === 'RG16F' ||
      format === 'RG32F' ||
      format === 'RGB16F' ||
      format === 'RGB32F') &&
    asset.alphaMode !== 'opaque'
  ) {
    throw new Error(
      `PVR ${format} asset encode requires opaque alpha semantics to avoid dropping alpha, got ${asset.alphaMode}`
    );
  }
  if (asset.alphaMode !== 'straight' && asset.alphaMode !== 'opaque') {
    throw new Error(
      `PVR ${format} asset encode supports only straight or opaque alpha, got ${asset.alphaMode}`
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
  const baseDepth = firstLevels[0].depth;
  if ((asset.dimension === '3d' && baseDepth < 2) || (asset.dimension !== '3d' && baseDepth !== 1)) {
    throw new Error(
      `PVR ${format} ${asset.dimension} asset requires base depth ${asset.dimension === '3d' ? 'of at least 2' : '1'}, got ${baseDepth}`
    );
  }
  const maximumMipCount =
    Math.floor(Math.log2(Math.max(baseWidth, baseHeight, baseDepth))) + 1;
  if (asset.sourceMipLevelCount > maximumMipCount) {
    throw new Error(
      `PVR ${format} asset mip count ${asset.sourceMipLevelCount} exceeds full chain length ${maximumMipCount}`
    );
  }

  const payloads: Uint8Array[] = [];
  for (let mipLevel = 0; mipLevel < asset.sourceMipLevelCount; mipLevel += 1) {
    const expectedWidth = Math.max(1, Math.floor(baseWidth / 2 ** mipLevel));
    const expectedHeight = Math.max(1, Math.floor(baseHeight / 2 ** mipLevel));
    const expectedDepth = Math.max(1, Math.floor(baseDepth / 2 ** mipLevel));
    for (let layerIndex = 0; layerIndex < asset.layers.length; layerIndex += 1) {
      const faces = asset.layers[layerIndex].faces;
      for (let faceIndex = 0; faceIndex < faces.length; faceIndex += 1) {
        const level: TextureLevel = faces[faceIndex].levels[mipLevel];
        if (
          level.level !== mipLevel ||
          level.width !== expectedWidth ||
          level.height !== expectedHeight ||
          level.depth !== expectedDepth
        ) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} topology mismatch: expected level=${mipLevel} ${expectedWidth}x${expectedHeight}x${expectedDepth}, got level=${level.level} ${level.width}x${level.height}x${level.depth}`
          );
        }
        if (level.pixelFormat !== 'rgba32f' || !(level.data instanceof Float32Array)) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} requires rgba32f Float32Array pixels`
          );
        }
        const { decodedBytes } = assertTextureDimensions(
          level.width,
          level.height,
          level.depth,
          4 * Float32Array.BYTES_PER_ELEMENT,
          `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel}`
        );
        if (level.data.byteLength !== decodedBytes) {
          throw new Error(
            `PVR ${format} asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} byte length mismatch: expected=${decodedBytes}, got=${level.data.byteLength}`
          );
        }
        for (let offset = 0; offset < level.data.length; offset += 1) {
          const value = level.data[offset];
          const texel = Math.floor(offset / 4);
          const channel = offset % 4;
          if (!Number.isFinite(value)) {
            throw new Error(
              `PVR ${format} asset sample must be finite at layer=${layerIndex}, face=${faceIndex}, mip=${mipLevel}, texel=${texel}, channel=${channel}: ${value}`
            );
          }
          if (
            format !== 'R32F' &&
            format !== 'RG32F' &&
            format !== 'RGB32F' &&
            format !== 'RGBA32F' &&
            Math.abs(value) > MAX_FINITE_FLOAT16
          ) {
            throw new Error(
              `PVR ${format} asset sample exceeds finite float16 range at layer=${layerIndex}, face=${faceIndex}, mip=${mipLevel}, texel=${texel}, channel=${channel}: ${value}`
            );
          }
          if (format === 'RG16F' && channel === 2 && value !== 0) {
            throw new Error(
              `PVR RG16F asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-zero B=${value} at texel=${texel}`
            );
          }
          if (format === 'RG32F' && channel === 2 && value !== 0) {
            throw new Error(
              `PVR RG32F asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-zero B=${value} at texel=${texel}`
            );
          }
          if (format === 'R16F' && (channel === 1 || channel === 2) && value !== 0) {
            throw new Error(
              `PVR R16F asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-zero ${channel === 1 ? 'G' : 'B'}=${value} at texel=${texel}`
            );
          }
          if (format === 'R32F' && (channel === 1 || channel === 2) && value !== 0) {
            throw new Error(
              `PVR R32F asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains non-zero ${channel === 1 ? 'G' : 'B'}=${value} at texel=${texel}`
            );
          }
          if (channel === 3 && (value < 0 || value > 1)) {
            throw new Error(
              `PVR ${format} asset alpha must be within 0..1 at layer=${layerIndex}, face=${faceIndex}, mip=${mipLevel}, texel=${texel}: ${value}`
            );
          }
          if (channel === 3 && asset.alphaMode === 'opaque' && value !== 1) {
            throw new Error(
              `PVR ${format} opaque asset layer ${layerIndex} face ${faceIndex} mip ${mipLevel} contains alpha=${value} at texel=${texel}`
            );
          }
        }
        const floatLevel = {
          width: level.width,
          height: level.height,
          depth: level.depth,
          data: level.data,
        };
        payloads.push(
          format === 'R16F'
            ? packR16fAssetLevel(floatLevel)
            : format === 'R32F'
              ? packR32fAssetLevel(floatLevel)
              : format === 'RG16F'
                ? packRg16fAssetLevel(floatLevel)
                : format === 'RG32F'
                  ? packRg32fAssetLevel(floatLevel)
                  : format === 'RGB16F'
                    ? packRgb16fLevel(floatLevel)
                    : format === 'RGB32F'
                      ? packRgb32fLevel(floatLevel)
                      : format === 'RGBA16F'
                        ? packRgba16fLevel(floatLevel)
                        : packRgba32fLevel(floatLevel)
        );
      }
    }
  }

  return {
    width: baseWidth,
    height: baseHeight,
    depth: baseDepth,
    mipmapCount: asset.sourceMipLevelCount,
    numSurfaces: asset.layers.length,
    numFaces,
    metadata: buildAssetMetadata(asset.rawMetadata, undefined, undefined, asset.orientation),
    payloads,
  };
}

export function getRangePerChannelTypes(): Uint8Array {
  return Uint8Array.of(
    PVRChannelType.UBYTE_NORM,
    PVRChannelType.UBYTE_NORM,
    PVRChannelType.UBYTE_NORM,
    PVRChannelType.UBYTE_NORM
  );
}

export function createRangeMetadataValue(maxRange: number): Uint8Array {
  const data = new Uint8Array(Float32Array.BYTES_PER_ELEMENT);
  new DataView(data.buffer).setFloat32(0, maxRange, true);
  return data;
}

export function buildRangeMetadata(maxRange: number): Uint8Array {
  return buildAssetMetadata(new Map(), getRangePerChannelTypes(), maxRange)!;
}
