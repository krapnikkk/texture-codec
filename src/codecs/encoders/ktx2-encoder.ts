/**
 * KTX2 Encoder
 *
 * ETC1S/UASTC go through the Basis Universal encoder; BC6H/RGBA16F/RGBA32F
 * payloads are written into the container with libktx.
 */

import { BaseEncoder } from '../../core/index';
import type { EncodeOptions, EncodeResult } from '../../core/index';
import type { ImageData, SourceImageData } from '../../core/index';
import { compressByFormat } from '../codecs/codec-service';
import { getTextureFormatDescriptor } from '../../core/index';
import {
  convertRgba8ToFloatRgba,
  packFloat32RgbaToFloat16Bytes,
} from '../../core/index';
import { getKTXModule, type KTXModule } from '../wasm/codec-runtime';
import { BasisEncoder } from './basis-encoder';

export interface KTX2EncodeOptions extends EncodeOptions {
  format?: 'ETC1S' | 'UASTC' | 'BC6H' | 'RGBA16F' | 'RGBA32F';
  qualityLevel?: number;
  compressionLevel?: number;
  colorSpace?: 'srgb' | 'linear';
  mipRenormalize?: boolean;
}

function enumValue(value: number | { value: number }): number {
  if (typeof value === 'number') {
    return value;
  }
  return value.value;
}

function isSuccess(module: KTXModule, code: number | { value: number }): boolean {
  return enumValue(code) === enumValue(module.error_code.SUCCESS);
}

function resolveVkFormat(
  module: KTXModule,
  format: NonNullable<KTX2EncodeOptions['format']>
): number | { value: number } {
  const descriptor = getTextureFormatDescriptor(format);
  for (const variant of descriptor?.vkFormats ?? []) {
    const value = module.VkFormat[variant.key as keyof KTXModule['VkFormat']];
    if (value !== undefined) {
      return value;
    }
  }
  throw new Error(`libktx VkFormat does not expose a registered mapping for ${format}`);
}

export class KTX2Encoder extends BaseEncoder {
  private readonly basisEncoder = new BasisEncoder();

  getFormatName(): string {
    return 'KTX2';
  }

  getExtension(): string {
    return '.ktx2';
  }

  async encode(imageData: ImageData, options: KTX2EncodeOptions = {}): Promise<EncodeResult> {
    this.validateImageData(imageData);
    if (options.format === 'BC6H') {
      return this.encodeBc6hKtx2(
        imageData.width,
        imageData.height,
        convertRgba8ToFloatRgba(imageData.data, imageData.width, imageData.height),
        this.resolveBc6hQuality(options)
      );
    }

    if (options.format === 'RGBA16F') {
      return this.encodeTypedKtx2(
        imageData.width,
        imageData.height,
        packFloat32RgbaToFloat16Bytes(
          convertRgba8ToFloatRgba(imageData.data, imageData.width, imageData.height),
          imageData.width,
          imageData.height
        ),
        'RGBA16F'
      );
    }

    if (options.format === 'RGBA32F') {
      return this.encodeTypedKtx2(
        imageData.width,
        imageData.height,
        new Uint8Array(
          convertRgba8ToFloatRgba(imageData.data, imageData.width, imageData.height).buffer
        ),
        'RGBA32F'
      );
    }

    return this.encodeWithBasis(imageData, options);
  }

  supportsSourceEncode(
    sourceImageData: SourceImageData,
    options?: Record<string, unknown>
  ): boolean {
    const format = options?.format;
    return (
      (format === 'BC6H' || format === 'RGBA16F' || format === 'RGBA32F') &&
      sourceImageData.pixelFormat === 'rgba32f' &&
      sourceImageData.dynamicRange === 'hdr'
    );
  }

  async encodeSource(
    sourceImageData: SourceImageData,
    options: KTX2EncodeOptions | Record<string, unknown> = {}
  ): Promise<EncodeResult> {
    const ktx2Options = options as KTX2EncodeOptions;
    if (
      ktx2Options.format !== 'BC6H' &&
      ktx2Options.format !== 'RGBA16F' &&
      ktx2Options.format !== 'RGBA32F'
    ) {
      throw new Error('KTX2 source-aware encode currently supports only BC6H/RGBA16F/RGBA32F output');
    }

    if (
      sourceImageData.pixelFormat !== 'rgba32f' ||
      !(sourceImageData.data instanceof Float32Array)
    ) {
      throw new Error('KTX2 RGBA32F encode requires rgba32f source input');
    }

    if (ktx2Options.format === 'BC6H') {
      return this.encodeBc6hKtx2(
        sourceImageData.width,
        sourceImageData.height,
        sourceImageData.data,
        this.resolveBc6hQuality(ktx2Options)
      );
    }

    if (ktx2Options.format === 'RGBA16F') {
      return this.encodeTypedKtx2(
        sourceImageData.width,
        sourceImageData.height,
        packFloat32RgbaToFloat16Bytes(
          sourceImageData.data,
          sourceImageData.width,
          sourceImageData.height
        ),
        'RGBA16F'
      );
    }

    return this.encodeTypedKtx2(
      sourceImageData.width,
      sourceImageData.height,
      new Uint8Array(
        sourceImageData.data.buffer,
        sourceImageData.data.byteOffset,
        sourceImageData.data.byteLength
      ),
      'RGBA32F'
    );
  }

  private resolveBc6hQuality(options: KTX2EncodeOptions): 'fast' | 'low' | 'medium' | 'high' | 'best' {
    if (options.qualityLevel !== undefined) {
      if (options.qualityLevel <= 6) return 'fast';
      if (options.qualityLevel <= 9) return 'low';
      if (options.qualityLevel <= 12) return 'medium';
      if (options.qualityLevel <= 15) return 'high';
      return 'best';
    }

    switch (options.quality) {
      case 'fast':
      case 'low':
        return 'fast';
      case 'high':
      case 'thorough':
      case 'verythorough':
        return 'high';
      case 'best':
      case 'exhaustive':
        return 'best';
      default:
        return 'medium';
    }
  }

  private async encodeWithBasis(
    imageData: ImageData,
    options: KTX2EncodeOptions
  ): Promise<EncodeResult> {
    const basisFormat = options.format === 'ETC1S' ? 'ETC1S' : 'UASTC';
    const mappedQuality: 'fast' | 'normal' | 'high' =
      options.quality === 'low'
        ? 'fast'
        : options.quality === 'high' || options.quality === 'best'
          ? 'high'
          : 'normal';
    const uastcPackLevel =
      options.qualityLevel ??
      (options.quality === 'low' || options.quality === 'fast'
        ? 0
        : options.quality === 'high'
          ? 3
          : options.quality === 'best'
            ? 4
            : 2);

    return this.basisEncoder.encode(imageData, {
      format: basisFormat,
      ...(basisFormat === 'ETC1S'
        ? {
            quality: mappedQuality,
            qualityLevel: options.qualityLevel,
            compressionLevel: options.compressionLevel,
          }
        : {
            uastcPackLevel,
          }),
      generateMipmaps: options.generateMipmaps,
      colorSpace: options.colorSpace,
      mipRenormalize: options.mipRenormalize,
      outputKTX2: true,
      yFlip: false,
    });
  }

  private async encodeTypedKtx2(
    width: number,
    height: number,
    rawBytes: Uint8Array,
    format: 'BC6H' | 'RGBA16F' | 'RGBA32F'
  ): Promise<EncodeResult> {
    const module = await getKTXModule();

    const createInfo = new module.textureCreateInfo();
    createInfo.baseWidth = width;
    createInfo.baseHeight = height;
    createInfo.baseDepth = 1;
    createInfo.numDimensions = 2;
    createInfo.numLevels = 1;
    createInfo.numLayers = 1;
    createInfo.numFaces = 1;
    createInfo.isArray = false;
    createInfo.generateMipmaps = false;
    createInfo.vkFormat = resolveVkFormat(module, format);

    let texture: InstanceType<KTXModule['texture']>;
    try {
      texture = new module.texture(createInfo, module.TextureCreateStorageEnum.ALLOC_STORAGE);
    } catch {
      texture = new module.texture(createInfo);
    }

    try {
      const copyResult = texture.setImageFromMemory(0, 0, 0, rawBytes);
      if (!isSuccess(module, copyResult)) {
        throw new Error(`setImageFromMemory failed: ${enumValue(copyResult)}`);
      }

      const bytes = texture.writeToMemory();
      if (!bytes || bytes.length === 0) {
        throw new Error('writeToMemory returned empty KTX2 data');
      }

      return {
        data: new Uint8Array(bytes),
        width,
        height,
        format: `KTX2 (${format})`,
      };
    } finally {
      texture.delete();
    }
  }

  private async encodeBc6hKtx2(
    width: number,
    height: number,
    floatRgbaData: Float32Array,
    quality: 'fast' | 'low' | 'medium' | 'high' | 'best'
  ): Promise<EncodeResult> {
    const compressed = await compressByFormat(
      {
        width,
        height,
        data: new Uint8Array(0),
      },
      {
        format: 'BC6H',
        quality,
        floatRgbaData,
      }
    );

    return this.encodeTypedKtx2(width, height, compressed.data, 'BC6H');
  }
}
