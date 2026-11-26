import type { EncodeResult } from '../../../core/index';
import type { PVREncodeOptions } from './model';
import type { TextureAsset } from '../../../core/index';
import type { ValidatedAsset } from './asset-common';
import { CANONICAL_PVR_ORIENTATION, validateAndEncodeCompressedAssetMipChain } from './asset-common';
import { PVRChannelType, PVRColorSpace, PVRFlags, PVRPixelFormat, PVRProtocol } from '../../../core/index';
import {
  assertPVRLayoutMatchesOfficialCore,
  officialCoreSizesBlockPayloadExactly,
  rewritePVRWithOfficialCore,
} from '../../protocols/pvr-official-core';
import { getTextureFormatDescriptor } from '../../../core/index';
import { concatenateLevels } from './source-codec';
import { getHdrAssetPixelFormat, getPackedFloatChannelType, getPixelFormat, getSignedBcnPixelFormat, getSignedEacChannelType, getSignedEacPixelFormat, isPvrAstcFormat, isPvrAstcHdrFormat, isPvrBc6hFormat, isPvrPackedFloatFormat, isPvrRangeFormat, isPvrSignedBcnFormat, isPvrSignedEacFormat, isPvrtcFormat } from './policy';
import { getRangeAssetMaxRange } from './hdr-levels';
import { validateAndEncodeHdrAssetMipChain } from './asset-hdr';
import { validateFloatAssetMipChain, validateTyped16OrRgUintAssetMipChain, validateUint8AssetMipChain } from './asset-validation';

export async function encodePvrAsset(
  asset: TextureAsset,
  options: PVREncodeOptions = {}
): Promise<EncodeResult> {
  const format = options.format ?? 'RGBA8';
  if (
    !isPvrtcFormat(format) &&
    !isPvrAstcFormat(format) &&
    format !== 'BC1' &&
    format !== 'BC2' &&
    format !== 'BC3' &&
    format !== 'BC4' &&
    format !== 'BC5' &&
    format !== 'BC7' &&
    !isPvrBc6hFormat(format) &&
    !isPvrPackedFloatFormat(format) &&
    !isPvrRangeFormat(format) &&
    !isPvrSignedEacFormat(format) &&
    !isPvrSignedBcnFormat(format) &&
    format !== 'ETC1_RGB' &&
    format !== 'ETC2_RGB' &&
    format !== 'ETC2_RGBA' &&
    format !== 'ETC2_RGB_A1' &&
    format !== 'ETC2_R11' &&
    format !== 'ETC2_RG11' &&
    format !== 'A8' &&
    format !== 'R8' &&
    format !== 'RG8' &&
    format !== 'R16F' &&
    format !== 'R32F' &&
    format !== 'RG32F' &&
    format !== 'RGB16F' &&
    format !== 'RGB32F' &&
    format !== 'L8' &&
    format !== 'L16' &&
    format !== 'L32' &&
    format !== 'LA8' &&
    format !== 'AL8' &&
    format !== 'AL4' &&
    format !== 'RGB8' &&
    format !== 'RGBA8' &&
    format !== 'BGRA8' &&
    format !== 'RG16F' &&
    format !== 'RGBA16F' &&
    format !== 'RGBA32F' &&
    format !== 'R16_UINT' &&
    format !== 'R32_UINT' &&
    format !== 'RG16_UINT' &&
    format !== 'RG32_UINT' &&
    format !== 'R5G6B5' &&
    format !== 'RGBA4' &&
    format !== 'ARGB4' &&
    format !== 'R5G5B5A1' &&
    format !== 'A1R5G5B5'
  ) {
    throw new Error(`Unsupported PVR asset encode format: ${format}`);
  }
  if (options.generateMipmaps === true) {
    throw new Error('PVR asset encode cannot generate mipmaps from an explicit mip chain');
  }
  if (options.colorSpace !== undefined && options.colorSpace !== asset.colorSpace) {
    throw new Error(
      `PVR ${format} asset color space override mismatch: asset=${asset.colorSpace}, option=${options.colorSpace}`
    );
  }

  let validatedAsset: ValidatedAsset;
  if (
    (isPvrAstcHdrFormat(format) && asset.channelType === 'float') ||
    isPvrBc6hFormat(format) ||
    isPvrPackedFloatFormat(format) ||
    isPvrRangeFormat(format)
  ) {
    validatedAsset = await validateAndEncodeHdrAssetMipChain(
      asset,
      format,
      options.quality
    );
  } else if (
    isPvrSignedEacFormat(format) ||
    isPvrSignedBcnFormat(format) ||
    isPvrtcFormat(format) ||
    isPvrAstcFormat(format) ||
    format === 'ETC1_RGB' ||
    format === 'ETC2_RGB' ||
    format === 'ETC2_RGBA' ||
    format === 'ETC2_RGB_A1' ||
    format === 'ETC2_R11' ||
    format === 'ETC2_RG11' ||
    format === 'BC1' ||
    format === 'BC2' ||
    format === 'BC3' ||
    format === 'BC4' ||
    format === 'BC5' ||
    format === 'BC7'
  ) {
    validatedAsset = await validateAndEncodeCompressedAssetMipChain(
      asset,
      format,
      options.quality
    );
  } else if (format === 'L16' || format === 'L32' || format === 'R16_UINT' || format === 'R32_UINT' || format === 'RG16_UINT' || format === 'RG32_UINT') {
    validatedAsset = validateTyped16OrRgUintAssetMipChain(asset, format);
  } else if (format === 'R16F' || format === 'R32F' || format === 'RG16F' || format === 'RG32F' || format === 'RGB16F' || format === 'RGB32F' || format === 'RGBA16F' || format === 'RGBA32F') {
    validatedAsset = validateFloatAssetMipChain(asset, format);
  } else {
    validatedAsset = validateUint8AssetMipChain(asset, format);
  }

  let channelType: PVRChannelType;
  if (isPvrAstcHdrFormat(format) && asset.channelType === 'float') {
    channelType = PVRChannelType.FLOAT;
  } else if (format === 'BC6H_UFLOAT') {
    channelType = PVRChannelType.UFLOAT;
  } else if (format === 'BC6H_SFLOAT') {
    channelType = PVRChannelType.FLOAT;
  } else if (isPvrPackedFloatFormat(format)) {
    channelType = getPackedFloatChannelType(format);
  } else if (isPvrRangeFormat(format)) {
    channelType = PVRChannelType.UBYTE_NORM;
  } else if (isPvrSignedEacFormat(format)) {
    channelType = getSignedEacChannelType(format);
  } else if (isPvrSignedBcnFormat(format)) {
    channelType = PVRChannelType.SBYTE_NORM;
  } else if (format === 'ETC2_R11') {
    channelType = PVRChannelType.USHORT_NORM;
  } else if (format === 'ETC2_RG11') {
    channelType = PVRChannelType.UINT_NORM;
  } else if (format === 'L16') {
    channelType = PVRChannelType.USHORT_NORM;
  } else if (format === 'L32') {
    channelType = PVRChannelType.UINT_NORM;
  } else if (format === 'R16_UINT' || format === 'RG16_UINT') {
    channelType = PVRChannelType.USHORT;
  } else if (format === 'R32_UINT' || format === 'RG32_UINT') {
    channelType = PVRChannelType.UINT;
  } else if (format === 'R16F' || format === 'R32F' || format === 'RG16F' || format === 'RG32F' || format === 'RGB16F' || format === 'RGB32F' || format === 'RGBA16F' || format === 'RGBA32F') {
    channelType = PVRChannelType.FLOAT;
  } else {
    channelType = PVRChannelType.UBYTE_NORM;
  }

  const pixelFormat =
    isPvrSignedEacFormat(format)
      ? getSignedEacPixelFormat(format)
      : isPvrSignedBcnFormat(format)
        ? getSignedBcnPixelFormat(format)
        : (isPvrAstcHdrFormat(format) && asset.channelType === 'float') ||
          isPvrBc6hFormat(format) ||
          isPvrPackedFloatFormat(format) ||
          isPvrRangeFormat(format)
          ? getHdrAssetPixelFormat(format)
          : isPvrtcFormat(format) ||
            isPvrAstcFormat(format) ||
            format === 'ETC1_RGB' ||
            format === 'ETC2_RGB' ||
            format === 'ETC2_RGBA' ||
            format === 'ETC2_RGB_A1' ||
            format === 'ETC2_R11' ||
            format === 'ETC2_RG11' ||
            format === 'BC1' ||
            format === 'BC2' ||
            format === 'BC3' ||
            format === 'BC4' ||
            format === 'BC5' ||
            format === 'BC7'
            ? getPixelFormat(format)
            : format === 'R16F'
              ? PVRPixelFormat.R16F
              : format === 'R32F'
                ? PVRPixelFormat.R32F
                : format === 'R16_UINT'
                  ? PVRPixelFormat.R16F
                  : format === 'L32'
                    ? PVRPixelFormat.L32
                    : format === 'R32_UINT'
                      ? PVRPixelFormat.R32F
                      : format === 'RG16F' || format === 'RG16_UINT'
                        ? PVRPixelFormat.RG16F
                        : format === 'RG32F'
                          ? PVRPixelFormat.RG32F
                          : format === 'RGB16F'
                            ? PVRPixelFormat.RGB16F
                            : format === 'RGB32F'
                              ? PVRPixelFormat.RGB32F
                              : format === 'RG32_UINT'
                                ? PVRPixelFormat.RG32F
                                : format === 'RGBA16F'
                                  ? PVRPixelFormat.RGBA16F
                                  : format === 'RGBA32F'
                                    ? PVRPixelFormat.RGBA32F
                                    : format === 'A8'
                                      ? PVRPixelFormat.A8
                                      : format === 'R8'
                                        ? PVRPixelFormat.R8
                                        : format === 'RG8'
                                          ? PVRPixelFormat.RG8
                                          : format === 'L8'
                                            ? PVRPixelFormat.L8
                                            : format === 'L16'
                                              ? PVRPixelFormat.L16
                                              : format === 'LA8'
                                                ? PVRPixelFormat.LA8
                                                : format === 'AL8'
                                                  ? PVRPixelFormat.AL8
                                                  : format === 'AL4'
                                                    ? PVRPixelFormat.AL4
                                                    : format === 'RGB8'
                                                      ? PVRPixelFormat.RGB8
                                                      : format === 'R5G6B5'
                                                        ? PVRPixelFormat.R5G6B5
                                                        : format === 'RGBA4'
                                                          ? PVRPixelFormat.RGBA4
                                                          : format === 'ARGB4'
                                                            ? PVRPixelFormat.ARGB4
                                                            : format === 'R5G5B5A1'
                                                              ? PVRPixelFormat.R5G5B5A1
                                                              : format === 'A1R5G5B5'
                                                                ? PVRPixelFormat.A1R5G5B5
                                                                : format === 'BGRA8'
                                                                  ? PVRPixelFormat.BGRA8
                                                                  : PVRPixelFormat.RGBA8;
  const pvrFile = PVRProtocol.buildFile(
    validatedAsset.width,
    validatedAsset.height,
    pixelFormat,
    concatenateLevels(validatedAsset.payloads),
    {
      colorSpace:
        asset.colorSpace === 'srgb' ? PVRColorSpace.SRGB : PVRColorSpace.LINEAR_RGB,
      channelType,
      flags:
        (format === 'RGBA4' || format === 'ARGB4') &&
          asset.alphaMode === 'premultiplied'
          ? PVRFlags.PREMULTIPLIED_ALPHA
          : PVRFlags.NONE,
      depth: validatedAsset.depth,
      numSurfaces: validatedAsset.numSurfaces,
      numFaces: validatedAsset.numFaces,
      mipmapCount: validatedAsset.mipmapCount,
      metadata: validatedAsset.metadata,
    }
  );
  // The official reader/writer reproduces every project-built file it can size
  // byte for byte. Where the pinned SDK under-sizes an ASTC footprint, keep the
  // project serialization; the official header parser below still checks it
  // with exact block geometry.
  const block = getTextureFormatDescriptor(format)?.block;
  const officialCoreCanRewrite =
    !block ||
    officialCoreSizesBlockPayloadExactly(
      validatedAsset.width,
      validatedAsset.height,
      validatedAsset.depth,
      validatedAsset.mipmapCount,
      block
    );
  const officialPvrFile = officialCoreCanRewrite ? await rewritePVRWithOfficialCore(pvrFile) : pvrFile;
  const layout = PVRProtocol.inspect(officialPvrFile);
  const encodedOrientation = `S=${layout.orientation.x === 'left' ? 'l' : 'r'},T=${layout.orientation.y === 'up' ? 'u' : 'd'},R=${layout.orientation.z === 'out' ? 'o' : 'i'}`;
  if (encodedOrientation !== (asset.orientation ?? CANONICAL_PVR_ORIENTATION)) {
    throw new Error(
      `PVR ${format} asset metadata orientation mismatch: asset=${asset.orientation ?? CANONICAL_PVR_ORIENTATION}, metadata=${encodedOrientation}`
    );
  }
  if (layout.perChannelTypes.effectiveChannelType !== channelType) {
    throw new Error(
      `PVR ${format} asset metadata channel type mismatch: expected=${channelType}, metadata=${layout.perChannelTypes.effectiveChannelType}`
    );
  }
  if (
    isPvrRangeFormat(format) &&
    layout.maxRange.value !== getRangeAssetMaxRange(asset, format)
  ) {
    throw new Error(
      `PVR ${format} asset max-range metadata mismatch: expected=${getRangeAssetMaxRange(asset, format)}, metadata=${String(layout.maxRange.value)}`
    );
  }
  await assertPVRLayoutMatchesOfficialCore(officialPvrFile, layout);

  return {
    data: officialPvrFile,
    width: validatedAsset.width,
    height: validatedAsset.height,
    format: `PVR (${format})`,
  };
}
