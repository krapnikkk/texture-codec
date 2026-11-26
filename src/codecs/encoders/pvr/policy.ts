import type { PVRPixelFormat as PVRPixelFormatValue } from '../../../core/index';
import { PVRChannelType, PVRColorSpace, PVRPixelFormat } from '../../../core/index';
import { getTextureFormatDescriptor } from '../../../core/index';
import { PVR_ASTC_FORMATS, PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS, PVR_BC6H_SFLOAT_ENCODE_FORMATS, PVR_BC6H_UFLOAT_ENCODE_FORMATS, PVR_BCN_ENCODE_FORMATS, PVR_ETC_FORMATS, PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS, PVR_RANGE_SOURCE_ENCODE_FORMATS, PVR_RAW_ENCODE_FORMATS, PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS, PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS, PVRTC_FORMATS } from '../../../core/index';

export type CertifiedPVRFormat =
  | (typeof PVRTC_FORMATS)[number]
  | (typeof PVR_ASTC_FORMATS)[number]
  | (typeof PVR_ETC_FORMATS)[number]
  | (typeof PVR_BCN_ENCODE_FORMATS)[number]
  | (typeof PVR_RAW_ENCODE_FORMATS)[number];

export type PVRBC6HEncodeFormat =
  | (typeof PVR_BC6H_UFLOAT_ENCODE_FORMATS)[number]
  | (typeof PVR_BC6H_SFLOAT_ENCODE_FORMATS)[number];

export function isPvrBc6hFormat(format: string): format is PVRBC6HEncodeFormat {
  return (
    format === PVR_BC6H_UFLOAT_ENCODE_FORMATS[0] ||
    format === PVR_BC6H_SFLOAT_ENCODE_FORMATS[0]
  );
}

export type PVRAstcHdrEncodeFormat =
  (typeof PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS)[number];

export function isPvrAstcHdrFormat(format: string): format is PVRAstcHdrEncodeFormat {
  return format === PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS[0];
}

export type PVRPackedFloatEncodeFormat =
  (typeof PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS)[number];

export type PVRRangeAssetFormat = (typeof PVR_RANGE_SOURCE_ENCODE_FORMATS)[number];

export function isPvrPackedFloatFormat(format: string): format is PVRPackedFloatEncodeFormat {
  return (
    format === PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS[0] ||
    format === PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS[1]
  );
}

export function isPvrRangeFormat(format: string): format is PVRRangeAssetFormat {
  return (
    format === PVR_RANGE_SOURCE_ENCODE_FORMATS[0] ||
    format === PVR_RANGE_SOURCE_ENCODE_FORMATS[1]
  );
}

export function getPackedFloatChannelType(format: PVRPackedFloatEncodeFormat): PVRChannelType {
  return getRegisteredPvrChannelType(format, 'perChannelType');
}

export function getPackedFloatPerChannelTypes(format: PVRPackedFloatEncodeFormat): Uint8Array {
  const channelType = getPackedFloatChannelType(format);
  const alphaType = getRegisteredPvrChannelType(format, 'alphaChannelType', channelType);
  return Uint8Array.of(channelType, channelType, channelType, alphaType);
}

export type PVRHdrAssetFormat =
  | PVRAstcHdrEncodeFormat
  | PVRBC6HEncodeFormat
  | PVRPackedFloatEncodeFormat
  | PVRRangeAssetFormat;

export function getHdrAssetPixelFormat(format: PVRHdrAssetFormat): PVRPixelFormatValue {
  return getRegisteredPvrPixelFormat(format);
}

export type PVRSignedSourceEncodeFormat =
  | (typeof PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS)[number]
  | (typeof PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS)[number];

export type PVRSignedEACAssetFormat =
  (typeof PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS)[number];

export type PVRSignedBCNAssetFormat =
  (typeof PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS)[number];

export function isPvrSignedEacFormat(format: string): format is PVRSignedEACAssetFormat {
  return (
    format === PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS[0] ||
    format === PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS[1]
  );
}

export function getSignedEacChannelType(format: PVRSignedEACAssetFormat): PVRChannelType {
  return getRegisteredPvrChannelType(format, 'perChannelType');
}

export function getSignedEacPerChannelTypes(format: PVRSignedEACAssetFormat): Uint8Array {
  const channelType = getSignedEacChannelType(format);
  return Uint8Array.of(channelType, channelType, channelType, channelType);
}

export function getSignedEacPixelFormat(format: PVRSignedEACAssetFormat): PVRPixelFormatValue {
  return getRegisteredPvrPixelFormat(format);
}

export function isPvrSignedBcnFormat(format: string): format is PVRSignedBCNAssetFormat {
  return (
    format === PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS[0] ||
    format === PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS[1]
  );
}

export function getSignedBcnPixelFormat(format: PVRSignedBCNAssetFormat): PVRPixelFormatValue {
  return getRegisteredPvrPixelFormat(format);
}

export function getSignedBcnPerChannelTypes(): Uint8Array {
  return Uint8Array.of(
    PVRChannelType.SBYTE_NORM,
    PVRChannelType.SBYTE_NORM,
    PVRChannelType.SBYTE_NORM,
    PVRChannelType.SBYTE_NORM
  );
}

export const MAX_FINITE_FLOAT16 = 65_504;

export const MAX_FINITE_R11_UFLOAT = 65_024;

export const MAX_FINITE_B10_UFLOAT = 64_512;

export const MAX_RGB9E5_VALUE = 65_408;

function getRegisteredPvrPixelFormat(format: string): PVRPixelFormatValue {
  const pixelFormatName = getTextureFormatDescriptor(format)?.pvr?.pixelFormat;
  const pixelFormat = pixelFormatName === undefined
    ? undefined
    : (PVRPixelFormat as Readonly<Record<string, bigint>>)[pixelFormatName];
  if (pixelFormat === undefined) {
    throw new Error(`Missing PVR pixel format descriptor: ${format}`);
  }
  return pixelFormat;
}

function getRegisteredPvrChannelType(
  format: string,
  field: 'channelType' | 'perChannelType' | 'alphaChannelType',
  fallback?: PVRChannelType
): PVRChannelType {
  const channelTypeName = getTextureFormatDescriptor(format)?.pvr?.[field];
  if (channelTypeName === undefined) {
    if (fallback !== undefined) {
      return fallback;
    }
    throw new Error(`Missing PVR ${field} descriptor: ${format}`);
  }
  const channelType = (PVRChannelType as unknown as Record<string, number>)[channelTypeName];
  if (channelType === undefined) {
    throw new Error(`Unknown PVR ${field} descriptor: ${format}=${channelTypeName}`);
  }
  return channelType;
}

export function isCertifiedFormat(format: string): format is CertifiedPVRFormat {
  return [
    ...PVRTC_FORMATS,
    ...PVR_ASTC_FORMATS,
    ...PVR_ETC_FORMATS,
    ...PVR_BCN_ENCODE_FORMATS,
    ...PVR_RAW_ENCODE_FORMATS,
  ].some((candidate) => candidate === format);
}

export function isPvrtcFormat(format: string): format is (typeof PVRTC_FORMATS)[number] {
  return getTextureFormatDescriptor(format)?.family === 'pvrtc';
}

export function isPvrAstcFormat(format: string): format is (typeof PVR_ASTC_FORMATS)[number] {
  const descriptor = getTextureFormatDescriptor(format);
  return descriptor?.family === 'astc' && descriptor.capabilities.pvr?.encode === true;
}

export function isEtcFormat(format: CertifiedPVRFormat): format is (typeof PVR_ETC_FORMATS)[number] {
  return getTextureFormatDescriptor(format)?.family === 'etc';
}

export function isBcnFormat(
  format: CertifiedPVRFormat
): format is (typeof PVR_BCN_ENCODE_FORMATS)[number] {
  return getTextureFormatDescriptor(format)?.family === 'bcn';
}

export function isRawFormat(
  format: CertifiedPVRFormat
): format is (typeof PVR_RAW_ENCODE_FORMATS)[number] {
  return getTextureFormatDescriptor(format)?.pvr?.kind === 'raw';
}

export function getPixelFormat(format: CertifiedPVRFormat): PVRPixelFormatValue {
  return getRegisteredPvrPixelFormat(format);
}

export function getEtcCodecFormat(
  format: (typeof PVR_ETC_FORMATS)[number],
  colorSpace: PVRColorSpace
): string {
  const srgbFormat = getTextureFormatDescriptor(format)?.pvr?.srgbCodecFormat;
  return colorSpace === PVRColorSpace.SRGB && srgbFormat ? srgbFormat : format;
}

export function getChannelType(format: CertifiedPVRFormat): PVRChannelType {
  return getRegisteredPvrChannelType(format, 'channelType', PVRChannelType.UBYTE_NORM);
}

export function preservesAlpha(format: CertifiedPVRFormat): boolean {
  const alpha = getTextureFormatDescriptor(format)?.alpha;
  return alpha !== undefined && alpha !== 'none';
}
