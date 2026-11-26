/**
 * BCN (Block Compression / DXT) 解压器
 *
 * 支持的格式：
 * - BC1 (DXT1): RGB/RGBA 1-bit Alpha
 * - BC2 (DXT3): RGBA 显式 Alpha
 * - BC3 (DXT5): RGBA 插值 Alpha
 * - BC4: 单通道
 * - BC5: 双通道
 * - BC6H: HDR RGB（当前转为 RGBA8 输出）
 * - BC7: 高质量 RGBA
 */

import type {
  IDecompressor,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import {
  type BCNModuleType,
} from '../wasm/local-wasm-loader';
import { BCN_FORMATS } from '../../core/index';
import {
  convertPVRBC6HLevelToRGBA8,
  decodePVRBC6HUfloatSubresources,
} from '../codecs/pvr-bc6h-codec';
import {
  assertSupportedFormat,
  assertWasmAllocation,
  getBCNModule,
  wrapCodecError,
} from '../wasm/codec-runtime';

// Cached BCN module initialization
let bcnModule: BCNModuleType | null = null;
let bcnInitialized = false;

async function ensureBCNInitialized(): Promise<BCNModuleType> {
  if (!bcnInitialized || !bcnModule) {
    bcnModule = await getBCNModule();

    // Initialize rgbcx with ideal mode for BC1
    const idealMode = bcnModule._get_bc1_ideal_mode();
    bcnModule._init(idealMode);

    bcnInitialized = true;
  }

  return bcnModule;
}

export class BCNDecompressor implements IDecompressor {
  readonly algorithmName = 'BCN';

  readonly supportedFormats = [...BCN_FORMATS];

  async decompress(
    compressedData: Uint8Array,
    options: DecompressOptions
  ): Promise<DecompressionResult> {
    const { format, width, height } = options;

    // 验证格式支持
    assertSupportedFormat(this.algorithmName, format, this.supportedFormats);

    // BC6H 使用已认证的 bcdec RGBA32F 解码器（避免旧版 _decode_bc6h_image 48-float 缓冲溢出）
    if (format === 'BC6H') {
      try {
        const decoded = await decodePVRBC6HUfloatSubresources([compressedData], width, height);
        return {
          data: convertPVRBC6HLevelToRGBA8(decoded),
          width,
          height,
          channels: 4,
        };
      } catch (error) {
        wrapCodecError(this.algorithmName, 'decompress', error);
      }
    }

    // 初始化 BCN 模块
    const module = await ensureBCNInitialized();

    // 解压缩数据
    try {
      const rgbaData = await this.decodeBCN(
        module,
        compressedData,
        width,
        height,
        format
      );

      return {
        data: rgbaData,
        width,
        height,
        channels: 4,
      };
    } catch (error) {
      wrapCodecError(this.algorithmName, 'decompress', error);
    }
  }

  /**
   * Decode BCN compressed data to RGBA
   */
  private async decodeBCN(
    module: BCNModuleType,
    compressedData: Uint8Array,
    width: number,
    height: number,
    format: string
  ): Promise<Uint8Array> {
    const pixelCount = width * height;
    const outputSize = pixelCount * 4; // RGBA

    // Allocate memory
    let srcPtr = 0;
    let dstPtr = 0;

    try {
      srcPtr = module._malloc(compressedData.length);
      assertWasmAllocation(srcPtr, compressedData.length, 'BCN compressed source');
      dstPtr = module._malloc(outputSize);
      assertWasmAllocation(dstPtr, outputSize, 'BCN RGBA output');

      // Copy compressed data to WASM memory
      module.HEAPU8.set(compressedData, srcPtr);

      // Decode based on format
      switch (format) {
        case 'BC1': {
          // BC1 decode
          const idealMode = module._get_bc1_ideal_mode();
          module._decode_bc1_image(srcPtr, dstPtr, width, height, true, idealMode);
          break;
        }

        case 'BC2': {
          // BC2 decode - decompress manually per block
          this.decodeBCN_BC2(module, srcPtr, dstPtr, width, height);
          break;
        }

        case 'BC3': {
          // BC3 decode - decompress manually per block
          this.decodeBCN_BC3(module, srcPtr, dstPtr, width, height);
          break;
        }

        case 'BC4': {
          // BC4 decode
          module._decode_bc4_image(srcPtr, dstPtr, width, height);
          break;
        }

        case 'BC5': {
          // BC5 decode - decompress manually per block
          this.decodeBCN_BC5(module, srcPtr, dstPtr, width, height);
          break;
        }

        case 'BC7': {
          module._decode_bc7_image(srcPtr, dstPtr, width, height);
          break;
        }

        default:
          throw new Error(`Unknown BCN variant: ${format}`);
      }

      // Copy result from WASM memory
      const result = new Uint8Array(outputSize);
      result.set(module.HEAPU8.subarray(dstPtr, dstPtr + outputSize));

      return result;
    } finally {
      // Free memory
      if (srcPtr !== 0) module._free(srcPtr);
      if (dstPtr !== 0) module._free(dstPtr);
    }
  }

  /**
   * Decode BC2 (DXT3) - block by block
   */
  private decodeBCN_BC2(
    module: BCNModuleType,
    srcPtr: number,
    dstPtr: number,
    width: number,
    height: number
  ): void {
    const blocksWide = Math.max(1, Math.ceil(width / 4));
    const blocksHigh = Math.max(1, Math.ceil(height / 4));
    const blockSize = 16; // BC2 block size

    const blockPixels = module._malloc(64); // 4x4 RGBA pixels
    assertWasmAllocation(blockPixels, 64, 'BC2 block pixels');
    const idealMode = module._get_bc1_ideal_mode();

    try {
      for (let by = 0; by < blocksHigh; by++) {
        for (let bx = 0; bx < blocksWide; bx++) {
          const blockOffset = (by * blocksWide + bx) * blockSize;

          // BC2: 64-bit alpha + 64-bit color (BC1)
          // Decode alpha (first 8 bytes - explicit alpha)
          const alphaPtr = srcPtr + blockOffset;

          // Decode color (next 8 bytes - BC1)
          const colorPtr = srcPtr + blockOffset + 8;
          module._unpack_bc1(colorPtr, blockPixels, false, idealMode);

          // Apply explicit alpha from first 8 bytes
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 4; px++) {
              const pixelIdx = py * 4 + px;
              const alphaIdx = pixelIdx; // Each pixel has 4-bit alpha

              // Get 4-bit alpha value
              const alphaByte = module.HEAPU8[alphaPtr + Math.floor(alphaIdx / 2)];
              const alpha4 =
                alphaIdx % 2 === 0 ? alphaByte & 0xf : (alphaByte >> 4) & 0xf;
              const alpha8 = (alpha4 << 4) | alpha4; // Expand 4-bit to 8-bit

              // Set alpha in output
              const rgbaOffset = blockPixels + pixelIdx * 4 + 3;
              module.HEAPU8[rgbaOffset] = alpha8;
            }
          }

          // Copy block to destination
          this.copyBlockToImage(
            module,
            blockPixels,
            dstPtr,
            bx,
            by,
            width,
            height
          );
        }
      }
    } finally {
      module._free(blockPixels);
    }
  }

  /**
   * Decode BC3 (DXT5) - block by block
   */
  private decodeBCN_BC3(
    module: BCNModuleType,
    srcPtr: number,
    dstPtr: number,
    width: number,
    height: number
  ): void {
    const blocksWide = Math.max(1, Math.ceil(width / 4));
    const blocksHigh = Math.max(1, Math.ceil(height / 4));
    const blockSize = 16; // BC3 block size

    const blockPixels = module._malloc(64); // 4x4 RGBA pixels
    assertWasmAllocation(blockPixels, 64, 'BC3 block pixels');
    const idealMode = module._get_bc1_ideal_mode();

    try {
      for (let by = 0; by < blocksHigh; by++) {
        for (let bx = 0; bx < blocksWide; bx++) {
          const blockOffset = (by * blocksWide + bx) * blockSize;

          // BC3: 64-bit alpha (BC4) + 64-bit color (BC1)
          // Decode color (last 8 bytes - BC1)
          const colorPtr = srcPtr + blockOffset + 8;
          module._unpack_bc1(colorPtr, blockPixels, false, idealMode);

          // Decode alpha (first 8 bytes - BC4)
          const alphaPtr = srcPtr + blockOffset;
          const alphaBlock = module._malloc(16); // Temp for alpha
          assertWasmAllocation(alphaBlock, 16, 'BC3 alpha block');

          try {
            module._unpack_bc4(alphaPtr, alphaBlock, 1);

            // Copy alpha channel to RGBA output
            for (let i = 0; i < 16; i++) {
              const alpha = module.HEAPU8[alphaBlock + i];
              module.HEAPU8[blockPixels + i * 4 + 3] = alpha;
            }
          } finally {
            module._free(alphaBlock);
          }

          // Copy block to destination
          this.copyBlockToImage(
            module,
            blockPixels,
            dstPtr,
            bx,
            by,
            width,
            height
          );
        }
      }
    } finally {
      module._free(blockPixels);
    }
  }

  /**
   * Decode BC5 - block by block
   */
  private decodeBCN_BC5(
    module: BCNModuleType,
    srcPtr: number,
    dstPtr: number,
    width: number,
    height: number
  ): void {
    const blocksWide = Math.max(1, Math.ceil(width / 4));
    const blocksHigh = Math.max(1, Math.ceil(height / 4));
    const blockSize = 16; // BC5 block size

    let redBlock = 0;
    let greenBlock = 0;

    try {
      redBlock = module._malloc(16);
      assertWasmAllocation(redBlock, 16, 'BC5 red block');
      greenBlock = module._malloc(16);
      assertWasmAllocation(greenBlock, 16, 'BC5 green block');

      for (let by = 0; by < blocksHigh; by++) {
        for (let bx = 0; bx < blocksWide; bx++) {
          const blockOffset = (by * blocksWide + bx) * blockSize;

          // BC5: 64-bit red (BC4) + 64-bit green (BC4)
          const redPtr = srcPtr + blockOffset;
          const greenPtr = srcPtr + blockOffset + 8;

          // Decode channels
          module._unpack_bc4(redPtr, redBlock, 1);
          module._unpack_bc4(greenPtr, greenBlock, 1);

          // Combine into RGBA
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 4; px++) {
              const x = bx * 4 + px;
              const y = by * 4 + py;

              if (x < width && y < height) {
                const pixelIdx = py * 4 + px;
                const dstIdx = (y * width + x) * 4;

                const r = module.HEAPU8[redBlock + pixelIdx];
                const g = module.HEAPU8[greenBlock + pixelIdx];

                module.HEAPU8[dstPtr + dstIdx + 0] = r;
                module.HEAPU8[dstPtr + dstIdx + 1] = g;
                module.HEAPU8[dstPtr + dstIdx + 2] = 0; // B = 0
                module.HEAPU8[dstPtr + dstIdx + 3] = 255; // A = 255
              }
            }
          }
        }
      }
    } finally {
      if (redBlock !== 0) module._free(redBlock);
      if (greenBlock !== 0) module._free(greenBlock);
    }
  }

  /**
   * Copy a 4x4 block to the output image
   */
  private copyBlockToImage(
    module: BCNModuleType,
    blockPtr: number,
    dstPtr: number,
    blockX: number,
    blockY: number,
    width: number,
    height: number
  ): void {
    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const x = blockX * 4 + px;
        const y = blockY * 4 + py;

        if (x < width && y < height) {
          const srcIdx = (py * 4 + px) * 4;
          const dstIdx = (y * width + x) * 4;

          module.HEAPU8[dstPtr + dstIdx + 0] = module.HEAPU8[blockPtr + srcIdx + 0];
          module.HEAPU8[dstPtr + dstIdx + 1] = module.HEAPU8[blockPtr + srcIdx + 1];
          module.HEAPU8[dstPtr + dstIdx + 2] = module.HEAPU8[blockPtr + srcIdx + 2];
          module.HEAPU8[dstPtr + dstIdx + 3] = module.HEAPU8[blockPtr + srcIdx + 3];
        }
      }
    }
  }
}

// 默认导出实例（用于注册表自动注册）
export default new BCNDecompressor();
