/**
 * 压缩器注册表
 *
 * 负责管理所有压缩算法的注册和查询
 */

import type { ICompressor } from '../../core/index';

class CompressorRegistry {
  private static compressors = new Map<string, ICompressor>();

  /**
   * 注册压缩器
   * @param compressor 压缩器实例
   */
  static register(compressor: ICompressor): void {
    this.compressors.set(compressor.algorithmName, compressor);
  }

  /**
   * 根据算法名称获取压缩器
   * @param algorithmName 算法名称 (如 'ETC', 'ASTC')
   * @returns 压缩器实例
   * @throws 如果压缩器不存在
   */
  static get(algorithmName: string): ICompressor {
    const compressor = this.compressors.get(algorithmName);
    if (!compressor) {
      throw new Error(`Compressor not found: ${algorithmName}`);
    }
    return compressor;
  }

  /**
   * 根据格式名称查找对应的压缩器
   * @param format 格式名称 (如 'ETC1_RGB', '4x4', 'RGBA16F')
   * @returns 压缩器实例，如果未找到返回 undefined
   */
  static getByFormat(format: string): ICompressor | undefined {
    for (const compressor of this.compressors.values()) {
      if (compressor.supportedFormats.includes(format)) {
        return compressor;
      }
    }
    return undefined;
  }

  /**
   * 获取指定算法支持的格式列表
   * @param algorithmName 算法名称
   * @returns 支持的格式列表
   */
  static getSupportedFormats(algorithmName: string): string[] {
    return this.get(algorithmName).supportedFormats;
  }

  /**
   * 获取所有已注册的算法名称
   * @returns 算法名称列表
   */
  static getAllAlgorithms(): string[] {
    return Array.from(this.compressors.keys());
  }

  /**
   * 检查算法是否已注册
   * @param algorithmName 算法名称
   * @returns 是否已注册
   */
  static has(algorithmName: string): boolean {
    return this.compressors.has(algorithmName);
  }
}

export { CompressorRegistry };
