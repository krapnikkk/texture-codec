/**
 * 压缩/解压算法层的类型定义
 *
 * 职责分离：
 * - ICompressor: 处理图像数据的压缩（编码侧）
 * - IDecompressor: 处理压缩数据的解压（解码侧）
 * - ICompressionAlgorithm: 同时支持压缩和解压的完整算法实现
 */

import type { ImageData } from './texture';

// ============== 压缩相关 ==============

/**
 * 压缩选项
 */
export interface CompressOptions {
  /** 压缩格式标识 (如 'ETC1', 'ETC2_RGB', '4x4', '8x8') */
  format?: string;

  /** 压缩质量 */
  quality?:
    | 'fastest'
    | 'fast'
    | 'low'
    | 'medium'
    | 'high'
    | 'best'
    | 'thorough'
    | 'verythorough'
    | 'exhaustive';

  /** 通道选择 */
  channels?: 'RGB' | 'RGBA' | 'R' | 'RG' | readonly [number, number];
  channel?: number;
  allow3Color?: boolean;
  floatRgbData?: Float32Array;
  floatRgbaData?: Float32Array;
  bc6hSigned?: boolean;

  /** Texture depth for volume codecs such as ASTC 3D. */
  depth?: number;

  /** 算法特定的额外参数 */
  [key: string]: unknown;
}

/**
 * 压缩结果
 */
export interface CompressionResult {
  /** 压缩后的数据 */
  data: Uint8Array;

  /** 实际宽度（可能对齐后） */
  width: number;

  /** 实际高度（可能对齐后） */
  height: number;

  /** 压缩格式标识 */
  format: string;

  /** 块大小（块压缩算法） */
  blockSize?: { width: number; height: number };

  /** 额外元数据 */
  metadata?: Record<string, unknown>;
}

/**
 * 压缩器接口
 */
export interface ICompressor {
  /** 算法名称 (如 'ETC', 'ASTC', 'PVRTC', 'RAW') */
  readonly algorithmName: string;

  /** 支持的格式列表 */
  readonly supportedFormats: string[];

  /**
   * 压缩图像数据
   * @param imageData 原始图像数据 (RGBA8 格式)
   * @param options 压缩选项
   * @returns 压缩结果
   */
  compress(
    imageData: ImageData,
    options: CompressOptions
  ): Promise<CompressionResult>;
}

// ============== 解压相关 ==============

/**
 * 解压选项
 */
export interface DecompressOptions {
  /** 压缩格式标识（必需） */
  format: string;

  /** 纹理宽度（必需） */
  width: number;

  /** 纹理高度（必需） */
  height: number;

  /** 块大小（块压缩算法） */
  blockSize?: { width: number; height: number };

  /** 期望输出的通道 */
  channels?: 'RGB' | 'RGBA';

  /** 额外元数据 */
  metadata?: Record<string, unknown>;
}

/**
 * 解压结果
 */
export interface DecompressionResult {
  /** 解压后的图像数据 (RGBA8 格式) */
  data: Uint8Array;

  /** 原始宽度 */
  width: number;

  /** 原始高度 */
  height: number;

  /** 通道数 (3 或 4) */
  channels: number;
}

/**
 * 解压器接口
 */
export interface IDecompressor {
  /** 算法名称 (如 'ETC', 'ASTC', 'PVRTC', 'RAW') */
  readonly algorithmName: string;

  /** 支持的格式列表 */
  readonly supportedFormats: string[];

  /**
   * 解压缩数据
   * @param compressedData 压缩数据
   * @param options 解压选项
   * @returns 解压结果（统一为 RGBA8 格式）
   */
  decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult>;
}

// ============== 统一接口 ==============

/**
 * 完整的压缩算法接口（同时支持压缩和解压）
 */
export interface ICompressionAlgorithm extends ICompressor, IDecompressor {
  // 继承两个接口的所有方法
}

// ============== 工具类型 ==============

/**
 * 压缩算法类型枚举
 */
export type CompressionAlgorithmType =
  | 'ETC'      // ETC1/ETC2/EAC
  | 'ASTC'     // ASTC (LDR/HDR)
  | 'PVRTC'    // PVRTC (PowerVR)
  | 'BCN'      // BCN/DXT (Desktop)
  | 'RAW';     // 未压缩格式

/**
 * 通用格式信息
 */
export interface FormatInfo {
  /** 格式名称 */
  name: string;

  /** 子格式标识 */
  subFormat: string;

  /** 是否包含 Alpha 通道 */
  hasAlpha: boolean;

  /** 块大小（如果是块压缩） */
  blockSize?: { width: number; height: number };

  /** 每像素位数 */
  bitsPerPixel?: number;
}
