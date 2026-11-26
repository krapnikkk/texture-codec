import { CODEC_REGISTRY } from './capability-matrix';

export const COMMON_QUALITY_LEVELS = ['low', 'medium', 'high', 'best'] as const;
export type CommonQualityLevel = (typeof COMMON_QUALITY_LEVELS)[number];

export const COMMON_COLOR_SPACES = ['linear', 'srgb'] as const;
export type CommonColorSpace = (typeof COMMON_COLOR_SPACES)[number];

export const COMMON_CHANNEL_TYPES = ['ubyte', 'float16', 'float32'] as const;
export type CommonChannelType = (typeof COMMON_CHANNEL_TYPES)[number];

export const ASTC_QUALITY_LEVELS = [
  'fastest',
  'fast',
  'medium',
  'thorough',
  'verythorough',
  'exhaustive',
] as const;
export type AstcQualityLevel = (typeof ASTC_QUALITY_LEVELS)[number];

export const ASTC_BLOCK_SIZES_2D = [
  '4x4',
  '5x4',
  '5x5',
  '6x5',
  '6x6',
  '8x5',
  '8x6',
  '8x8',
  '10x5',
  '10x6',
  '10x8',
  '10x10',
  '12x10',
  '12x12',
] as const;

export const ASTC_BLOCK_SIZES_3D = [
  '3x3x3',
  '4x3x3',
  '4x4x3',
  '4x4x4',
  '5x4x4',
  '5x5x4',
  '5x5x5',
  '6x5x5',
  '6x6x5',
  '6x6x6',
] as const;

export const KTX2_QUALITY_LEVELS = ['low', 'normal', 'high', 'best'] as const;
export type Ktx2QualityLevel = (typeof KTX2_QUALITY_LEVELS)[number];

export const BASIS_FORMATS = ['ETC1S', 'UASTC'] as const;
export type BasisFormat = (typeof BASIS_FORMATS)[number];
export const KTX2_FORMATS = CODEC_REGISTRY.ktx2.encode.formats;
export type Ktx2Format = (typeof KTX2_FORMATS)[number];
export const BASIS_QUALITY_PRESETS = ['fast', 'normal', 'high'] as const;
export type BasisQualityPreset = (typeof BASIS_QUALITY_PRESETS)[number];

export const DDS_BCN_FORMATS = ['BC1', 'BC2', 'BC3', 'BC4', 'BC5', 'BC6H', 'BC7'] as const;
export type DdsBcnFormat = (typeof DDS_BCN_FORMATS)[number];

export const PKM_FORMATS = CODEC_REGISTRY.pkm.encode.formats;
export type PkmFormat = (typeof PKM_FORMATS)[number];

export const CRN_FORMATS = ['BC1', 'BC3'] as const;
export type CrnFormat = (typeof CRN_FORMATS)[number];

export function clampInteger(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

export function getBasisQualityLevelRange(format: BasisFormat): { min: number; max: number; defaultValue: number } {
  if (format === 'UASTC') {
    return { min: 0, max: 4, defaultValue: 2 };
  }
  return { min: 1, max: 255, defaultValue: 128 };
}

export function getDdsQualityLevelRange(format: DdsBcnFormat): { min: number; max: number; defaultValue: number } {
  if (format === 'BC7') {
    return { min: 0, max: 4, defaultValue: 2 };
  }
  return { min: 0, max: 18, defaultValue: 2 };
}

export function getCrnQualityLevelRange(): { min: number; max: number; defaultValue: number } {
  return { min: 0, max: 255, defaultValue: 128 };
}

export function toEnumValue<T extends readonly string[]>(value: string, allowed: T, fallback: T[number]): T[number] {
  return (allowed as readonly string[]).includes(value) ? (value as T[number]) : fallback;
}
