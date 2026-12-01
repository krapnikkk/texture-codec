/**
 * KTX 1.0 Decoder
 *
 * Decodes KTX container format and decompresses texture data
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import { decompressByFormat } from '../codecs/decompress-service';
import { KTXProtocol } from '../../core/index';
import { getKTXModule } from '../wasm/codec-runtime';
import type { TextureAsset, TextureDimension, TextureLayer } from '../../core/index';

export class KTXDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'KTX';
  }

  getExtension(): string {
    return '.ktx';
  }

  validate(fileData: Uint8Array): boolean {
    return KTXProtocol.validate(fileData);
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    if (!this.validate(fileData)) {
      throw new Error('Invalid KTX file format');
    }

    // Parse KTX header
    const header = KTXProtocol.parseHeader(fileData);
    if (header.numberOfArrayElements !== 0 || header.numberOfFaces !== 1) {
      throw new Error(
        'Unsupported KTX preview topology: arrays and cubemaps require decodeAsset'
      );
    }
    const formatInfo = KTXProtocol.getFormatInfo(header.glInternalFormat);

    // Extract compressed texture data (mipmap level 0)
    const compressedData = KTXProtocol.extractTextureData(fileData, 0);

    const decompressed = await decompressByFormat(compressedData, {
      format: formatInfo.name,
      width: header.pixelWidth,
      height: header.pixelHeight,
    });

    return {
      width: header.pixelWidth,
      height: header.pixelHeight,
      format: `KTX (${formatInfo.name})`,
      data: decompressed.data,
      metadata: {
        pixelFormat: formatInfo.name,
        colorSpace:
          formatInfo.colorSpace ?? (formatInfo.name.includes('SRGB') ? 'srgb' : 'linear'),
        channelType:
          formatInfo.channelType ?? (formatInfo.name.includes('SIGNED') ? 'snorm' : 'unorm'),
        topology: '2d',
        mipLevelCount: Math.max(1, header.numberOfMipmapLevels),
        decodedLevel: 0,
      },
    };
  }

  async decodeAsset(fileData: Uint8Array): Promise<TextureAsset> {
    if (!this.validate(fileData)) {
      throw new Error('Invalid KTX file format');
    }

    const header = KTXProtocol.parseHeader(fileData);
    const formatInfo = KTXProtocol.getFormatInfo(header.glInternalFormat);
    if (formatInfo.algorithm === 'Unknown') {
      throw new Error(
        `Unsupported KTX internal format: 0x${header.glInternalFormat.toString(16)}`
      );
    }
    const mipLevelCount = Math.max(1, header.numberOfMipmapLevels);
    const layerCount = Math.max(1, header.numberOfArrayElements);
    const faceCount = header.numberOfFaces;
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
      const layers: TextureLayer[] = [];
      for (let layer = 0; layer < layerCount; layer += 1) {
        const faces = [];
        for (let face = 0; face < faceCount; face += 1) {
          const levels = [];
          for (let level = 0; level < mipLevelCount; level += 1) {
            const width = Math.max(1, Math.floor(header.pixelWidth / 2 ** level));
            const height = Math.max(1, Math.floor(header.pixelHeight / 2 ** level));
            const image = texture.getImage(level, layer, face);
            if (!image || image.byteLength === 0) {
              throw new Error(
                `KTX getImage returned empty data: mip=${level}, layer=${layer}, face=${face}`
              );
            }
            const expectedByteLength = KTXProtocol.calculateCompressedSize(
              width,
              height,
              header.glInternalFormat
            );
            if (image.byteLength !== expectedByteLength) {
              throw new Error(
                `KTX subresource size mismatch: mip=${level}, layer=${layer}, face=${face}, ` +
                  `expected=${expectedByteLength}, actual=${image.byteLength}`
              );
            }
            levels.push({
              level,
              width,
              height,
              depth: 1,
              pixelFormat: 'rgba8' as const,
              data: await this.decodeSubresource(
                new Uint8Array(image),
                width,
                height,
                formatInfo.name
              ),
            });
          }
          faces.push({ face, levels });
        }
        layers.push({ layer, faces });
      }

      const colorSpace =
        formatInfo.colorSpace ?? (formatInfo.name.includes('SRGB') ? 'srgb' : 'linear');
      const channelType =
        formatInfo.channelType ?? (formatInfo.name.includes('SIGNED') ? 'snorm' : 'unorm');
      return {
        container: 'ktx',
        dimension,
        sourceFormat: `KTX (${formatInfo.name})`,
        pixelFormat: formatInfo.name,
        colorSpace,
        channelType,
        alphaMode: formatInfo.hasAlpha ? 'straight' : 'opaque',
        semantic: 'unknown',
        sourceMipLevelCount: mipLevelCount,
        completeness: 'complete',
        layers,
        metadata: {
          pixelFormat: formatInfo.name,
          colorSpace,
          channelType,
          topology: dimension,
          mipLevelCount,
          layerCount,
          faceCount,
        },
        rawMetadata: new Map(),
      };
    } finally {
      texture.delete();
    }
  }

  private async decodeSubresource(
    payload: Uint8Array,
    width: number,
    height: number,
    format: string
  ): Promise<Uint8Array> {
    if (format.startsWith('PVRTC_')) {
      if (format.includes('2BPP')) {
        throw new Error(`Unsupported KTX pixel format: ${format}`);
      }
      const physicalWidth = Math.max(8, width);
      const physicalHeight = Math.max(8, height);
      if (physicalWidth !== physicalHeight) {
        throw new Error(
          `KTX PVRTC4 decode requires square physical dimensions, got ${physicalWidth}x${physicalHeight}`
        );
      }
      const decoded = await decompressByFormat(payload, {
        format,
        width: physicalWidth,
        height: physicalHeight,
      });
      if (physicalWidth === width && physicalHeight === height) {
        return decoded.data;
      }
      const cropped = new Uint8Array(width * height * 4);
      for (let row = 0; row < height; row += 1) {
        const sourceOffset = row * physicalWidth * 4;
        cropped.set(
          decoded.data.subarray(sourceOffset, sourceOffset + width * 4),
          row * width * 4
        );
      }
      return cropped;
    }

    return (
      await decompressByFormat(payload, {
        format,
        width,
        height,
      })
    ).data;
  }
}
