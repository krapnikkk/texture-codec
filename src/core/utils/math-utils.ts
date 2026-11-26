/**
 * 数学工具函数
 *
 * 提供常见的数学计算功能，被 compressors 和 decompressors 共享使用
 */

/**
 * 判断是否为 2 的幂次方（要求为正数）
 * @param value - 输入值
 */
export function isPowerOfTwo(value: number): boolean {
  return value > 0 && (value & (value - 1)) === 0;
}

/**
 * 计算下一个 2 的幂次方
 * @param value - 输入值
 * @returns 下一个 2 的幂次方值
 */
export function nextPowerOfTwo(value: number): number {
  if (value <= 0) return 1;
  value--;
  value |= value >> 1;
  value |= value >> 2;
  value |= value >> 4;
  value |= value >> 8;
  value |= value >> 16;
  return value + 1;
}

/**
 * 将值对齐到指定倍数
 * @param value - 输入值
 * @param alignment - 对齐倍数
 * @returns 对齐后的值
 */
export function alignToMultiple(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

/**
 * 计算块数量
 * @param size - 总尺寸
 * @param blockSize - 块大小
 * @returns 块数量
 */
export function calculateBlockCount(size: number, blockSize: number): number {
  return Math.max(1, Math.ceil(size / blockSize));
}

/**
 * 根据块大小计算比特率
 * @param blockWidth - 块宽度
 * @param blockHeight - 块高度
 * @param bitsPerBlock - 每块比特数 (ASTC 默认 128)
 * @returns 每像素比特率
 */
export function calculateBitsPerPixel(
  blockWidth: number,
  blockHeight: number,
  bitsPerBlock: number = 128
): number {
  return bitsPerBlock / (blockWidth * blockHeight);
}