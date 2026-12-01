/**
 * Basis Universal Decoder Implementation
 * Decodes .basis files to RGBA data using local WASM files
 */

import { BaseDecoder } from '../../core/index';
import type { DecodeResult } from '../../core/index';
import { decompressByFormat } from '../codecs/decompress-service';
import {
  getBasisTranscoderModule,
  getKTXModule,
  type BasisTranscoderModule,
} from '../wasm/codec-runtime';
import {
  assertAllocationByteLength,
  assertTextureDimensions,
  assertTextureFileSize,
  checkedMultiply,
} from '../../core/index';

type RawKTX2SourceInfo = {
  basisFormat: number;
  formatName: string;
};

async function ensureTranscoderInitialized(): Promise<BasisTranscoderModule> {
  return getBasisTranscoderModule();
}

export class BasisDecoder extends BaseDecoder {
  private enumValue(value: unknown): number | undefined {
    if (typeof value === 'number') {
      return value;
    }
    if (value && typeof value === 'object' && 'value' in value) {
      const raw = (value as { value?: unknown }).value;
      if (typeof raw === 'number') {
        return raw;
      }
    }
    return undefined;
  }

  private getTranscodeFormat(
    module: BasisTranscoderModule,
    candidates: string[]
  ): number | null {
    const enumObject = module.transcoder_texture_format as Record<string, unknown> | undefined;
    if (!enumObject) {
      return null;
    }
    for (const name of candidates) {
      const resolved = this.enumValue(enumObject[name]);
      if (typeof resolved === 'number') {
        return resolved;
      }
    }
    return null;
  }

  private getBasisTexFormat(
    module: BasisTranscoderModule,
    candidates: string[]
  ): number | null {
    const enumObject = module.basis_tex_format as Record<string, unknown> | undefined;
    if (!enumObject) {
      return null;
    }
    for (const name of candidates) {
      const resolved = this.enumValue(enumObject[name]);
      if (typeof resolved === 'number') {
        return resolved;
      }
    }
    return null;
  }

  private resolveRawKTX2SourceInfo(
    ktx2File: InstanceType<BasisTranscoderModule['KTX2File']>,
    module: BasisTranscoderModule
  ): RawKTX2SourceInfo | null {
    const dfdColorModel = ktx2File.getDFDColorModel();
    const mappings: Array<{
      colorModel: number;
      formatName: string;
      candidates: string[];
    }> = [
      { colorModel: 167, formatName: 'UASTC HDR 4x4', candidates: ['cUASTC_HDR_4x4'] },
      { colorModel: 166, formatName: 'UASTC 4x4', candidates: ['cUASTC_LDR_4x4', 'cUASTC4x4'] },
      {
        colorModel: 168,
        formatName: 'UASTC HDR 6x6',
        candidates: ['cUASTC_HDR_6x6_INTERMEDIATE', 'cUASTC_HDR_6x6'],
      },
      {
        colorModel: 162,
        formatName: 'ASTC HDR 6x6',
        candidates: ['cASTC_HDR_6x6', 'cASTC_HDR_6x6_INTERMEDIATE'],
      },
    ];

    for (const mapping of mappings) {
      if (dfdColorModel !== mapping.colorModel) {
        continue;
      }
      const basisFormat = this.getBasisTexFormat(module, mapping.candidates);
      if (basisFormat === null) {
        return null;
      }
      return {
        basisFormat,
        formatName: mapping.formatName,
      };
    }

    return null;
  }

  private transcodeBasisFileImage(
    basisFile: InstanceType<BasisTranscoderModule['BasisFile']>,
    rawData: Uint8Array,
    imageIndex: number,
    levelIndex: number,
    format: number
  ): boolean {
    const withFlags = basisFile as unknown as {
      transcodeImageWithFlags?: (
        dst: Uint8Array,
        imageIndex: number,
        levelIndex: number,
        format: number,
        flags: number
      ) => boolean;
    };
    if (typeof withFlags.transcodeImageWithFlags === 'function') {
      return withFlags.transcodeImageWithFlags(rawData, imageIndex, levelIndex, format, 0);
    }
    return basisFile.transcodeImage(rawData, imageIndex, levelIndex, format, 0, 0);
  }

  private transcodeKtx2Image(
    ktx2File: InstanceType<BasisTranscoderModule['KTX2File']>,
    rawData: Uint8Array,
    levelIndex: number,
    format: number
  ): boolean {
    const withFlags = ktx2File as unknown as {
      transcodeImageWithFlags?: (
        dst: Uint8Array,
        level: number,
        layer: number,
        face: number,
        format: number,
        flags: number,
        channel0: number,
        channel1: number
      ) => boolean;
      transcodeImage?: (
        dst: Uint8Array,
        level: number,
        layer: number,
        face: number,
        format: number,
        getAlphaForOpaqueFormats: number,
        channel0: number,
        channel1: number
      ) => boolean;
    };
    if (typeof withFlags.transcodeImageWithFlags === 'function') {
      return withFlags.transcodeImageWithFlags(rawData, levelIndex, 0, 0, format, 0, -1, -1);
    }
    return withFlags.transcodeImage
      ? withFlags.transcodeImage(rawData, levelIndex, 0, 0, format, 0, -1, -1)
      : ktx2File.transcodeImage(rawData, levelIndex, 0, 0, format, 0);
  }

  private readUint16LE(data: Uint8Array, byteOffset: number): number {
    return data[byteOffset] | (data[byteOffset + 1] << 8);
  }

  private toDisplayByteFromHalf(module: BasisTranscoderModule, half: number): number {
    const floatValue = module.convertHalfToFloat(half);
    if (!Number.isFinite(floatValue)) {
      return 0;
    }
    const nonNegative = Math.max(0, floatValue);
    const normalized = nonNegative <= 1 ? nonNegative : nonNegative / (1 + nonNegative);
    return Math.min(255, Math.max(0, Math.round(normalized * 255)));
  }

  private toDisplayByteFromFloat(floatValue: number): number {
    if (!Number.isFinite(floatValue)) {
      return 0;
    }
    const nonNegative = Math.max(0, floatValue);
    const normalized = nonNegative <= 1 ? nonNegative : nonNegative / (1 + nonNegative);
    return Math.min(255, Math.max(0, Math.round(normalized * 255)));
  }

  private convertHalfDataToRgba8(
    module: BasisTranscoderModule,
    input: Uint8Array,
    width: number,
    height: number,
    channels: 3 | 4
  ): Uint8Array {
    const pixelCount = checkedMultiply(width, height, 'Basis half-float texel count');
    const expectedBytes = checkedMultiply(
      checkedMultiply(pixelCount, channels, 'Basis half-float sample count'),
      2,
      'Basis half-float byte length'
    );
    if (input.length < expectedBytes) {
      throw new Error(
        `Invalid half-float decode size: expected>=${expectedBytes}, actual=${input.length}`
      );
    }
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const srcOffset = i * channels * 2;
      const dstOffset = i * 4;
      const r = this.readUint16LE(input, srcOffset);
      const g = this.readUint16LE(input, srcOffset + 2);
      const b = this.readUint16LE(input, srcOffset + 4);
      rgba[dstOffset] = this.toDisplayByteFromHalf(module, r);
      rgba[dstOffset + 1] = this.toDisplayByteFromHalf(module, g);
      rgba[dstOffset + 2] = this.toDisplayByteFromHalf(module, b);
      if (channels === 4) {
        const a = this.readUint16LE(input, srcOffset + 6);
        rgba[dstOffset + 3] = this.toDisplayByteFromHalf(module, a);
      } else {
        rgba[dstOffset + 3] = 255;
      }
    }
    return rgba;
  }

  private convertFloatDataToRgba8(
    input: Uint8Array,
    width: number,
    height: number,
    channels: 3 | 4
  ): Uint8Array {
    const pixelCount = checkedMultiply(width, height, 'Basis float texel count');
    const expectedBytes = checkedMultiply(
      checkedMultiply(pixelCount, channels, 'Basis float sample count'),
      4,
      'Basis float byte length'
    );
    if (input.length < expectedBytes) {
      throw new Error(
        `Invalid float decode size: expected>=${expectedBytes}, actual=${input.length}`
      );
    }

    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const srcOffset = i * channels * 4;
      const dstOffset = i * 4;
      rgba[dstOffset] = this.toDisplayByteFromFloat(view.getFloat32(srcOffset, true));
      rgba[dstOffset + 1] = this.toDisplayByteFromFloat(view.getFloat32(srcOffset + 4, true));
      rgba[dstOffset + 2] = this.toDisplayByteFromFloat(view.getFloat32(srcOffset + 8, true));
      rgba[dstOffset + 3] =
        channels === 4
          ? this.toDisplayByteFromFloat(view.getFloat32(srcOffset + 12, true))
          : 255;
    }
    return rgba;
  }

  private unpackRGBA4444Data(input: Uint8Array, width: number, height: number): Uint8Array {
    const pixelCount = checkedMultiply(width, height, 'Basis RGBA4444 texel count');
    const expectedBytes = checkedMultiply(pixelCount, 2, 'Basis RGBA4444 byte length');
    if (input.length < expectedBytes) {
      throw new Error(
        `Invalid RGBA4444 decode size: expected>=${expectedBytes}, actual=${input.length}`
      );
    }

    const rgba = new Uint8Array(pixelCount * 4);
    for (let i = 0; i < pixelCount; i++) {
      const packed = input[i * 2] | (input[i * 2 + 1] << 8);
      const dstOffset = i * 4;
      const r = (packed >> 12) & 0x0f;
      const g = (packed >> 8) & 0x0f;
      const b = (packed >> 4) & 0x0f;
      const a = packed & 0x0f;
      rgba[dstOffset] = (r << 4) | r;
      rgba[dstOffset + 1] = (g << 4) | g;
      rgba[dstOffset + 2] = (b << 4) | b;
      rgba[dstOffset + 3] = (a << 4) | a;
    }
    return rgba;
  }

  private async decodeRawKTX2LevelToRgba8(
    fileData: Uint8Array,
    module: BasisTranscoderModule,
    sourceInfo: RawKTX2SourceInfo,
    levelIndex: number,
    width: number,
    height: number
  ): Promise<Uint8Array> {
    const ktxModule = await getKTXModule();
    const texture = new ktxModule.texture(fileData);

    try {
      const compressedData = texture.getImage(levelIndex, 0, 0);
      if (!compressedData || compressedData.length === 0) {
        throw new Error('libktx getImage returned empty raw block data');
      }

      const blockWidth = module.getBasisTexFormatBlockWidth(sourceInfo.basisFormat);
      const blockHeight = module.getBasisTexFormatBlockHeight(sourceInfo.basisFormat);
      if (blockWidth <= 0 || blockHeight <= 0) {
        throw new Error(
          `Invalid source block size: ${blockWidth}x${blockHeight} for ${sourceInfo.formatName}`
        );
      }

      const numBlocksX = Math.ceil(width / blockWidth);
      const numBlocksY = Math.ceil(height / blockHeight);
      const totalBlocks = checkedMultiply(numBlocksX, numBlocksY, 'Basis source block count');
      const pixelCount = checkedMultiply(width, height, 'Basis texel count');
      const transcodeUASTCImage = (
        module as unknown as {
          transcodeUASTCImage?: (
            basisTexFormat: number,
            targetFormat: number,
            outputBlocks: Uint8Array,
            outputSizeInBlocksOrPixels: number,
            compressedData: Uint8Array,
            srcNumBlocksX: number,
            srcNumBlocksY: number,
            origWidth: number,
            origHeight: number,
            levelIndex: number,
            sliceOffset: number,
            sliceLength: number,
            decodeFlags: number,
            hasAlpha: boolean,
            isVideo: boolean,
            outputRowPitchInBlocksOrPixels: number,
            outputRowsInPixels: number,
            channel0: number,
            channel1: number
          ) => boolean;
        }
      ).transcodeUASTCImage;

      if (typeof transcodeUASTCImage !== 'function') {
        throw new Error('Basis transcoder missing transcodeUASTCImage');
      }

      const formatPlans: Array<{
        format: number;
        kind:
          | 'rgba8'
          | 'rgba4444'
          | 'rgbaHalf'
          | 'rgbHalf'
          | 'rgbaFloat'
          | 'rgbFloat'
          | 'bc6h';
      }> = [];
      const rgba8Format = this.getTranscodeFormat(module, ['cTFRGBA32']);
      const rgba4444Format = this.getTranscodeFormat(module, ['cTFRGBA4444']);
      const hdrRgbaHalfFormat = this.getTranscodeFormat(module, ['cTFRGBA_half', 'cTFRGBA_HALF']);
      const hdrRgbHalfFormat = this.getTranscodeFormat(module, ['cTFRGB_half', 'cTFRGB_HALF']);
      const hdrRgbaFloatFormat = this.getTranscodeFormat(module, ['cTFRGBA_float', 'cTFRGBA_FLOAT']);
      const hdrRgbFloatFormat = this.getTranscodeFormat(module, ['cTFRGB_float', 'cTFRGB_FLOAT']);
      const hdrBc6hFormat = this.getTranscodeFormat(module, ['cTFBC6H']);

      if (rgba8Format !== null) {
        formatPlans.push({ format: rgba8Format, kind: 'rgba8' });
      }
      if (rgba4444Format !== null) {
        formatPlans.push({ format: rgba4444Format, kind: 'rgba4444' });
      }
      if (hdrRgbaHalfFormat !== null) {
        formatPlans.push({ format: hdrRgbaHalfFormat, kind: 'rgbaHalf' });
      }
      if (hdrRgbHalfFormat !== null) {
        formatPlans.push({ format: hdrRgbHalfFormat, kind: 'rgbHalf' });
      }
      if (hdrRgbaFloatFormat !== null) {
        formatPlans.push({ format: hdrRgbaFloatFormat, kind: 'rgbaFloat' });
      }
      if (hdrRgbFloatFormat !== null) {
        formatPlans.push({ format: hdrRgbFloatFormat, kind: 'rgbFloat' });
      }
      if (hdrBc6hFormat !== null) {
        formatPlans.push({ format: hdrBc6hFormat, kind: 'bc6h' });
      }

      const attemptLogs: string[] = [];
      for (const plan of formatPlans) {
        const bytesPerUnit = module.getBytesPerBlockOrPixel(plan.format);
        const isUncompressed = module.formatIsUncompressed(plan.format);
        const outputUnits = isUncompressed ? pixelCount : totalBlocks;
        const rawByteLength = assertAllocationByteLength(
          checkedMultiply(outputUnits, bytesPerUnit, 'Basis transcode byte length'),
          'Basis transcode output'
        );
        const rawData = new Uint8Array(rawByteLength);
        const success = transcodeUASTCImage(
          sourceInfo.basisFormat,
          plan.format,
          rawData,
          outputUnits,
          compressedData,
          numBlocksX,
          numBlocksY,
          width,
          height,
          levelIndex,
          0,
          compressedData.length,
          0,
          false,
          false,
          0,
          0,
          -1,
          -1
        );
        if (!success) {
          attemptLogs.push(`${plan.kind}:${plan.format}:transcode=false:size=${rawData.length}`);
          continue;
        }

        if (plan.kind === 'rgba8') {
          return rawData;
        }
        if (plan.kind === 'rgba4444') {
          return this.unpackRGBA4444Data(rawData, width, height);
        }
        if (plan.kind === 'rgbaHalf') {
          return this.convertHalfDataToRgba8(module, rawData, width, height, 4);
        }
        if (plan.kind === 'rgbHalf') {
          return this.convertHalfDataToRgba8(module, rawData, width, height, 3);
        }
        if (plan.kind === 'rgbaFloat') {
          return this.convertFloatDataToRgba8(rawData, width, height, 4);
        }
        if (plan.kind === 'rgbFloat') {
          return this.convertFloatDataToRgba8(rawData, width, height, 3);
        }
        if (plan.kind === 'bc6h') {
          const decompressed = await decompressByFormat(rawData, {
            format: 'BC6H',
            width,
            height,
          });
          return decompressed.data;
        }
      }

      throw new Error(
        `Failed raw UASTC fallback for ${sourceInfo.formatName} (${attemptLogs.join(', ')})`
      );
    } finally {
      texture.delete();
    }
  }

  private async decodeBasisLevelToRgba8(
    basisFile: InstanceType<BasisTranscoderModule['BasisFile']>,
    module: BasisTranscoderModule,
    imageIndex: number,
    levelIndex: number,
    width: number,
    height: number,
    isHDR: boolean
  ): Promise<Uint8Array> {
    const ldrFormat = this.getTranscodeFormat(module, ['cTFRGBA32']);
    const hdrRgbaHalfFormat = this.getTranscodeFormat(module, ['cTFRGBA_half', 'cTFRGBA_HALF']);
    const hdrRgbHalfFormat = this.getTranscodeFormat(module, ['cTFRGB_half', 'cTFRGB_HALF']);
    const hdrRgbaFloatFormat = this.getTranscodeFormat(module, ['cTFRGBA_float', 'cTFRGBA_FLOAT']);
    const hdrRgbFloatFormat = this.getTranscodeFormat(module, ['cTFRGB_float', 'cTFRGB_FLOAT']);
    const hdrBc6hFormat = this.getTranscodeFormat(module, ['cTFBC6H']);

    const formatPlans: Array<{
      format: number;
      kind: 'rgba8' | 'rgbaHalf' | 'rgbHalf' | 'rgbaFloat' | 'rgbFloat' | 'bc6h';
    }> = [];
    if (!isHDR && ldrFormat !== null) {
      formatPlans.push({ format: ldrFormat, kind: 'rgba8' });
    }
    if (hdrRgbaHalfFormat !== null) {
      formatPlans.push({ format: hdrRgbaHalfFormat, kind: 'rgbaHalf' });
    }
    if (hdrRgbHalfFormat !== null) {
      formatPlans.push({ format: hdrRgbHalfFormat, kind: 'rgbHalf' });
    }
    if (hdrRgbaFloatFormat !== null) {
      formatPlans.push({ format: hdrRgbaFloatFormat, kind: 'rgbaFloat' });
    }
    if (hdrRgbFloatFormat !== null) {
      formatPlans.push({ format: hdrRgbFloatFormat, kind: 'rgbFloat' });
    }
    if (hdrBc6hFormat !== null) {
      formatPlans.push({ format: hdrBc6hFormat, kind: 'bc6h' });
    }
    if (isHDR && ldrFormat !== null) {
      formatPlans.push({ format: ldrFormat, kind: 'rgba8' });
    }

    const attemptLogs: string[] = [];
    for (const plan of formatPlans) {
      const transcodeSize = basisFile.getImageTranscodedSizeInBytes(
        imageIndex,
        levelIndex,
        plan.format
      );
      if (transcodeSize <= 0) {
        attemptLogs.push(`${plan.kind}:${plan.format}:size=${transcodeSize}`);
        continue;
      }
      assertAllocationByteLength(transcodeSize, 'Basis transcode output');
      const rawData = new Uint8Array(transcodeSize);
      const success = this.transcodeBasisFileImage(
        basisFile,
        rawData,
        imageIndex,
        levelIndex,
        plan.format
      );
      if (!success) {
        attemptLogs.push(`${plan.kind}:${plan.format}:transcode=false:size=${transcodeSize}`);
        continue;
      }

      if (plan.kind === 'rgba8') {
        return rawData;
      }
      if (plan.kind === 'rgbaHalf') {
        return this.convertHalfDataToRgba8(module, rawData, width, height, 4);
      }
      if (plan.kind === 'rgbHalf') {
        return this.convertHalfDataToRgba8(module, rawData, width, height, 3);
      }
      if (plan.kind === 'rgbaFloat') {
        return this.convertFloatDataToRgba8(rawData, width, height, 4);
      }
      if (plan.kind === 'rgbFloat') {
        return this.convertFloatDataToRgba8(rawData, width, height, 3);
      }
      if (plan.kind === 'bc6h') {
        const decompressed = await decompressByFormat(rawData, {
          format: 'BC6H',
          width,
          height,
        });
        return decompressed.data;
      }
      return rawData;
    }

    throw new Error(`Failed to transcode Basis image (${attemptLogs.join(', ')})`);
  }

  private async decodeKTX2LevelToRgba8(
    ktx2File: InstanceType<BasisTranscoderModule['KTX2File']>,
    module: BasisTranscoderModule,
    levelIndex: number,
    width: number,
    height: number,
    isHDR: boolean
  ): Promise<Uint8Array> {
    const ldrFormats = [
      this.getTranscodeFormat(module, ['cTFRGBA32']),
      this.getTranscodeFormat(module, ['cTFRGBA4444']),
    ].filter((value): value is number => value !== null);
    const hdrRgbaHalfFormat = this.getTranscodeFormat(module, ['cTFRGBA_half', 'cTFRGBA_HALF']);
    const hdrRgbHalfFormat = this.getTranscodeFormat(module, ['cTFRGB_half', 'cTFRGB_HALF']);
    const hdrRgbaFloatFormat = this.getTranscodeFormat(module, ['cTFRGBA_float', 'cTFRGBA_FLOAT']);
    const hdrRgbFloatFormat = this.getTranscodeFormat(module, ['cTFRGB_float', 'cTFRGB_FLOAT']);
    const hdrBc6hFormat = this.getTranscodeFormat(module, ['cTFBC6H']);

    const formatPlans: Array<{
      format: number;
      kind: 'rgba8' | 'rgbaHalf' | 'rgbHalf' | 'rgbaFloat' | 'rgbFloat' | 'bc6h';
    }> = [];
    if (!isHDR) {
      for (const format of ldrFormats) {
        formatPlans.push({ format, kind: 'rgba8' });
      }
    }
    if (hdrRgbaHalfFormat !== null) {
      formatPlans.push({ format: hdrRgbaHalfFormat, kind: 'rgbaHalf' });
    }
    if (hdrRgbHalfFormat !== null) {
      formatPlans.push({ format: hdrRgbHalfFormat, kind: 'rgbHalf' });
    }
    if (hdrRgbaFloatFormat !== null) {
      formatPlans.push({ format: hdrRgbaFloatFormat, kind: 'rgbaFloat' });
    }
    if (hdrRgbFloatFormat !== null) {
      formatPlans.push({ format: hdrRgbFloatFormat, kind: 'rgbFloat' });
    }
    if (hdrBc6hFormat !== null) {
      formatPlans.push({ format: hdrBc6hFormat, kind: 'bc6h' });
    }
    if (isHDR) {
      for (const format of ldrFormats) {
        formatPlans.push({ format, kind: 'rgba8' });
      }
    }

    const attemptLogs: string[] = [];
    for (const plan of formatPlans) {
      const transcodeSize = ktx2File.getImageTranscodedSizeInBytes(
        levelIndex,
        0,
        0,
        plan.format
      );
      if (transcodeSize <= 0) {
        attemptLogs.push(`${plan.kind}:${plan.format}:size=${transcodeSize}`);
        continue;
      }

      assertAllocationByteLength(transcodeSize, 'Basis KTX2 transcode output');

      const rawData = new Uint8Array(transcodeSize);
      const success = this.transcodeKtx2Image(ktx2File, rawData, levelIndex, plan.format);
      if (!success) {
        attemptLogs.push(`${plan.kind}:${plan.format}:transcode=false:size=${transcodeSize}`);
        continue;
      }

      if (plan.kind === 'rgba8') {
        return rawData;
      }
      if (plan.kind === 'rgbaHalf') {
        return this.convertHalfDataToRgba8(module, rawData, width, height, 4);
      }
      if (plan.kind === 'rgbHalf') {
        return this.convertHalfDataToRgba8(module, rawData, width, height, 3);
      }
      if (plan.kind === 'rgbaFloat') {
        return this.convertFloatDataToRgba8(rawData, width, height, 4);
      }
      if (plan.kind === 'rgbFloat') {
        return this.convertFloatDataToRgba8(rawData, width, height, 3);
      }
      if (plan.kind === 'bc6h') {
        const decompressed = await decompressByFormat(rawData, {
          format: 'BC6H',
          width,
          height,
        });
        return decompressed.data;
      }
      return rawData;
    }

    throw new Error(`Failed to transcode KTX2 image (${attemptLogs.join(', ')})`);
  }

  getFormatName(): string {
    return 'Basis Universal';
  }

  getExtension(): string {
    return '.basis';
  }

  /**
   * Detect if file is .basis or .ktx2 format
   */
  private detectFormat(data: Uint8Array): 'basis' | 'ktx2' | null {
    if (data.length < 12) return null;

    // Check for .basis magic: "sB" (2 bytes: 0x73 0x42)
    // Real Basis Universal files start with 0x73 0x42, not the 4-byte "BsBs"
    // Reference: actual encoder output shows 0x73 0x42 0x13 (version 0x13)
    if (data[0] === 0x73 && data[1] === 0x42) {
      // Additional check: version byte should be 0x10 or 0x13
      const version = data[2];
      if (version === 0x10 || version === 0x13) {
        return 'basis';
      }
    }

    // Check for .ktx2 magic: «KTX 20»\r\n\x1A\n (12 bytes)
    // First 8 bytes: 0xAB 0x4B 0x54 0x58 0x20 0x32 0x30 0xBB
    if (
      data[0] === 0xAB &&
      data[1] === 0x4B &&
      data[2] === 0x54 &&
      data[3] === 0x58 &&
      data[4] === 0x20 &&
      data[5] === 0x32 &&
      data[6] === 0x30 &&
      data[7] === 0xBB
    ) {
      return 'ktx2';
    }

    return null;
  }

  validate(fileData: Uint8Array): boolean {
    const format = this.detectFormat(fileData);
    return format !== null;
  }

  async decode(fileData: Uint8Array): Promise<DecodeResult> {
    assertTextureFileSize(fileData, 'Basis/KTX2 file');
    // Detect file format
    const format = this.detectFormat(fileData);

    if (!format) {
      throw new Error('Invalid Basis file format');
    }

    // Initialize transcoder module
    const module = await ensureTranscoderInitialized();

    if (format === 'basis') {
      return this.decodeBasis(fileData, module);
    }

    return this.decodeKTX2(fileData, module);
  }

  /**
   * Decode .basis file using BasisFile
   */
  private async decodeBasis(
    fileData: Uint8Array,
    module: BasisTranscoderModule
  ): Promise<DecodeResult> {
    // Create BasisFile instance
    const basisFile = new module.BasisFile(fileData);

    try {
      // Get number of images
      const numImages = basisFile.getNumImages();
      if (numImages === 0) {
        throw new Error('Basis file contains no images');
      }

      // Get dimensions from first image, first mip level
      const width = basisFile.getImageWidth(0, 0);
      const height = basisFile.getImageHeight(0, 0);
      assertTextureDimensions(width, height, 1, 4, 'Basis texture');
      const hasAlpha = basisFile.getHasAlpha();

      // Get format info
      const basisTexFormat = basisFile.getBasisTexFormat();
      const formatName = basisTexFormat === 0 ? 'ETC1S' : 'UASTC';
      const isHDR = basisFile.isHDR();

      // Start transcoding
      if (!basisFile.startTranscoding()) {
        throw new Error('Failed to start transcoding');
      }

      const rgbaData = await this.decodeBasisLevelToRgba8(
        basisFile,
        module,
        0,
        0,
        width,
        height,
        isHDR
      );

      // Get all mip levels if available
      const numLevels = basisFile.getNumLevels(0);
      const mipmaps: Array<{
        width: number;
        height: number;
        data: Uint8Array;
      }> = [];

      // Decode additional mip levels (skip level 0 as it's already decoded)
      for (let level = 1; level < numLevels; level++) {
        const mipWidth = basisFile.getImageWidth(0, level);
        const mipHeight = basisFile.getImageHeight(0, level);
        assertTextureDimensions(mipWidth, mipHeight, 1, 4, `Basis mip level ${level}`);
        try {
          const mipData = await this.decodeBasisLevelToRgba8(
            basisFile,
            module,
            0,
            level,
            mipWidth,
            mipHeight,
            isHDR
          );
          mipmaps.push({
            width: mipWidth,
            height: mipHeight,
            data: mipData,
          });
        } catch {
          // Ignore single mip failure to keep main level result available.
        }
      }

      return {
        width,
        height,
        format: `${formatName}${hasAlpha ? ' RGBA' : ' RGB'}${isHDR ? ' HDR' : ''}`,
        data: rgbaData,
        mipmaps: mipmaps.length > 0 ? mipmaps : undefined,
        metadata: {
          pixelFormat: formatName,
          colorSpace: 'unknown',
          channelType: 'unknown',
          topology: '2d',
          mipLevelCount: numLevels,
        },
      };
    } finally {
      // Clean up
      basisFile.close();
      basisFile.delete();
    }
  }

  /**
   * Decode .ktx2 file using KTX2File
   */
  private async decodeKTX2(
    fileData: Uint8Array,
    module: BasisTranscoderModule
  ): Promise<DecodeResult> {
    const ktx2File = new module.KTX2File(fileData);

    try {
      if (!ktx2File.isValid()) {
        throw new Error('Invalid KTX2 file');
      }

      const width = ktx2File.getWidth();
      const height = ktx2File.getHeight();
      assertTextureDimensions(width, height, 1, 4, 'Basis KTX2 texture');
      const hasAlpha = ktx2File.getHasAlpha();
      const rawSourceInfo = this.resolveRawKTX2SourceInfo(ktx2File, module);
      const formatName = rawSourceInfo?.formatName ?? (ktx2File.isETC1S() ? 'ETC1S' : 'UASTC');
      const isHDR = rawSourceInfo ? rawSourceInfo.formatName.includes('HDR') : ktx2File.isHDR();

      const transcodingStarted = ktx2File.startTranscoding();
      let rgbaData: Uint8Array;
      if (!transcodingStarted) {
        if (!rawSourceInfo) {
          throw new Error('Failed to start KTX2 transcoding');
        }
        rgbaData = await this.decodeRawKTX2LevelToRgba8(
          fileData,
          module,
          rawSourceInfo,
          0,
          width,
          height
        );
      } else {
        try {
          rgbaData = await this.decodeKTX2LevelToRgba8(
            ktx2File,
            module,
            0,
            width,
            height,
            isHDR
          );
        } catch (error) {
          if (!rawSourceInfo) {
            throw error;
          }
          rgbaData = await this.decodeRawKTX2LevelToRgba8(
            fileData,
            module,
            rawSourceInfo,
            0,
            width,
            height
          );
        }
      }

      const levels = ktx2File.getLevels();
      const mipmaps: Array<{ width: number; height: number; data: Uint8Array }> = [];

      for (let level = 1; level < levels; level++) {
        const info = ktx2File.getImageLevelInfo(level, 0, 0);
        assertTextureDimensions(
          info.origWidth,
          info.origHeight,
          1,
          4,
          `Basis KTX2 mip level ${level}`
        );
        try {
          let mipData: Uint8Array;
          if (!transcodingStarted && rawSourceInfo) {
            mipData = await this.decodeRawKTX2LevelToRgba8(
              fileData,
              module,
              rawSourceInfo,
              level,
              info.origWidth,
              info.origHeight
            );
          } else {
            try {
              mipData = await this.decodeKTX2LevelToRgba8(
                ktx2File,
                module,
                level,
                info.origWidth,
                info.origHeight,
                isHDR
              );
            } catch (error) {
              if (!rawSourceInfo) {
                throw error;
              }
              mipData = await this.decodeRawKTX2LevelToRgba8(
                fileData,
                module,
                rawSourceInfo,
                level,
                info.origWidth,
                info.origHeight
              );
            }
          }
          mipmaps.push({
            width: info.origWidth,
            height: info.origHeight,
            data: mipData,
          });
        } catch {
          // Ignore single mip failure to keep main level result available.
        }
      }

      return {
        width,
        height,
        format: `${formatName}${hasAlpha ? ' RGBA' : ' RGB'}${isHDR ? ' HDR' : ''} (KTX2)`,
        data: rgbaData,
        mipmaps: mipmaps.length > 0 ? mipmaps : undefined,
        metadata: {
          pixelFormat: formatName,
          colorSpace: 'unknown',
          channelType: 'unknown',
          topology: '2d',
          mipLevelCount: levels,
        },
      };
    } finally {
      ktx2File.close();
      ktx2File.delete();
    }
  }
}
