import type { ImageData } from '../types/texture';
import { assertTextureDimensions } from './texture-limits';

function srgbToLinear(value: number): number {
  return value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

function downsampleRgba8(
  source: ImageData,
  colorSpace: 'linear' | 'srgb',
  alphaMode: 'opaque' | 'straight'
): ImageData {
  const width = Math.max(1, Math.floor(source.width / 2));
  const height = Math.max(1, Math.floor(source.height / 2));
  const { decodedBytes } = assertTextureDimensions(width, height, 1, 4, 'RGBA8 mip level');
  const data = new Uint8Array(decodedBytes);
  const scaleX = source.width / width;
  const scaleY = source.height / height;
  const decodeRgb = colorSpace === 'srgb' ? srgbToLinear : (value: number) => value;
  const encodeRgb = colorSpace === 'srgb' ? linearToSrgb : (value: number) => value;

  for (let y = 0; y < height; y += 1) {
    const sourceTop = y * scaleY;
    const sourceBottom = (y + 1) * scaleY;
    const firstSourceY = Math.floor(sourceTop);
    const lastSourceY = Math.ceil(sourceBottom);

    for (let x = 0; x < width; x += 1) {
      const sourceLeft = x * scaleX;
      const sourceRight = (x + 1) * scaleX;
      const firstSourceX = Math.floor(sourceLeft);
      const lastSourceX = Math.ceil(sourceRight);
      let totalWeight = 0;
      let alphaWeight = 0;
      let red = 0;
      let green = 0;
      let blue = 0;

      for (let sourceY = firstSourceY; sourceY < lastSourceY; sourceY += 1) {
        const overlapY =
          Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        for (let sourceX = firstSourceX; sourceX < lastSourceX; sourceX += 1) {
          const overlapX =
            Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          const weight = overlapX * overlapY;
          const sourceOffset = (sourceY * source.width + sourceX) * 4;
          const alpha =
            alphaMode === 'straight' ? source.data[sourceOffset + 3] / 255 : 1;
          const weightedAlpha = weight * alpha;

          red += decodeRgb(source.data[sourceOffset] / 255) * weightedAlpha;
          green += decodeRgb(source.data[sourceOffset + 1] / 255) * weightedAlpha;
          blue += decodeRgb(source.data[sourceOffset + 2] / 255) * weightedAlpha;
          alphaWeight += weightedAlpha;
          totalWeight += weight;
        }
      }

      const outputOffset = (y * width + x) * 4;
      if (alphaWeight > 0) {
        data[outputOffset] = Math.round(encodeRgb(red / alphaWeight) * 255);
        data[outputOffset + 1] = Math.round(encodeRgb(green / alphaWeight) * 255);
        data[outputOffset + 2] = Math.round(encodeRgb(blue / alphaWeight) * 255);
      }
      data[outputOffset + 3] = Math.round((alphaWeight / totalWeight) * 255);
    }
  }

  return { width, height, data };
}

export function generateRgba8MipChain(
  source: ImageData,
  colorSpace: 'linear' | 'srgb',
  alphaMode: 'opaque' | 'straight'
): ImageData[] {
  const levels: ImageData[] = [
    {
      width: source.width,
      height: source.height,
      data: new Uint8Array(source.data),
    },
  ];

  while (levels.at(-1)!.width > 1 || levels.at(-1)!.height > 1) {
    levels.push(downsampleRgba8(levels.at(-1)!, colorSpace, alphaMode));
  }
  return levels;
}
