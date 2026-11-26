import type { CodecContainer } from '../codecs/capability-matrix';

export type TextureDimension = '2d' | '3d' | 'cube' | '2d-array' | 'cube-array';
export type TextureColorSpace = 'linear' | 'srgb' | 'unknown';
export type TextureChannelType =
  | 'unorm'
  | 'snorm'
  | 'uint'
  | 'sint'
  | 'float'
  | 'ufloat'
  | 'unknown';
export type TextureAlphaMode = 'opaque' | 'straight' | 'premultiplied' | 'unknown';
export type TextureSemantic = 'color' | 'normal' | 'orm' | 'mask' | 'height' | 'unknown';
export type TextureAssetCompleteness = 'complete' | 'base-level-only' | 'partial-mip-chain';
export type DecodedPixelFormat = 'rgba8' | 'rgba16' | 'rgba32f' | 'rgba32u';

export interface TextureLevel {
  level: number;
  width: number;
  height: number;
  depth: number;
  pixelFormat: DecodedPixelFormat;
  data: Uint8Array | Uint16Array | Uint32Array | Float32Array;
}

export interface TextureFace {
  face: number;
  levels: TextureLevel[];
}

export interface TextureLayer {
  layer: number;
  faces: TextureFace[];
}

export interface TextureAsset {
  container: CodecContainer;
  dimension: TextureDimension;
  sourceFormat: string;
  pixelFormat: string;
  colorSpace: TextureColorSpace;
  channelType: TextureChannelType;
  alphaMode: TextureAlphaMode;
  orientation?: string;
  swizzle?: string;
  semantic: TextureSemantic;
  sourceMipLevelCount: number;
  completeness: TextureAssetCompleteness;
  layers: TextureLayer[];
  metadata: Readonly<Record<string, unknown>>;
  rawMetadata: ReadonlyMap<string, Uint8Array>;
}
