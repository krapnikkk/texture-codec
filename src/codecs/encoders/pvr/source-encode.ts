import type { EncodeResult } from '../../../core/index';
import type { PVREncodeOptions } from './model';
import type { SourceImageData } from '../../../core/index';
import { PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS, PVR_BC6H_SFLOAT_ENCODE_FORMATS, PVR_BC6H_UFLOAT_ENCODE_FORMATS, PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS, PVR_RANGE_SOURCE_ENCODE_FORMATS, PVR_RAW_SOURCE_ENCODE_FORMATS, PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS, PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS } from '../../../core/index';
import { PVR_V3_FOURCC, PVRChannelType, PVRColorSpace, PVRMetadataKey, PVRPixelFormat, PVRProtocol } from '../../../core/index';
import { assertPVRLayoutMatchesOfficialCore } from '../../protocols/pvr-official-core';
import { buildRangeMetadata } from './asset-validation';
import { concatenateLevels } from './source-codec';
import { encodeBc6hLevel, generateAstcHdrMipChain, generateBc6hMipChain, generatePackedFloatMipChain, generateRangeMipChain, generateSignedSnormMipChain, getAstcHdrQuality } from './hdr-levels';
import { encodePVRAstcHdrLevel } from '../../codecs/pvr-astc-hdr-codec';
import { encodePVRB10G11R11Level, encodePVRRGB9E5Level } from '../../codecs/pvr-packed-float-codec';
import { encodePVRRGBDLevel, encodePVRRGBMLevel } from '../../codecs/pvr-range-codec';
import { encodePVRSignedBC4Level, encodePVRSignedBC5Level } from '../../codecs/pvr-signed-bcn-codec';
import { encodePVRSignedEACR11Level, encodePVRSignedEACRG11Level } from '../../codecs/pvr-signed-eac-codec';
import { generateFloat32RMipChain, generateFloat32RgMipChain, generateRgba32fMipChain, packR16fLevel, packR32fLevel, packRg16fLevel, packRg32fLevel, packRgb16fLevel, packRgb32fLevel, packRgba16fLevel, packRgba32fLevel } from './float-levels';
import { generateL16MipChain, generateL32MipChain, generateR16UintMipChain, generateR32UintMipChain, generateRg16UintMipChain, generateRg32UintMipChain, packL16Level, packL32Level, packR16UintLevel, packR32UintLevel, packRg16UintLevel, packRg32UintLevel } from './integer-levels';
import { getPackedFloatChannelType, getPackedFloatPerChannelTypes } from './policy';

export async function encodePvrSource(
  sourceImageData: SourceImageData,
  options: PVREncodeOptions = {}
): Promise<EncodeResult> {
  if (
    options.format === PVR_RANGE_SOURCE_ENCODE_FORMATS[0] ||
    options.format === PVR_RANGE_SOURCE_ENCODE_FORMATS[1]
  ) {
    const format = options.format;
    if (
      sourceImageData.pixelFormat !== 'rgba32f' ||
      !(sourceImageData.data instanceof Float32Array)
    ) {
      throw new Error(`PVR ${format} encode requires rgba32f source input`);
    }
    if (sourceImageData.dynamicRange !== 'hdr') {
      throw new Error(`PVR ${format} encode requires explicit HDR source semantics`);
    }
    if (sourceImageData.colorSpace !== 'linear' || options.colorSpace === 'srgb') {
      throw new Error(`PVR ${format} encode requires explicit linear source color space`);
    }
    if (typeof options.maxRange !== 'number') {
      throw new Error(`PVR ${format} encode requires an explicit maxRange`);
    }
    const maxRange = Math.fround(options.maxRange);
    if (!Number.isFinite(maxRange) || maxRange < 1) {
      throw new Error(`Invalid PVR ${format} max range: ${options.maxRange}`);
    }

    const isRgbm = format === PVR_RANGE_SOURCE_ENCODE_FORMATS[0];
    const levels = generateRangeMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      format,
      maxRange
    );
    const encodeRangeLevel = isRgbm ? encodePVRRGBMLevel : encodePVRRGBDLevel;
    const payload = concatenateLevels(
      levels.map((level) =>
        encodeRangeLevel(level.data, level.width, level.height, maxRange)
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      isRgbm ? PVRPixelFormat.RGBM : PVRPixelFormat.RGBD,
      payload,
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.UBYTE_NORM,
        mipmapCount: levels.length,
        metadata: buildRangeMetadata(maxRange),
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: `PVR (${format})`,
    };
  }

  if (
    options.format === PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS[0] ||
    options.format === PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS[1]
  ) {
    const format = options.format;
    const isR11 = format === 'ETC2_R11_SIGNED';
    if (
      sourceImageData.pixelFormat !== 'rgba32f' ||
      !(sourceImageData.data instanceof Float32Array)
    ) {
      throw new Error(`PVR ${format} encode requires rgba32f source input`);
    }
    if (sourceImageData.dynamicRange !== 'sdr') {
      throw new Error(`PVR ${format} encode requires explicit SDR source semantics`);
    }
    if (sourceImageData.colorSpace !== 'linear' || options.colorSpace === 'srgb') {
      throw new Error(`PVR ${format} encode requires explicit linear source color space`);
    }
    const levels = generateSignedSnormMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      format
    );
    const encodedLevels: Uint8Array[] = [];
    const encodeLevel = isR11
      ? encodePVRSignedEACR11Level
      : encodePVRSignedEACRG11Level;
    for (const level of levels) {
      encodedLevels.push(
        await encodeLevel(level.data, level.width, level.height)
      );
    }
    const payload = concatenateLevels(encodedLevels);
    const channelType = isR11
      ? PVRChannelType.SSHORT_NORM
      : PVRChannelType.SINT_NORM;
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(channelType, channelType, channelType, channelType)
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      isR11 ? PVRPixelFormat.EAC_R11 : PVRPixelFormat.EAC_RG11,
      payload,
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: `PVR (${format})`,
    };
  }

  if (
    options.format === PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS[0] ||
    options.format === PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS[1]
  ) {
    const format = options.format;
    const isBc4 = format === PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS[0];
    if (
      sourceImageData.pixelFormat !== 'rgba32f' ||
      !(sourceImageData.data instanceof Float32Array)
    ) {
      throw new Error(`PVR ${format} encode requires rgba32f source input`);
    }
    if (sourceImageData.dynamicRange !== 'sdr') {
      throw new Error(`PVR ${format} encode requires explicit SDR source semantics`);
    }
    if (sourceImageData.colorSpace !== 'linear' || options.colorSpace === 'srgb') {
      throw new Error(`PVR ${format} encode requires explicit linear source color space`);
    }
    const levels = generateSignedSnormMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      format
    );
    const encodedLevels: Uint8Array[] = [];
    for (const level of levels) {
      encodedLevels.push(
        isBc4
          ? await encodePVRSignedBC4Level(level.data, level.width, level.height)
          : await encodePVRSignedBC5Level(level.data, level.width, level.height)
      );
    }
    const mipmapCount = levels.length;
    const payload = concatenateLevels(encodedLevels);
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(
        PVRChannelType.SBYTE_NORM,
        PVRChannelType.SBYTE_NORM,
        PVRChannelType.SBYTE_NORM,
        PVRChannelType.SBYTE_NORM
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      isBc4 ? PVRPixelFormat.BC4 : PVRPixelFormat.BC5,
      payload,
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.SBYTE_NORM,
        mipmapCount,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: `PVR (${format})`,
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[0]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RG16F encode requires linear color space');
    }

    const levels = generateFloat32RgMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'RG16F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RG16F,
      concatenateLevels(levels.map(packRg16fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RG16F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[8]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RG32F encode requires linear color space');
    }

    const levels = generateFloat32RgMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'RG32F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RG32F,
      concatenateLevels(levels.map(packRg32fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RG32F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[9]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RGB16F encode requires linear color space');
    }

    const levels = generateRgba32fMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'RGB16F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RGB16F,
      concatenateLevels(levels.map(packRgb16fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RGB16F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[10]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RGB32F encode requires linear color space');
    }

    const levels = generateRgba32fMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'RGB32F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RGB32F,
      concatenateLevels(levels.map(packRgb32fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RGB32F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[11]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR R16_UINT encode requires linear color space');
    }

    const levels = generateR16UintMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(
        PVRChannelType.USHORT,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.R16F,
      concatenateLevels(levels.map(packR16UintLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.USHORT,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (R16_UINT)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[12]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR R32_UINT encode requires linear color space');
    }

    const levels = generateR32UintMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(
        PVRChannelType.UINT,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.R32F,
      concatenateLevels(levels.map(packR32UintLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.UINT,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (R32_UINT)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[13]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR L32 encode requires linear color space');
    }

    const levels = generateL32MipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.L32,
      concatenateLevels(levels.map(packL32Level)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.UINT_NORM,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (L32)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[1]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RGBA32F encode requires linear color space');
    }

    const levels = generateRgba32fMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RGBA32F,
      concatenateLevels(levels.map(packRgba32fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RGBA32F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[2]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RG16_UINT encode requires linear color space');
    }

    const levels = generateRg16UintMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(
        PVRChannelType.USHORT,
        PVRChannelType.USHORT,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RG16F,
      concatenateLevels(levels.map(packRg16UintLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.USHORT,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RG16_UINT)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[3]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RG32_UINT encode requires linear color space');
    }

    const levels = generateRg32UintMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      Uint8Array.of(
        PVRChannelType.UINT,
        PVRChannelType.UINT,
        PVRChannelType.UBYTE_NORM,
        PVRChannelType.UBYTE_NORM
      )
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RG32F,
      concatenateLevels(levels.map(packRg32UintLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.UINT,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RG32_UINT)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[4]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR RGBA16F encode requires linear color space');
    }

    const levels = generateRgba32fMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'RGBA16F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.RGBA16F,
      concatenateLevels(levels.map(packRgba16fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (RGBA16F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[5]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR L16 encode requires linear color space');
    }

    const levels = generateL16MipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.L16,
      concatenateLevels(levels.map(packL16Level)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.USHORT_NORM,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (L16)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[6]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR R16F encode requires linear color space');
    }
    const levels = generateFloat32RMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'R16F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.R16F,
      concatenateLevels(levels.map(packR16fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));
    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (R16F)',
    };
  }

  if (options.format === PVR_RAW_SOURCE_ENCODE_FORMATS[7]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR R32F encode requires linear color space');
    }
    const levels = generateFloat32RMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      'R32F'
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.R32F,
      concatenateLevels(levels.map(packR32fLevel)),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));
    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (R32F)',
    };
  }

  if (
    options.format === PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS[0] ||
    options.format === PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS[1]
  ) {
    const format = options.format;
    if (options.colorSpace === 'srgb') {
      throw new Error(`PVR ${format} encode requires linear color space`);
    }
    const levels = generatePackedFloatMipChain(
      sourceImageData,
      options.generateMipmaps === true,
      format
    );
    const isRgb9e5 = format === 'RGB9E5_UFLOAT';
    const channelType = getPackedFloatChannelType(format);
    const metadata = PVRProtocol.buildMetadataBlock(
      PVR_V3_FOURCC,
      PVRMetadataKey.PER_CHANNEL_TYPE,
      getPackedFloatPerChannelTypes(format)
    );
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      isRgb9e5
        ? PVRPixelFormat.RGB9E5_UFLOAT
        : PVRPixelFormat.B10G11R11_UFLOAT,
      concatenateLevels(
        levels.map((level) =>
          isRgb9e5
            ? encodePVRRGB9E5Level(level.data, level.width, level.height)
            : encodePVRB10G11R11Level(level.data, level.width, level.height)
        )
      ),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType,
        mipmapCount: levels.length,
        metadata,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: `PVR (${format})`,
    };
  }

  if (options.format === PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS[0]) {
    if (options.colorSpace === 'srgb') {
      throw new Error('PVR ASTC_4x4 HDR encode requires linear color space');
    }
    const levels = generateAstcHdrMipChain(
      sourceImageData,
      options.generateMipmaps === true
    );
    const encodedLevels: Uint8Array[] = [];
    for (const level of levels) {
      encodedLevels.push(
        await encodePVRAstcHdrLevel(
          level.data,
          level.width,
          level.height,
          getAstcHdrQuality(options.quality)
        )
      );
    }
    const pvrFile = PVRProtocol.buildFile(
      sourceImageData.width,
      sourceImageData.height,
      PVRPixelFormat.ASTC_4x4,
      concatenateLevels(encodedLevels),
      {
        colorSpace: PVRColorSpace.LINEAR_RGB,
        channelType: PVRChannelType.FLOAT,
        mipmapCount: levels.length,
      }
    );
    await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

    return {
      data: pvrFile,
      width: sourceImageData.width,
      height: sourceImageData.height,
      format: 'PVR (ASTC_4x4 HDR)',
    };
  }

  if (
    options.format !== PVR_BC6H_UFLOAT_ENCODE_FORMATS[0] &&
    options.format !== PVR_BC6H_SFLOAT_ENCODE_FORMATS[0]
  ) {
    throw new Error(
      'PVR source-aware encode supports only RGBM, RGBD, ETC2_R11_SIGNED, ETC2_RG11_SIGNED, BC4_SIGNED, BC5_SIGNED, R16F, R32F, RG16F, RG32F, RGB16F, RGB32F, RGBA16F, RGBA32F, L16, L32, R16_UINT, R32_UINT, RG16_UINT, RG32_UINT, B10G11R11_UFLOAT, RGB9E5_UFLOAT, BC6H_UFLOAT, or BC6H_SFLOAT output'
    );
  }
  const bc6hFormat = options.format;
  const signed = bc6hFormat === PVR_BC6H_SFLOAT_ENCODE_FORMATS[0];
  if (options.colorSpace === 'srgb') {
    throw new Error(`PVR ${bc6hFormat} encode requires linear color space`);
  }

  const levels = generateBc6hMipChain(
    sourceImageData,
    options.generateMipmaps === true,
    bc6hFormat
  );
  const encodedLevels: Uint8Array[] = [];
  for (const level of levels) {
    encodedLevels.push(await encodeBc6hLevel(level, bc6hFormat));
  }
  const pvrFile = PVRProtocol.buildFile(
    sourceImageData.width,
    sourceImageData.height,
    PVRPixelFormat.BC6H,
    concatenateLevels(encodedLevels),
    {
      colorSpace: PVRColorSpace.LINEAR_RGB,
      channelType: signed ? PVRChannelType.FLOAT : PVRChannelType.UFLOAT,
      mipmapCount: levels.length,
    }
  );
  await assertPVRLayoutMatchesOfficialCore(pvrFile, PVRProtocol.inspect(pvrFile));

  return {
    data: pvrFile,
    width: sourceImageData.width,
    height: sourceImageData.height,
    format: `PVR (${bc6hFormat})`,
  };
}
