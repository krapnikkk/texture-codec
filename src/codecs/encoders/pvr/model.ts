import type { CompressOptions } from '../../../core/index';
import type { EncodeOptions } from '../../../core/index';

export interface PVREncodeOptions extends EncodeOptions {
  format?: string;
  colorSpace?: 'linear' | 'srgb';
  quality?: CompressOptions['quality'];
  maxRange?: number;
}

export interface Float32RgLevel {
  width: number;
  height: number;
  data: Float32Array;
}

export interface Float32RLevel {
  width: number;
  height: number;
  data: Float32Array;
}

export interface Float32RgbaLevel {
  width: number;
  height: number;
  data: Float32Array;
}

export interface Uint16RgLevel {
  width: number;
  height: number;
  data: Uint16Array;
}

export interface Uint16RLevel {
  width: number;
  height: number;
  data: Uint16Array;
}

export interface Uint16LuminanceLevel {
  width: number;
  height: number;
  data: Uint16Array;
}

export interface Uint32RgLevel {
  width: number;
  height: number;
  data: Uint32Array;
}
