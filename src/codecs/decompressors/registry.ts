/**
 * 解压器注册表
 *
 * 负责管理所有解压算法的注册和查询
 */

import type { IDecompressor } from '../../core/index';

class DecompressorRegistry {
  private static decompressors = new Map<string, IDecompressor>();

  /**
   * 注册解压器
   * @param decompressor 解压器实例
   */
  static register(decompressor: IDecompressor): void {
    this.decompressors.set(decompressor.algorithmName, decompressor);
  }

  /**
   * 根据算法名称获取解压器
   * @param algorithmName 算法名称 (如 'ETC', 'ASTC')
   * @returns 解压器实例
   * @throws 如果解压器不存在
   */
  static get(algorithmName: string): IDecompressor {
    const decompressor = this.decompressors.get(algorithmName);
    if (!decompressor) {
      throw new Error(`Decompressor not found: ${algorithmName}`);
    }
    return decompressor;
  }

  /**
   * 根据格式名称查找对应的解压器
   * @param format 格式名称 (如 'ETC1', '4x4', 'RGBA16F')
   * @returns 解压器实例，如果未找到返回 undefined
   */
  static getByFormat(format: string): IDecompressor | undefined {
    for (const decompressor of this.decompressors.values()) {
      if (decompressor.supportedFormats.includes(format)) {
        return decompressor;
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
    return Array.from(this.decompressors.keys());
  }

  /**
   * 检查算法是否已注册
   * @param algorithmName 算法名称
   * @returns 是否已注册
   */
  static has(algorithmName: string): boolean {
    return this.decompressors.has(algorithmName);
  }
}

export { DecompressorRegistry };
