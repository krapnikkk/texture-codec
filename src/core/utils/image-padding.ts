/**
 * 图像数据填充工具函数
 *
 * 提供常见的图像数据对齐和填充功能，被 compressors 和 decompressors 共享使用
 */

/**
 * 对齐图像数据到指定尺寸（填充边缘）
 * @param data - 原始图像数据
 * @param width - 原始宽度
 * @param height - 原始高度
 * @param extendedWidth - 扩展宽度
 * @param extendedHeight - 扩展高度
 * @returns 填充后的图像数据
 */
export function padImageData(
  data: Uint8Array,
  width: number,
  height: number,
  extendedWidth: number,
  extendedHeight: number
): Uint8Array {
  if (width === extendedWidth && height === extendedHeight) {
    return data;
  }

  const padded = new Uint8Array(extendedWidth * extendedHeight * 4);

  for (let y = 0; y < extendedHeight; y++) {
    for (let x = 0; x < extendedWidth; x++) {
      const srcX = Math.min(x, width - 1);
      const srcY = Math.min(y, height - 1);

      const srcOffset = (srcY * width + srcX) * 4;
      const dstOffset = (y * extendedWidth + x) * 4;

      padded[dstOffset] = data[srcOffset];
      padded[dstOffset + 1] = data[srcOffset + 1];
      padded[dstOffset + 2] = data[srcOffset + 2];
      padded[dstOffset + 3] = data[srcOffset + 3];
    }
  }

  return padded;
}

/**
 * 对齐图像数据到正方形尺寸（用于 PVRTC 等）
 * @param data - 原始图像数据
 * @param width - 原始宽度
 * @param height - 原始高度
 * @param targetSize - 目标正方形尺寸
 * @returns 填充后的图像数据
 */
export function padImageDataToSquare(
  data: Uint8Array,
  width: number,
  height: number,
  targetSize: number
): Uint8Array {
  if (width === targetSize && height === targetSize) {
    return data;
  }

  const padded = new Uint8Array(targetSize * targetSize * 4);

  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const srcX = Math.min(x, width - 1);
      const srcY = Math.min(y, height - 1);

      const srcOffset = (srcY * width + srcX) * 4;
      const dstOffset = (y * targetSize + x) * 4;

      padded[dstOffset] = data[srcOffset];
      padded[dstOffset + 1] = data[srcOffset + 1];
      padded[dstOffset + 2] = data[srcOffset + 2];
      padded[dstOffset + 3] = data[srcOffset + 3];
    }
  }

  return padded;
}