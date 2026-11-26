/**
 * Texture data types and interfaces
 */

export interface TextureData {
  width: number;
  height: number;
  format: string;
  data: Uint8Array;
  mipmaps?: TextureMipmap[];
}

export interface TextureMipmap {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ImageData {
  width: number;
  height: number;
  data: Uint8Array; // RGBA format
}

export type SourceImagePixelFormat = 'rgba8' | 'rgba16' | 'rgba32f' | 'rgba32u';

export type SourceImageDynamicRange = 'sdr' | 'hdr';

export interface SourceImageData {
  width: number;
  height: number;
  pixelFormat: SourceImagePixelFormat;
  dynamicRange: SourceImageDynamicRange;
  /** Always four interleaved samples per texel; rgba32f never carries RGB triplets. */
  data: Uint8Array | Uint16Array | Uint32Array | Float32Array;
  colorSpace?: string;
  metadata?: Record<string, unknown>;
}

// Type alias for browser's ImageData
export type BrowserImageData = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

export interface EncodeOptions {
  quality?:
    | 'fastest'
    | 'fast'
    | 'low'
    | 'medium'
    | 'normal'
    | 'high'
    | 'thorough'
    | 'verythorough'
    | 'best'
    | 'exhaustive';
  generateMipmaps?: boolean;
}

export interface EncodeResult {
  data: Uint8Array;
  width: number;
  height: number;
  format: string;
  report?: EncodeReport;
}

export interface EncodeReport {
  container: string;
  format: string;
  width: number;
  height: number;
  inputBytes: number;
  outputBytes: number;
  rawRgbaBytes: number;
  compressionRatio: number;
  estimatedGpuBytes: number;
  estimatedGpuBitsPerPixel: number;
  estimatedGpuMethod: 'block-format' | 'uncompressed-format' | 'encoded-size';
}

export interface DecodeResult {
  width: number;
  height: number;
  format: string;
  data: Uint8Array; // Decompressed RGBA data
  metadata?: Record<string, unknown>;
  mipmaps?: Array<{
    width: number;
    height: number;
    data: Uint8Array;
  }>;
}
