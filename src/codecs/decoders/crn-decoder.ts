import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { BCNDecompressor } from '../decompressors/bcn-decompressor';

const bcnDecompressor = /*#__PURE__*/ new BCNDecompressor();
import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import type { TextureAsset, TextureLayer } from '../../core/index';
import { assertWasmAllocation, getCrunchDecoderModule, wrapCodecError } from '../wasm/codec-runtime';
import {
  assertAllocationByteLength,
  assertTextureDimensions,
  assertTextureFileSize,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

const CRN_MIN_HEADER_SIZE = 62;
const CRN_SIGNATURE_H = 0x48; // 'H'
const CRN_SIGNATURE_X = 0x78; // 'x'

// See third_party/crunch/inc/crnlib.h enum crn_format
export interface CrnFormatMapping {
  bcnFormat: 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5';
  swapRedGreen: boolean;
}

const CRN_FORMAT_MAP: Record<number, CrnFormatMapping> = {
  0: { bcnFormat: 'BC1', swapRedGreen: false }, // cCRNFmtDXT1
  1: { bcnFormat: 'BC2', swapRedGreen: false }, // cCRNFmtDXT3
  2: { bcnFormat: 'BC3', swapRedGreen: false }, // cCRNFmtDXT5
  7: { bcnFormat: 'BC5', swapRedGreen: false }, // cCRNFmtDXN_XY
  8: { bcnFormat: 'BC5', swapRedGreen: true }, // cCRNFmtDXN_YX
  9: { bcnFormat: 'BC4', swapRedGreen: false }, // cCRNFmtDXT5A
};

export function resolveCrnFormat(crnFormat: number): CrnFormatMapping {
  if (crnFormat >= 3 && crnFormat <= 6) {
    throw new Error(
      `[CRN] decode failed: DXT5 swizzle format ${crnFormat} requires explicit channel reconstruction`
    );
  }
  if (crnFormat === 10) {
    throw new Error('[CRN] decode failed: unsupported format=ETC1');
  }

  const mapped = CRN_FORMAT_MAP[crnFormat];
  if (!mapped) {
    throw new Error(`[CRN] decode failed: unsupported CRN format=${crnFormat}`);
  }
  return mapped;
}

export class CRNDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'CRN';
  }

  getExtension(): string {
    return '.crn';
  }

  validate(fileData: Uint8Array): boolean {
    return (
      fileData.length >= CRN_MIN_HEADER_SIZE &&
      fileData[0] === CRN_SIGNATURE_H &&
      fileData[1] === CRN_SIGNATURE_X
    );
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    assertTextureFileSize(fileData, 'CRN file');
    if (!this.validate(fileData)) {
      throw new Error('Invalid CRN file format');
    }

    const module = await getCrunchDecoderModule();
    const srcPtr = module._malloc(fileData.length);
    assertWasmAllocation(srcPtr, fileData.length, 'CRN source');

    try {
      module.HEAPU8.set(fileData, srcPtr);

      const width = module._crn_get_width(srcPtr, fileData.length);
      const height = module._crn_get_height(srcPtr, fileData.length);
      const levels = module._crn_get_levels(srcPtr, fileData.length);
      const faces = module._tco_crn_get_faces(srcPtr, fileData.length);
      const crnFormat = module._crn_get_dxt_format(srcPtr, fileData.length);
      const bytesPerBlock = module._crn_get_bytes_per_block(srcPtr, fileData.length);
      const dxtSize = module._crn_get_uncompressed_size(srcPtr, fileData.length, 0);

      if (width <= 0 || height <= 0 || levels <= 0 || faces <= 0 || dxtSize <= 0) {
        throw new Error('[CRN] decode failed: invalid metadata');
      }
      if (faces !== 1) {
        throw new Error('[CRN] preview decode supports only one face; use decodeAsset for cubemaps');
      }
      assertTextureDimensions(width, height, 1, 4, 'CRN texture');
      assertAllocationByteLength(dxtSize, 'CRN decompressed block payload');

      const { bcnFormat, swapRedGreen } = resolveCrnFormat(crnFormat);
      const expectedBytesPerBlock = bcnFormat === 'BC1' || bcnFormat === 'BC4' ? 8 : 16;
      if (bytesPerBlock !== expectedBytesPerBlock) {
        throw new Error(
          `[CRN] decode failed: block size mismatch, format=${bcnFormat}, expected=${expectedBytesPerBlock}, actual=${bytesPerBlock}`
        );
      }
      const expectedDxtSize = checkedMultiply(
        checkedMultiply(
          checkedCeilDiv(width, 4, 'CRN block count X'),
          checkedCeilDiv(height, 4, 'CRN block count Y'),
          'CRN block count'
        ),
        bytesPerBlock,
        'CRN decompressed block byte length'
      );
      if (dxtSize !== expectedDxtSize) {
        throw new Error(
          `[CRN] decode failed: level-0 payload size mismatch, expected=${expectedDxtSize}, actual=${dxtSize}`
        );
      }
      const dxtPtr = module._malloc(dxtSize);
      assertWasmAllocation(dxtPtr, dxtSize, 'CRN decompressed block payload');
      try {
        module._crn_decompress(srcPtr, fileData.length, dxtPtr, dxtSize, 0, 1);
        const dxtData = new Uint8Array(dxtSize);
        dxtData.set(module.HEAPU8.subarray(dxtPtr, dxtPtr + dxtSize));

        const decompressed = await decompressWithDecompressor(bcnDecompressor, dxtData, {
          format: bcnFormat,
          width,
          height,
        });

        const rgba = decompressed.data;
        if (swapRedGreen) {
          for (let offset = 0; offset < rgba.length; offset += 4) {
            const red = rgba[offset];
            rgba[offset] = rgba[offset + 1];
            rgba[offset + 1] = red;
          }
        }

        return {
          width,
          height,
          format: `CRN (${bcnFormat}, mip=${levels})`,
          data: rgba,
          metadata: {
            pixelFormat: bcnFormat,
            colorSpace: 'unknown',
            channelType: 'unorm',
            topology: '2d',
            mipLevelCount: levels,
            decodedLevel: 0,
            channelOrder: swapRedGreen ? 'YX restored to XY' : 'native',
            sourceChannel: crnFormat === 9 ? 'alpha visualized as grayscale' : undefined,
          },
        };
      } finally {
        module._free(dxtPtr);
      }
    } catch (error) {
      wrapCodecError('CRN', 'decompress', error);
    } finally {
      module._free(srcPtr);
    }
  }

  async decodeAsset(fileData: Uint8Array): Promise<TextureAsset> {
    assertTextureFileSize(fileData, 'CRN file');
    if (!this.validate(fileData)) {
      throw new Error('Invalid CRN file format');
    }

    const module = await getCrunchDecoderModule();
    const srcPtr = module._malloc(fileData.length);
    assertWasmAllocation(srcPtr, fileData.length, 'CRN source');

    try {
      module.HEAPU8.set(fileData, srcPtr);
      const width = module._crn_get_width(srcPtr, fileData.length);
      const height = module._crn_get_height(srcPtr, fileData.length);
      const levelCount = module._crn_get_levels(srcPtr, fileData.length);
      const faceCount = module._tco_crn_get_faces(srcPtr, fileData.length);
      const crnFormat = module._crn_get_dxt_format(srcPtr, fileData.length);
      const bytesPerBlock = module._crn_get_bytes_per_block(srcPtr, fileData.length);
      if (
        width <= 0 ||
        height <= 0 ||
        levelCount <= 0 ||
        (faceCount !== 1 && faceCount !== 6)
      ) {
        throw new Error('[CRN] decode failed: invalid asset metadata');
      }

      const { bcnFormat, swapRedGreen } = resolveCrnFormat(crnFormat);
      const expectedBytesPerBlock = bcnFormat === 'BC1' || bcnFormat === 'BC4' ? 8 : 16;
      if (bytesPerBlock !== expectedBytesPerBlock) {
        throw new Error(
          `[CRN] decode failed: block size mismatch, format=${bcnFormat}, expected=${expectedBytesPerBlock}, actual=${bytesPerBlock}`
        );
      }

      const faceLevels = Array.from({ length: faceCount }, () => [] as TextureLayer['faces'][number]['levels']);
      for (let level = 0; level < levelCount; level += 1) {
        const mipWidth = Math.max(1, Math.floor(width / 2 ** level));
        const mipHeight = Math.max(1, Math.floor(height / 2 ** level));
        const faceByteLength = checkedMultiply(
          checkedMultiply(
            checkedCeilDiv(mipWidth, 4, 'CRN block count X'),
            checkedCeilDiv(mipHeight, 4, 'CRN block count Y'),
            'CRN block count'
          ),
          bytesPerBlock,
          'CRN face block byte length'
        );
        const allFacesByteLength = checkedMultiply(
          faceByteLength,
          faceCount,
          'CRN mip face payload byte length'
        );
        assertAllocationByteLength(allFacesByteLength, 'CRN mip face payload');
        const dxtPtr = module._malloc(allFacesByteLength);
        assertWasmAllocation(dxtPtr, allFacesByteLength, 'CRN mip face payload');
        try {
          const success = module._tco_crn_decompress_level_faces(
            srcPtr,
            fileData.length,
            dxtPtr,
            allFacesByteLength,
            level
          );
          if (success !== 1) {
            throw new Error(`[CRN] decode failed: mip ${level} face unpack failed`);
          }
          for (let face = 0; face < faceCount; face += 1) {
            const faceStart = dxtPtr + face * faceByteLength;
            const dxtData = new Uint8Array(faceByteLength);
            dxtData.set(module.HEAPU8.subarray(faceStart, faceStart + faceByteLength));
            const decompressed = await decompressWithDecompressor(bcnDecompressor, dxtData, {
              format: bcnFormat,
              width: mipWidth,
              height: mipHeight,
            });
            this.restoreCrnChannelOrder(decompressed.data, swapRedGreen);
            faceLevels[face].push({
              level,
              width: mipWidth,
              height: mipHeight,
              depth: 1,
              pixelFormat: 'rgba8',
              data: decompressed.data,
            });
          }
        } finally {
          module._free(dxtPtr);
        }
      }

      const layers: TextureLayer[] = [
        {
          layer: 0,
          faces: faceLevels.map((levels, face) => ({ face, levels })),
        },
      ];
      return {
        container: 'crn',
        dimension: faceCount === 6 ? 'cube' : '2d',
        sourceFormat: `CRN (${bcnFormat})`,
        pixelFormat: bcnFormat,
        colorSpace: 'unknown',
        channelType: 'unorm',
        alphaMode: 'unknown',
        semantic: 'unknown',
        sourceMipLevelCount: levelCount,
        completeness: 'complete',
        layers,
        metadata: {
          pixelFormat: bcnFormat,
          colorSpace: 'unknown',
          channelType: 'unorm',
          topology: faceCount === 6 ? 'cube' : '2d',
          mipLevelCount: levelCount,
          layerCount: 1,
          faceCount,
          channelOrder: swapRedGreen ? 'YX restored to XY' : 'native',
          sourceChannel: crnFormat === 9 ? 'alpha visualized as grayscale' : undefined,
        },
        rawMetadata: new Map(),
      };
    } catch (error) {
      wrapCodecError('CRN', 'decompress', error);
    } finally {
      module._free(srcPtr);
    }
  }

  private restoreCrnChannelOrder(rgba: Uint8Array, swapRedGreen: boolean): void {
    if (!swapRedGreen) {
      return;
    }
    for (let offset = 0; offset < rgba.length; offset += 4) {
      const red = rgba[offset];
      rgba[offset] = rgba[offset + 1];
      rgba[offset + 1] = red;
    }
  }
}
