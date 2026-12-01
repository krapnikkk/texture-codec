/**
 * DDS (DirectDraw Surface) Decoder Implementation
 * Decodes DDS files with BCN compression
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import {
  DDSCaps2,
  DDSProtocol,
  DDSFourCC,
  DXGIFormat,
  type DDSHeader,
  type DDSHeaderDXT10,
} from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { BCNDecompressor } from '../decompressors/bcn-decompressor';

const bcnDecompressor = /*#__PURE__*/ new BCNDecompressor();
import { checkedAdd, checkedCeilDiv, checkedMultiply } from '../../core/index';
import type {
  TextureAsset,
  TextureDimension,
  TextureLayer,
} from '../../core/index';

type DDSBCNFormat = 'BC1' | 'BC2' | 'BC3' | 'BC4' | 'BC5' | 'BC6H' | 'BC7';

export class DDSDecoder extends BaseDecoder {
  getFormatName(): string {
    return 'DDS';
  }

  getExtension(): string {
    return '.dds';
  }

  validate(fileData: Uint8Array): boolean {
    return DDSProtocol.validate(fileData);
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    // Validate file
    if (!this.validate(fileData)) {
      throw new Error('Invalid DDS file format');
    }

    // Parse header
    const header = DDSProtocol.parseHeader(fileData);
    const formatInfo = DDSProtocol.getFormatInfo(header);
    const dx10Header = this.assertSupportedTopology(fileData, header);

    // Extract compressed data
    const compressedData = DDSProtocol.extractCompressedData(fileData);
    const mipMapCount = Math.max(1, header.mipMapCount);

    if (this.isATCFourCC(header.pixelFormat.fourCC)) {
      const expectedSize = this.calculateATCCompressedSize(
        header.width,
        header.height,
        header.pixelFormat.fourCC,
        mipMapCount
      );
      if (compressedData.length !== expectedSize) {
        throw new Error(
          `DDS ATC payload size mismatch: expected ${expectedSize}, got ${compressedData.length}`
        );
      }
      const baseSize = this.calculateATCCompressedSize(
        header.width,
        header.height,
        header.pixelFormat.fourCC,
        1
      );
      return {
        width: header.width,
        height: header.height,
        format: formatInfo.name,
        data: this.decodeATC(
          compressedData.subarray(0, baseSize),
          header.width,
          header.height,
          header.pixelFormat.fourCC
        ),
        metadata: {
          pixelFormat: formatInfo.name,
          colorSpace: 'unknown',
          channelType: 'unorm',
          topology: '2d',
          mipLevelCount: mipMapCount,
          decodedLevel: 0,
        },
      };
    }

    // Map FourCC/DX10 DXGI format to BCN format
    const bcnFormat = this.mapDDSHeaderToBCNFormat(header, dx10Header);
    const expectedSize = DDSProtocol.calculateCompressedSize(
      header.width,
      header.height,
      bcnFormat,
      mipMapCount
    );
    if (compressedData.length !== expectedSize) {
      throw new Error(
        `DDS ${bcnFormat} payload size mismatch: expected ${expectedSize}, got ${compressedData.length}`
      );
    }
    const baseSize = DDSProtocol.calculateCompressedSize(header.width, header.height, bcnFormat, 1);

    const decompressionResult = await decompressWithDecompressor(
      bcnDecompressor,
      compressedData.subarray(0, baseSize),
      {
        format: bcnFormat,
        width: header.width,
        height: header.height,
      }
    );

    return {
      width: header.width,
      height: header.height,
      format: header.pixelFormat.fourCC === DDSFourCC.DX10 ? `DDS (${bcnFormat})` : formatInfo.name,
      data: decompressionResult.data,
      metadata: {
        pixelFormat: bcnFormat,
        colorSpace: dx10Header
          ? this.isSrgbFormat(dx10Header.dxgiFormat)
            ? 'srgb'
            : 'linear'
          : 'unknown',
        channelType: bcnFormat === 'BC6H' ? 'ufloat' : 'unorm',
        topology: '2d',
        mipLevelCount: mipMapCount,
        decodedLevel: 0,
      },
    };
  }

  async decodeAsset(fileData: Uint8Array): Promise<TextureAsset> {
    if (!this.validate(fileData)) {
      throw new Error('Invalid DDS file format');
    }

    const header = DDSProtocol.parseHeader(fileData);
    const dx10Header = DDSProtocol.parseDX10Header(fileData);
    const topology = this.resolveAssetTopology(header, dx10Header);
    const formatInfo = DDSProtocol.getFormatInfo(header);
    const isAtc = this.isATCFourCC(header.pixelFormat.fourCC);
    const bcnFormat = isAtc ? null : this.mapDDSHeaderToBCNFormat(header, dx10Header);
    const mipLevelCount = Math.max(1, header.mipMapCount);
    const compressedData = DDSProtocol.extractCompressedData(fileData);
    const subresourceCount = checkedMultiply(
      topology.layerCount,
      topology.faceCount,
      'DDS layer/face count'
    );
    const imageChainByteLength = isAtc
      ? this.calculateATCCompressedSize(
          header.width,
          header.height,
          header.pixelFormat.fourCC,
          mipLevelCount
        )
      : DDSProtocol.calculateCompressedSize(
          header.width,
          header.height,
          bcnFormat!,
          mipLevelCount
        );
    const expectedByteLength = checkedMultiply(
      imageChainByteLength,
      subresourceCount,
      'DDS payload byte length'
    );
    if (compressedData.byteLength !== expectedByteLength) {
      throw new Error(
        `DDS payload size mismatch: expected ${expectedByteLength}, got ${compressedData.byteLength}`
      );
    }

    const layers: TextureLayer[] = [];
    let offset = 0;
    for (let layerIndex = 0; layerIndex < topology.layerCount; layerIndex += 1) {
      const faces = [];
      for (let faceIndex = 0; faceIndex < topology.faceCount; faceIndex += 1) {
        const levels = [];
        let width = header.width;
        let height = header.height;
        for (let levelIndex = 0; levelIndex < mipLevelCount; levelIndex += 1) {
          const byteLength = isAtc
            ? this.calculateATCCompressedSize(
                width,
                height,
                header.pixelFormat.fourCC,
                1
              )
            : DDSProtocol.calculateCompressedSize(width, height, bcnFormat!, 1);
          const levelEnd = checkedAdd(offset, byteLength, 'DDS subresource end');
          const payload = compressedData.subarray(offset, levelEnd);
          const rgba = isAtc
            ? this.decodeATC(payload, width, height, header.pixelFormat.fourCC)
            : (
                await decompressWithDecompressor(bcnDecompressor, payload, {
                  format: bcnFormat!,
                  width,
                  height,
                })
              ).data;
          levels.push({
            level: levelIndex,
            width,
            height,
            depth: 1,
            pixelFormat: 'rgba8' as const,
            data: rgba,
          });
          offset = levelEnd;
          width = Math.max(1, Math.floor(width / 2));
          height = Math.max(1, Math.floor(height / 2));
        }
        faces.push({ face: faceIndex, levels });
      }
      layers.push({ layer: layerIndex, faces });
    }

    const pixelFormat = isAtc ? formatInfo.name : bcnFormat!;
    const colorSpace = dx10Header
      ? this.isSrgbFormat(dx10Header.dxgiFormat)
        ? 'srgb'
        : 'linear'
      : 'unknown';
    return {
      container: 'dds',
      dimension: topology.dimension,
      sourceFormat: isAtc ? formatInfo.name : `DDS (${bcnFormat})`,
      pixelFormat,
      colorSpace,
      channelType: bcnFormat === 'BC6H' ? 'ufloat' : 'unorm',
      alphaMode: 'unknown',
      semantic: 'unknown',
      sourceMipLevelCount: mipLevelCount,
      completeness: 'complete',
      layers,
      metadata: {
        pixelFormat,
        colorSpace,
        channelType: bcnFormat === 'BC6H' ? 'ufloat' : 'unorm',
        topology: topology.dimension,
        mipLevelCount,
        layerCount: topology.layerCount,
        faceCount: topology.faceCount,
      },
      rawMetadata: new Map(),
    };
  }

  private resolveAssetTopology(
    header: DDSHeader,
    dx10Header: DDSHeaderDXT10 | null
  ): {
    dimension: TextureDimension;
    layerCount: number;
    faceCount: number;
  } {
    if ((header.caps2 & DDSCaps2.VOLUME) !== 0 || header.depth > 1) {
      throw new Error('Unsupported DDS topology: volume textures require a 3D decode API');
    }

    if (dx10Header) {
      if (dx10Header.resourceDimension !== 3) {
        throw new Error(
          `Unsupported DDS DX10 resource dimension: ${dx10Header.resourceDimension}; only Texture2D is supported`
        );
      }
      if (!Number.isSafeInteger(dx10Header.arraySize) || dx10Header.arraySize < 1) {
        throw new Error(`Invalid DDS DX10 array size: ${dx10Header.arraySize}`);
      }
      const isCubemap = (dx10Header.miscFlag & 0x4) !== 0;
      return {
        dimension: isCubemap
          ? dx10Header.arraySize === 1
            ? 'cube'
            : 'cube-array'
          : dx10Header.arraySize === 1
            ? '2d'
            : '2d-array',
        layerCount: dx10Header.arraySize,
        faceCount: isCubemap ? 6 : 1,
      };
    }

    const isCubemap = (header.caps2 & DDSCaps2.CUBEMAP) !== 0;
    const declaredFaces = header.caps2 & DDSCaps2.CUBEMAP_ALLFACES;
    if (!isCubemap && declaredFaces !== 0) {
      throw new Error('Invalid DDS topology: cubemap face flags require DDSCAPS2_CUBEMAP');
    }
    if (isCubemap && declaredFaces !== DDSCaps2.CUBEMAP_ALLFACES) {
      throw new Error('Unsupported DDS topology: partial legacy cubemaps are not losslessly representable');
    }
    return {
      dimension: isCubemap ? 'cube' : '2d',
      layerCount: 1,
      faceCount: isCubemap ? 6 : 1,
    };
  }

  /**
   * Map DDS FourCC to BCN format string
   */
  private mapDDSHeaderToBCNFormat(
    header: DDSHeader,
    dx10Header: DDSHeaderDXT10 | null
  ): DDSBCNFormat {
    const fourCC = header.pixelFormat.fourCC;
    if (fourCC === DDSFourCC.DX10) {
      if (!dx10Header) {
        throw new Error('Invalid DDS DX10 header');
      }
      return this.mapDXGIToBCNFormat(dx10Header.dxgiFormat);
    }
    return this.mapFourCCToBCNFormat(fourCC);
  }

  private mapFourCCToBCNFormat(fourCC: number): DDSBCNFormat {
    switch (fourCC) {
      case DDSFourCC.DXT1:
        return 'BC1';
      case DDSFourCC.DXT3:
        return 'BC2';
      case DDSFourCC.DXT5:
        return 'BC3';
      case DDSFourCC.BC4U:
      case DDSFourCC.ATI1:
        return 'BC4';
      case DDSFourCC.BC5U:
      case DDSFourCC.ATI2:
        return 'BC5';
      default:
        throw new Error(`Unsupported DDS FourCC: ${this.formatFourCC(fourCC)}`);
    }
  }

  private mapDXGIToBCNFormat(dxgiFormat: number): DDSBCNFormat {
    switch (dxgiFormat) {
      case DXGIFormat.BC1_UNORM:
      case DXGIFormat.BC1_UNORM_SRGB:
        return 'BC1';
      case DXGIFormat.BC2_UNORM:
      case DXGIFormat.BC2_UNORM_SRGB:
        return 'BC2';
      case DXGIFormat.BC3_UNORM:
      case DXGIFormat.BC3_UNORM_SRGB:
        return 'BC3';
      case DXGIFormat.BC4_UNORM:
        return 'BC4';
      case DXGIFormat.BC4_SNORM:
        throw new Error('Unsupported DDS DXGI format: BC4_SNORM requires signed channel decoding');
      case DXGIFormat.BC5_UNORM:
        return 'BC5';
      case DXGIFormat.BC5_SNORM:
        throw new Error('Unsupported DDS DXGI format: BC5_SNORM requires signed channel decoding');
      case DXGIFormat.BC6H_UF16:
        return 'BC6H';
      case DXGIFormat.BC6H_SF16:
        throw new Error('Unsupported DDS DXGI format: BC6H_SF16 requires signed HDR decoding');
      case DXGIFormat.BC7_UNORM:
      case DXGIFormat.BC7_UNORM_SRGB:
        return 'BC7';
      default:
        throw new Error(
          `Unsupported DDS DXGI format in DX10 header: ${dxgiFormat}`
        );
    }
  }

  private assertSupportedTopology(
    fileData: Uint8Array,
    header: DDSHeader
  ): DDSHeaderDXT10 | null {
    if ((header.caps2 & (DDSCaps2.CUBEMAP | DDSCaps2.CUBEMAP_ALLFACES)) !== 0) {
      throw new Error('Unsupported DDS topology: cubemaps require a multi-face decode API');
    }
    if ((header.caps2 & DDSCaps2.VOLUME) !== 0 || header.depth > 1) {
      throw new Error('Unsupported DDS topology: volume textures require a 3D decode API');
    }

    const dx10Header = DDSProtocol.parseDX10Header(fileData);
    if (!dx10Header) {
      return null;
    }
    if (dx10Header.resourceDimension !== 3) {
      throw new Error(
        `Unsupported DDS DX10 resource dimension: ${dx10Header.resourceDimension}; only Texture2D is supported`
      );
    }
    if ((dx10Header.miscFlag & 0x4) !== 0) {
      throw new Error('Unsupported DDS topology: DX10 cubemaps require a multi-face decode API');
    }
    if (dx10Header.arraySize !== 1) {
      throw new Error(
        `Unsupported DDS topology: texture arrays require a multi-layer decode API (arraySize=${dx10Header.arraySize})`
      );
    }
    return dx10Header;
  }

  private isSrgbFormat(dxgiFormat: number | undefined): boolean {
    return (
      dxgiFormat === DXGIFormat.BC1_UNORM_SRGB ||
      dxgiFormat === DXGIFormat.BC2_UNORM_SRGB ||
      dxgiFormat === DXGIFormat.BC3_UNORM_SRGB ||
      dxgiFormat === DXGIFormat.BC7_UNORM_SRGB
    );
  }

  private isATCFourCC(fourCC: number): boolean {
    return (
      fourCC === DDSFourCC.ATC ||
      fourCC === DDSFourCC.ATCA ||
      fourCC === DDSFourCC.ATCI
    );
  }

  private calculateATCCompressedSize(
    width: number,
    height: number,
    fourCC: number,
    mipMapCount: number
  ): number {
    const blockSize = fourCC === DDSFourCC.ATC ? 8 : 16;
    let totalSize = 0;
    let currentWidth = width;
    let currentHeight = height;
    for (let level = 0; level < mipMapCount; level += 1) {
      const blocksWide = Math.max(1, checkedCeilDiv(currentWidth, 4, 'DDS ATC block count X'));
      const blocksHigh = Math.max(1, checkedCeilDiv(currentHeight, 4, 'DDS ATC block count Y'));
      const blockCount = checkedMultiply(blocksWide, blocksHigh, 'DDS ATC block count');
      totalSize = checkedAdd(
        totalSize,
        checkedMultiply(blockCount, blockSize, 'DDS ATC mip byte length'),
        'DDS ATC payload byte length'
      );
      currentWidth = Math.max(1, Math.floor(currentWidth / 2));
      currentHeight = Math.max(1, Math.floor(currentHeight / 2));
    }
    return totalSize;
  }

  private decodeATC(
    compressedData: Uint8Array,
    width: number,
    height: number,
    fourCC: number
  ): Uint8Array {
    const blocksWide = Math.max(1, Math.ceil(width / 4));
    const blocksHigh = Math.max(1, Math.ceil(height / 4));
    const blockSize = fourCC === DDSFourCC.ATC ? 8 : 16;
    const expectedSize = blocksWide * blocksHigh * blockSize;
    if (compressedData.length < expectedSize) {
      throw new Error(
        `ATC data too small: expected at least ${expectedSize} bytes, got ${compressedData.length}`
      );
    }

    const rgba = new Uint8Array(width * height * 4);
    const colorBlock = new Uint8Array(64); // 4x4 RGBA
    const alphaBlock = new Uint8Array(16); // 4x4 alpha

    for (let by = 0; by < blocksHigh; by++) {
      for (let bx = 0; bx < blocksWide; bx++) {
        const blockOffset = (by * blocksWide + bx) * blockSize;
        const block = compressedData.subarray(blockOffset, blockOffset + blockSize);

        if (fourCC === DDSFourCC.ATC) {
          this.decodeATCColorBlock(block.subarray(0, 8), colorBlock);
          for (let i = 0; i < 16; i++) {
            colorBlock[i * 4 + 3] = 255;
          }
        } else if (fourCC === DDSFourCC.ATCA) {
          this.decodeATCColorBlock(block.subarray(8, 16), colorBlock);
          this.decodeExplicitAlpha4Block(block.subarray(0, 8), alphaBlock);
          for (let i = 0; i < 16; i++) {
            colorBlock[i * 4 + 3] = alphaBlock[i];
          }
        } else {
          this.decodeATCColorBlock(block.subarray(8, 16), colorBlock);
          this.decodeBC4AlphaBlock(block.subarray(0, 8), alphaBlock);
          for (let i = 0; i < 16; i++) {
            colorBlock[i * 4 + 3] = alphaBlock[i];
          }
        }

        this.copyATCBlockToImage(colorBlock, rgba, bx, by, width, height);
      }
    }

    return rgba;
  }

  private decodeATCColorBlock(block: Uint8Array, outRgbaBlock: Uint8Array): void {
    const color0 = block[0] | (block[1] << 8);
    const color1 = block[2] | (block[3] << 8);
    let selectors =
      block[4] | (block[5] << 8) | (block[6] << 16) | (block[7] << 24);

    const mode = (color0 & 0x8000) !== 0;

    const palette = Array.from({ length: 4 }, () => [0, 0, 0]);

    const c0r5 = (color0 >> 10) & 31;
    const c0g5 = (color0 >> 5) & 31;
    const c0b5 = color0 & 31;
    const c3r5 = (color1 >> 11) & 31;
    const c3g6 = (color1 >> 5) & 63;
    const c3b5 = color1 & 31;

    const c0r = (c0r5 << 3) | (c0r5 >> 2);
    const c0g = (c0g5 << 3) | (c0g5 >> 2);
    const c0b = (c0b5 << 3) | (c0b5 >> 2);
    const c3r = (c3r5 << 3) | (c3r5 >> 2);
    const c3g = (c3g6 << 2) | (c3g6 >> 4);
    const c3b = (c3b5 << 3) | (c3b5 >> 2);

    palette[0][0] = c0r;
    palette[0][1] = c0g;
    palette[0][2] = c0b;
    palette[3][0] = c3r;
    palette[3][1] = c3g;
    palette[3][2] = c3b;

    if (mode) {
      palette[1][0] = Math.max(0, c0r - (c3r >> 2));
      palette[1][1] = Math.max(0, c0g - (c3g >> 2));
      palette[1][2] = Math.max(0, c0b - (c3b >> 2));
      palette[2][0] = c0r;
      palette[2][1] = c0g;
      palette[2][2] = c0b;
      palette[0][0] = 0;
      palette[0][1] = 0;
      palette[0][2] = 0;
    } else {
      palette[1][0] = (c0r * 5 + c3r * 3) >> 3;
      palette[1][1] = (c0g * 5 + c3g * 3) >> 3;
      palette[1][2] = (c0b * 5 + c3b * 3) >> 3;
      palette[2][0] = (c0r * 3 + c3r * 5) >> 3;
      palette[2][1] = (c0g * 3 + c3g * 5) >> 3;
      palette[2][2] = (c0b * 3 + c3b * 5) >> 3;
    }

    for (let i = 0; i < 16; i++) {
      const s = selectors & 0x3;
      const dst = i * 4;
      outRgbaBlock[dst] = palette[s][0];
      outRgbaBlock[dst + 1] = palette[s][1];
      outRgbaBlock[dst + 2] = palette[s][2];
      outRgbaBlock[dst + 3] = 255;
      selectors >>>= 2;
    }
  }

  private decodeExplicitAlpha4Block(block: Uint8Array, outAlpha: Uint8Array): void {
    for (let i = 0; i < 16; i++) {
      const alphaByte = block[i >> 1];
      const alpha4 = (i & 1) === 0 ? alphaByte & 0x0f : (alphaByte >> 4) & 0x0f;
      outAlpha[i] = (alpha4 << 4) | alpha4;
    }
  }

  private decodeBC4AlphaBlock(block: Uint8Array, outAlpha: Uint8Array): void {
    const a0 = block[0];
    const a1 = block[1];
    const values = new Uint8Array(8);
    values[0] = a0;
    values[1] = a1;

    if (a0 > a1) {
      values[2] = Math.floor((a0 * 6 + a1) / 7);
      values[3] = Math.floor((a0 * 5 + a1 * 2) / 7);
      values[4] = Math.floor((a0 * 4 + a1 * 3) / 7);
      values[5] = Math.floor((a0 * 3 + a1 * 4) / 7);
      values[6] = Math.floor((a0 * 2 + a1 * 5) / 7);
      values[7] = Math.floor((a0 + a1 * 6) / 7);
    } else {
      values[2] = Math.floor((a0 * 4 + a1) / 5);
      values[3] = Math.floor((a0 * 3 + a1 * 2) / 5);
      values[4] = Math.floor((a0 * 2 + a1 * 3) / 5);
      values[5] = Math.floor((a0 + a1 * 4) / 5);
      values[6] = 0;
      values[7] = 255;
    }

    let selectorBits = 0n;
    for (let i = 0; i < 6; i++) {
      selectorBits |= BigInt(block[2 + i]) << BigInt(i * 8);
    }

    for (let i = 0; i < 16; i++) {
      const sel = Number(selectorBits & 0x7n);
      outAlpha[i] = values[sel];
      selectorBits >>= 3n;
    }
  }

  private copyATCBlockToImage(
    blockRgba: Uint8Array,
    dstRgba: Uint8Array,
    blockX: number,
    blockY: number,
    width: number,
    height: number
  ): void {
    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const x = blockX * 4 + px;
        const y = blockY * 4 + py;
        if (x >= width || y >= height) {
          continue;
        }

        const src = (py * 4 + px) * 4;
        const dst = (y * width + x) * 4;
        dstRgba[dst] = blockRgba[src];
        dstRgba[dst + 1] = blockRgba[src + 1];
        dstRgba[dst + 2] = blockRgba[src + 2];
        dstRgba[dst + 3] = blockRgba[src + 3];
      }
    }
  }

  private formatFourCC(fourCC: number): string {
    const hex = `0x${fourCC.toString(16).toUpperCase()}`;
    const chars = String.fromCharCode(
      fourCC & 0xff,
      (fourCC >> 8) & 0xff,
      (fourCC >> 16) & 0xff,
      (fourCC >> 24) & 0xff
    );
    return `${hex} ("${chars}")`;
  }
}
