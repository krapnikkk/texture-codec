/**
 * KTX2 Decoder (libktx)
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import type { TextureAsset, TextureDimension, TextureLayer } from '../../core/index';
import { decompressByFormat } from '../codecs/decompress-service';
import {
  TEXTURE_FORMAT_DESCRIPTORS,
  getTextureFormatDescriptor,
} from '../../core/index';
import { sourceImageDataToRgba8 } from '../../core/index';
import { unpackFloat16RgbaBytesToFloat32 } from '../../core/index';
import { getKTXModule, type KTXModule } from '../wasm/codec-runtime';
import { BasisDecoder } from './basis-decoder';
import {
  assertTextureDimensions,
  assertTextureFileSize,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

function enumValue(value: number | { value: number }): number {
  if (typeof value === 'number') {
    return value;
  }
  return value.value;
}

function isSuccess(module: KTXModule, code: number | { value: number }): boolean {
  return enumValue(code) === enumValue(module.error_code.SUCCESS);
}

function isVkFormat(
  module: KTXModule,
  actual: number | { value: number } | undefined,
  expectedKey: keyof KTXModule['VkFormat']
): boolean {
  const expected = module.VkFormat[expectedKey];
  if (expected === undefined || actual === undefined) {
    return false;
  }

  return enumValue(actual) === enumValue(expected);
}

function resolveRawFormat(
  module: KTXModule,
  vkFormat: number | { value: number } | undefined
): string | null {
  for (const descriptor of TEXTURE_FORMAT_DESCRIPTORS) {
    if (
      descriptor.bytesPerTexel !== undefined &&
      descriptor.vkFormats?.some(({ key }) =>
        isVkFormat(module, vkFormat, key as keyof KTXModule['VkFormat'])
      )
    ) {
      return descriptor.id;
    }
  }

  return null;
}

function bytesPerPixelForRawFormat(format: string): number | null {
  return getTextureFormatDescriptor(format)?.bytesPerTexel ?? null;
}

export interface Ktx2BlockFormatInfo {
  codecFormat: string;
  pixelFormat: string;
  colorSpace: 'linear' | 'srgb';
  channelType: 'unorm' | 'ufloat';
}

export function resolveKtx2BlockFormatInfo(
  module: KTXModule,
  vkFormat: number | { value: number } | undefined
): Ktx2BlockFormatInfo | null {
  for (const descriptor of TEXTURE_FORMAT_DESCRIPTORS) {
    if (!descriptor.block || !descriptor.codec) {
      continue;
    }
    for (const variant of descriptor.vkFormats ?? []) {
      if (
        (variant.channelType === 'unorm' || variant.channelType === 'ufloat') &&
        isVkFormat(module, vkFormat, variant.key as keyof KTXModule['VkFormat'])
      ) {
        return {
          codecFormat: descriptor.id,
          pixelFormat: variant.pixelFormat,
          colorSpace: variant.colorSpace,
          channelType: variant.channelType,
        };
      }
    }
  }

  return null;
}

export function resolveKtx2BlockFormat(
  module: KTXModule,
  vkFormat: number | { value: number } | undefined
): string | null {
  return resolveKtx2BlockFormatInfo(module, vkFormat)?.codecFormat ?? null;
}

export function getExpectedKtx2BlockPayloadSize(
  format: string,
  width: number,
  height: number
): number {
  const block = getTextureFormatDescriptor(format)?.block;
  if (!block) {
    throw new Error(`Unsupported KTX2 block format: ${format}`);
  }
  const blocksX = Math.max(1, checkedCeilDiv(width, block.width, 'KTX2 block count X'));
  const blocksY = Math.max(1, checkedCeilDiv(height, block.height, 'KTX2 block count Y'));
  const blockCount = checkedMultiply(blocksX, blocksY, 'KTX2 block count');
  return checkedMultiply(blockCount, block.bytes, 'KTX2 block payload byte length');
}

function swizzleBgraToRgba(data: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    rgba[i] = data[i + 2];
    rgba[i + 1] = data[i + 1];
    rgba[i + 2] = data[i];
    rgba[i + 3] = data[i + 3];
  }
  return rgba;
}

function isKTX2(data: Uint8Array): boolean {
  if (data.length < 12) {
    return false;
  }

  return (
    data[0] === 0xab &&
    data[1] === 0x4b &&
    data[2] === 0x54 &&
    data[3] === 0x58 &&
    data[4] === 0x20 &&
    data[5] === 0x32 &&
    data[6] === 0x30 &&
    data[7] === 0xbb
  );
}

export interface Ktx2Topology {
  pixelWidth: number;
  pixelHeight: number;
  pixelDepth: number;
  layerCount: number;
  faceCount: number;
  levelCount: number;
}

export function parseKtx2Topology(data: Uint8Array): Ktx2Topology {
  if (data.length < 48) {
    throw new Error('Invalid KTX2 file: header is truncated');
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const topology = {
    pixelWidth: view.getUint32(20, true),
    pixelHeight: view.getUint32(24, true),
    pixelDepth: view.getUint32(28, true),
    layerCount: view.getUint32(32, true),
    faceCount: view.getUint32(36, true),
    levelCount: Math.max(1, view.getUint32(40, true)),
  };

  if (topology.pixelDepth !== 0) {
    throw new Error('Unsupported KTX2 topology: 3D textures require a volume decode API');
  }
  if (topology.faceCount !== 1 && topology.faceCount !== 6) {
    throw new Error(`Invalid KTX2 face count: ${topology.faceCount} (expected 1 or 6)`);
  }
  const maxMipLevels =
    Math.floor(Math.log2(Math.max(topology.pixelWidth, topology.pixelHeight))) + 1;
  if (topology.levelCount > maxMipLevels) {
    throw new Error(
      `Invalid KTX2 mip level count: ${topology.levelCount} exceeds ${maxMipLevels}`
    );
  }
  const subresourceCount = checkedMultiply(
    checkedMultiply(
      topology.levelCount,
      Math.max(1, topology.layerCount),
      'KTX2 subresource count'
    ),
    topology.faceCount,
    'KTX2 subresource count'
  );
  if (subresourceCount > 1_000_000) {
    throw new Error(`KTX2 subresource count exceeds 1000000: ${subresourceCount}`);
  }
  return topology;
}

function assertSupportedKtx2BlockChannelType(
  module: KTXModule,
  vkFormat: number | { value: number } | undefined
): void {
  for (const descriptor of TEXTURE_FORMAT_DESCRIPTORS) {
    for (const variant of descriptor.vkFormats ?? []) {
      if (
        (variant.channelType === 'snorm' || variant.channelType === 'float') &&
        isVkFormat(module, vkFormat, variant.key as keyof KTXModule['VkFormat'])
      ) {
        throw new Error(
          `Unsupported KTX2 pixel format: ${variant.pixelFormat} requires signed sample decoding`
        );
      }
    }
  }
}

function assertFiniteFloatData(data: Float32Array, label: string): void {
  for (const value of data) {
    if (!Number.isFinite(value)) {
      throw new Error(`${label} contains a non-finite sample`);
    }
  }
}

function unpackRGBA4444(data: Uint8Array, width: number, height: number): Uint8Array {
  const texels = checkedMultiply(width, height, 'KTX2 RGBA4444 texel count');
  const expected = checkedMultiply(texels, 2, 'KTX2 RGBA4444 byte length');
  if (data.length !== expected) {
    throw new Error(`RGBA4444 data size mismatch: expected=${expected}, actual=${data.length}`);
  }

  const out = new Uint8Array(checkedMultiply(texels, 4, 'KTX2 RGBA8 byte length'));
  for (let i = 0, j = 0; i < data.length; i += 2, j += 4) {
    const packed = data[i] | (data[i + 1] << 8);
    const r4 = (packed >> 12) & 0x0f;
    const g4 = (packed >> 8) & 0x0f;
    const b4 = (packed >> 4) & 0x0f;
    const a4 = packed & 0x0f;
    out[j] = (r4 << 4) | r4;
    out[j + 1] = (g4 << 4) | g4;
    out[j + 2] = (b4 << 4) | b4;
    out[j + 3] = (a4 << 4) | a4;
  }
  return out;
}

type Ktx2Texture = InstanceType<KTXModule['texture']>;
type BasisOutputFormat = 'rgba8' | 'rgba4444' | null;

interface DecodedKtx2Image {
  data: Uint8Array;
  format: string;
  pixelFormat: string;
  colorSpace: 'linear' | 'srgb' | 'unknown';
  channelType: 'unorm' | 'ufloat' | 'float';
}

export class KTX2Decoder extends BaseDecoder {
  private async tryBasisFallback(fileData: Uint8Array): Promise<DecodeResult | null> {
    try {
      const fallbackDecoder = new BasisDecoder();
      return await fallbackDecoder.decode(fileData);
    } catch {
      return null;
    }
  }

  getFormatName(): string {
    return 'KTX2';
  }

  getExtension(): string {
    return '.ktx2';
  }

  validate(fileData: Uint8Array): boolean {
    return isKTX2(fileData);
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    assertTextureFileSize(fileData, 'KTX2 file');
    if (!this.validate(fileData)) {
      throw new Error('Invalid KTX2 file format');
    }
    const topology = parseKtx2Topology(fileData);
    if (topology.layerCount !== 0 || topology.faceCount !== 1) {
      throw new Error('Unsupported KTX2 preview topology: arrays and cubemaps require decodeAsset');
    }

    const module = await getKTXModule();
    const texture = new module.texture(fileData);
    try {
      this.assertRuntimeDimensions(texture, topology);
      const basisOutputFormat = this.prepareBasisTranscode(module, texture);
      if (basisOutputFormat === 'fallback') {
        const fallback = await this.tryBasisFallback(fileData);
        if (fallback) {
          return fallback;
        }
        throw new Error('Basis payload could not be transcoded by libktx or Basis fallback');
      }
      if (
        basisOutputFormat === null &&
        !this.supportsDirectPixelDecode(module, texture)
      ) {
        const fallback = await this.tryBasisFallback(fileData);
        if (fallback) {
          return fallback;
        }
      }
      const decoded = await this.decodeImage(
        module,
        texture,
        topology.pixelWidth,
        topology.pixelHeight,
        0,
        0,
        0,
        basisOutputFormat
      );
      return {
        width: topology.pixelWidth,
        height: topology.pixelHeight,
        format: decoded.format,
        data: decoded.data,
        metadata: {
          pixelFormat: decoded.pixelFormat,
          colorSpace: decoded.colorSpace,
          channelType: decoded.channelType,
          topology: '2d',
          mipLevelCount: topology.levelCount,
          decodedLevel: 0,
        },
      };
    } finally {
      texture.delete();
    }
  }

  async decodeAsset(fileData: Uint8Array): Promise<TextureAsset> {
    assertTextureFileSize(fileData, 'KTX2 file');
    if (!this.validate(fileData)) {
      throw new Error('Invalid KTX2 file format');
    }
    const topology = parseKtx2Topology(fileData);
    const layerCount = Math.max(1, topology.layerCount);
    const faceCount = topology.faceCount;
    const dimension: TextureDimension =
      faceCount === 6
        ? layerCount === 1
          ? 'cube'
          : 'cube-array'
        : layerCount === 1
          ? '2d'
          : '2d-array';
    const module = await getKTXModule();
    const texture = new module.texture(fileData);

    try {
      this.assertRuntimeDimensions(texture, topology);
      const basisOutputFormat = this.prepareBasisTranscode(module, texture);
      if (basisOutputFormat === 'fallback') {
        if (layerCount !== 1 || faceCount !== 1) {
          throw new Error(
            'Basis-supercompressed KTX2 arrays and cubemaps require libktx transcoding'
          );
        }
        const fallback = await this.tryBasisFallback(fileData);
        if (!fallback) {
          throw new Error('Basis payload could not be transcoded by libktx or Basis fallback');
        }
        return this.buildBasisFallbackAsset(fallback, topology);
      }
      if (
        basisOutputFormat === null &&
        !this.supportsDirectPixelDecode(module, texture)
      ) {
        if (layerCount !== 1 || faceCount !== 1) {
          throw new Error(
            'KTX2 pixel format requires a fallback decoder that supports only one layer and one face'
          );
        }
        const fallback = await this.tryBasisFallback(fileData);
        if (fallback) {
          return this.buildBasisFallbackAsset(fallback, topology);
        }
      }

      const layers: TextureLayer[] = [];
      let firstImage: DecodedKtx2Image | null = null;
      for (let layer = 0; layer < layerCount; layer += 1) {
        const faces = [];
        for (let face = 0; face < faceCount; face += 1) {
          const levels = [];
          for (let level = 0; level < topology.levelCount; level += 1) {
            const width = Math.max(1, Math.floor(topology.pixelWidth / 2 ** level));
            const height = Math.max(1, Math.floor(topology.pixelHeight / 2 ** level));
            const decoded = await this.decodeImage(
              module,
              texture,
              width,
              height,
              level,
              layer,
              face,
              basisOutputFormat
            );
            firstImage ??= decoded;
            levels.push({
              level,
              width,
              height,
              depth: 1,
              pixelFormat: 'rgba8' as const,
              data: decoded.data,
            });
          }
          faces.push({ face, levels });
        }
        layers.push({ layer, faces });
      }
      if (!firstImage) {
        throw new Error('KTX2 asset contains no decodable subresources');
      }

      return {
        container: 'ktx2',
        dimension,
        sourceFormat: firstImage.format,
        pixelFormat: firstImage.pixelFormat,
        colorSpace: firstImage.colorSpace,
        channelType: firstImage.channelType,
        alphaMode: 'unknown',
        semantic: 'unknown',
        sourceMipLevelCount: topology.levelCount,
        completeness: 'complete',
        layers,
        metadata: {
          pixelFormat: firstImage.pixelFormat,
          colorSpace: firstImage.colorSpace,
          channelType: firstImage.channelType,
          topology: dimension,
          mipLevelCount: topology.levelCount,
          layerCount,
          faceCount,
        },
        rawMetadata: new Map(),
      };
    } finally {
      texture.delete();
    }
  }

  private assertRuntimeDimensions(texture: Ktx2Texture, topology: Ktx2Topology): void {
    const width = texture.baseWidth ?? 0;
    const height = texture.baseHeight ?? 0;
    if (width !== topology.pixelWidth || height !== topology.pixelHeight) {
      throw new Error(
        `KTX2 header/runtime dimension mismatch: header=${topology.pixelWidth}x${topology.pixelHeight}, runtime=${width}x${height}`
      );
    }
  }

  private supportsDirectPixelDecode(module: KTXModule, texture: Ktx2Texture): boolean {
    const vkFormat = texture.vkFormat as number | { value: number } | undefined;
    return (
      resolveKtx2BlockFormatInfo(module, vkFormat) !== null ||
      resolveRawFormat(module, vkFormat) !== null ||
      isVkFormat(module, vkFormat, 'B8G8R8A8_UNORM') ||
      isVkFormat(module, vkFormat, 'B8G8R8A8_SRGB') ||
      isVkFormat(module, vkFormat, 'R4G4B4A4_UNORM_PACK16') ||
      isVkFormat(module, vkFormat, 'B4G4R4A4_UNORM_PACK16')
    );
  }

  private prepareBasisTranscode(
    module: KTXModule,
    texture: Ktx2Texture
  ): BasisOutputFormat | 'fallback' {
    const vkFormat = texture.vkFormat as number | { value: number } | undefined;
    assertSupportedKtx2BlockChannelType(module, vkFormat);
    const isBasisPayload = enumValue(vkFormat ?? 0) === 0;
    if (!texture.needsTranscoding && !isBasisPayload) {
      return null;
    }

    const rgba32 = module.transcode_fmt.RGBA32;
    const rgba4444 = module.transcode_fmt.RGBA4444;
    if (rgba32 !== undefined) {
      const result = texture.transcodeBasis(rgba32, 0);
      if (isSuccess(module, result)) {
        return 'rgba8';
      }
      if (isBasisPayload) {
        return 'fallback';
      }
      throw new Error(`transcodeBasis(RGBA32) failed: ${enumValue(result)}`);
    }
    if (rgba4444 !== undefined) {
      const result = texture.transcodeBasis(rgba4444, 0);
      if (isSuccess(module, result)) {
        return 'rgba4444';
      }
      if (isBasisPayload) {
        return 'fallback';
      }
      throw new Error(`transcodeBasis(RGBA4444) failed: ${enumValue(result)}`);
    }
    throw new Error('libktx transcode_fmt missing RGBA32/RGBA4444');
  }

  private async decodeImage(
    module: KTXModule,
    texture: Ktx2Texture,
    width: number,
    height: number,
    level: number,
    layer: number,
    face: number,
    basisOutputFormat: BasisOutputFormat
  ): Promise<DecodedKtx2Image> {
    const { decodedBytes: rgbaExpectedSize } = assertTextureDimensions(
      width,
      height,
      1,
      4,
      'KTX2 texture'
    );
    const image = texture.getImage(level, layer, face);
    if (!image || image.length === 0) {
      throw new Error(
        `KTX2 getImage returned empty data: mip=${level}, layer=${layer}, face=${face}`
      );
    }
    const vkFormat = texture.vkFormat as number | { value: number } | undefined;

    if (basisOutputFormat === 'rgba8') {
      if (image.length !== rgbaExpectedSize) {
        throw new Error(
          `Basis RGBA8 payload size mismatch: expected=${rgbaExpectedSize}, actual=${image.length}`
        );
      }
      return {
        data: new Uint8Array(image),
        format: 'KTX2 (Basis RGBA8)',
        pixelFormat: 'Basis RGBA8',
        colorSpace: 'unknown',
        channelType: 'unorm',
      };
    }
    if (basisOutputFormat === 'rgba4444') {
      return {
        data: unpackRGBA4444(image, width, height),
        format: 'KTX2 (Basis RGBA4444)',
        pixelFormat: 'Basis RGBA4444',
        colorSpace: 'unknown',
        channelType: 'unorm',
      };
    }

    const blockFormatInfo = resolveKtx2BlockFormatInfo(module, vkFormat);
    const rawFormat = resolveRawFormat(module, vkFormat);
    if (blockFormatInfo) {
      const expectedSize = getExpectedKtx2BlockPayloadSize(
        blockFormatInfo.codecFormat,
        width,
        height
      );
      if (image.length !== expectedSize) {
        throw new Error(
          `${blockFormatInfo.codecFormat} block payload size mismatch: expected=${expectedSize}, actual=${image.length}`
        );
      }
      const decompressed = await decompressByFormat(new Uint8Array(image), {
        format: blockFormatInfo.codecFormat,
        width,
        height,
      });
      return {
        data: decompressed.data,
        format: `KTX2 (${blockFormatInfo.codecFormat})`,
        pixelFormat: blockFormatInfo.pixelFormat,
        colorSpace: blockFormatInfo.colorSpace,
        channelType: blockFormatInfo.channelType,
      };
    }

    if (
      isVkFormat(module, vkFormat, 'B8G8R8A8_UNORM') ||
      isVkFormat(module, vkFormat, 'B8G8R8A8_SRGB')
    ) {
      if (image.length !== rgbaExpectedSize) {
        throw new Error(
          `BGRA8 payload size mismatch: expected=${rgbaExpectedSize}, actual=${image.length}`
        );
      }
      const isSrgb = isVkFormat(module, vkFormat, 'B8G8R8A8_SRGB');
      return {
        data: swizzleBgraToRgba(new Uint8Array(image)),
        format: 'KTX2 (BGRA8)',
        pixelFormat: 'BGRA8',
        colorSpace: isSrgb ? 'srgb' : 'linear',
        channelType: 'unorm',
      };
    }
    if (isVkFormat(module, vkFormat, 'R4G4B4A4_UNORM_PACK16')) {
      return {
        data: unpackRGBA4444(image, width, height),
        format: 'KTX2 (RGBA4444)',
        pixelFormat: 'RGBA4444',
        colorSpace: 'linear',
        channelType: 'unorm',
      };
    }
    if (isVkFormat(module, vkFormat, 'B4G4R4A4_UNORM_PACK16')) {
      throw new Error('Unsupported KTX2 pixel format: B4G4R4A4_UNORM_PACK16');
    }
    if (!rawFormat) {
      throw new Error(
        `Unsupported KTX2 vkFormat=${enumValue(vkFormat ?? 0)}, payloadBytes=${image.length}`
      );
    }

    const bytesPerPixel = bytesPerPixelForRawFormat(rawFormat);
    if (bytesPerPixel === null) {
      throw new Error(`Unsupported KTX2 raw pixel format: ${rawFormat}`);
    }
    const expectedSize = checkedMultiply(
      checkedMultiply(width, height, 'KTX2 texel count'),
      bytesPerPixel,
      'KTX2 raw payload byte length'
    );
    if (image.length !== expectedSize) {
      throw new Error(
        `${rawFormat} payload size mismatch: expected=${expectedSize}, actual=${image.length}`
      );
    }

    let rgba: Uint8Array;
    if (rawFormat === 'RGBA8') {
      rgba = new Uint8Array(image);
    } else if (rawFormat === 'RGBA16F') {
      const floatData = unpackFloat16RgbaBytesToFloat32(new Uint8Array(image), width, height);
      assertFiniteFloatData(floatData, 'KTX2 RGBA16F payload');
      rgba = (
        await sourceImageDataToRgba8(
          {
            width,
            height,
            pixelFormat: 'rgba32f',
            dynamicRange: 'hdr',
            data: floatData,
          },
          { toneMapping: 'neutral', exposure: 1 }
        )
      ).data;
    } else if (rawFormat === 'RGBA32F') {
      const floatData = new Float32Array(image.slice().buffer);
      assertFiniteFloatData(floatData, 'KTX2 RGBA32F payload');
      rgba = (
        await sourceImageDataToRgba8(
          {
            width,
            height,
            pixelFormat: 'rgba32f',
            dynamicRange: 'hdr',
            data: floatData,
          },
          { toneMapping: 'neutral', exposure: 1 }
        )
      ).data;
    } else {
      rgba = (
        await decompressByFormat(new Uint8Array(image), {
          format: rawFormat,
          width,
          height,
        })
      ).data;
    }

    const isSrgb =
      isVkFormat(module, vkFormat, 'R8_SRGB') ||
      isVkFormat(module, vkFormat, 'R8G8_SRGB') ||
      isVkFormat(module, vkFormat, 'R8G8B8_SRGB') ||
      isVkFormat(module, vkFormat, 'R8G8B8A8_SRGB');
    return {
      data: rgba,
      format: `KTX2 (${rawFormat})`,
      pixelFormat: rawFormat,
      colorSpace: isSrgb ? 'srgb' : 'linear',
      channelType: rawFormat.endsWith('F') ? 'float' : 'unorm',
    };
  }

  private buildBasisFallbackAsset(
    decoded: DecodeResult,
    topology: Ktx2Topology
  ): TextureAsset {
    const levels = [
      {
        level: 0,
        width: decoded.width,
        height: decoded.height,
        depth: 1,
        pixelFormat: 'rgba8' as const,
        data: decoded.data,
      },
      ...(decoded.mipmaps ?? []).map((mip, index) => ({
        level: index + 1,
        width: mip.width,
        height: mip.height,
        depth: 1,
        pixelFormat: 'rgba8' as const,
        data: mip.data,
      })),
    ];
    const metadata = decoded.metadata ?? {};
    const colorSpace = metadata.colorSpace === 'linear' || metadata.colorSpace === 'srgb'
      ? metadata.colorSpace
      : 'unknown';
    return {
      container: 'ktx2',
      dimension: '2d',
      sourceFormat: decoded.format,
      pixelFormat: typeof metadata.pixelFormat === 'string' ? metadata.pixelFormat : decoded.format,
      colorSpace,
      channelType: 'unorm',
      alphaMode: 'unknown',
      semantic: 'unknown',
      sourceMipLevelCount: topology.levelCount,
      completeness: levels.length >= topology.levelCount
        ? 'complete'
        : levels.length === 1
          ? 'base-level-only'
          : 'partial-mip-chain',
      layers: [{ layer: 0, faces: [{ face: 0, levels }] }],
      metadata: {
        ...metadata,
        topology: '2d',
        mipLevelCount: topology.levelCount,
        layerCount: 1,
        faceCount: 1,
      },
      rawMetadata: new Map(),
    };
  }
}
