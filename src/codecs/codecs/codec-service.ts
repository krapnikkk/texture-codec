import { CompressorRegistry, ensureDefaultCompressorsRegistered } from '../compressors';
import { DecompressorRegistry, ensureDefaultDecompressorsRegistered } from '../decompressors';
import { TextureCodecError, getTextureCodecErrorCode } from '../../core/index';
import type {
  CompressOptions,
  CompressionResult,
  DecompressOptions,
  DecompressionResult,
} from '../../core/index';
import type { ImageData } from '../../core/index';
import { assertTextureDimensions, assertTextureFileSize } from '../../core/index';
import {
  getASTCModule,
  getBCDECModule,
  getBasisEncoderModule,
  getBasisTranscoderModule,
  getBCNModule,
  getCrunchModule,
  getETCModule,
  getKTXModule,
  getPVRCoreModule,
  getPVRTC1TwoBppModule,
  getPVRTCModule,
} from '../wasm/codec-runtime';

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export interface CodecCapability {
  algorithm: string;
  compressFormats: string[];
  decompressFormats: string[];
}

export async function preloadWasmModules(): Promise<void> {
  await Promise.all([
    getASTCModule(),
    getBCDECModule(),
    getETCModule(),
    getBCNModule(),
    getPVRTC1TwoBppModule(),
    getPVRTCModule(),
    getPVRCoreModule(),
    getCrunchModule(),
    getKTXModule(),
    getBasisEncoderModule(),
    getBasisTranscoderModule(),
  ]);
}

export async function compressByFormat(
  imageData: ImageData,
  options: CompressOptions
): Promise<CompressionResult> {
  const format = options.format;
  if (!format) {
    throw new TextureCodecError('[CodecService] compress failed: options.format is required', {
      code: 'INVALID_INPUT',
      stage: 'compress',
    });
  }

  ensureDefaultCompressorsRegistered();
  const compressor = CompressorRegistry.getByFormat(format);
  if (!compressor) {
    throw new TextureCodecError(
      `[CodecService] compress failed: no compressor for format=${format}`,
      { code: 'UNSUPPORTED_FORMAT', stage: 'compress' }
    );
  }

  try {
    const floatRgbData =
      format === 'BC6H' && options.floatRgbData instanceof Float32Array
        ? options.floatRgbData
        : undefined;
    const floatRgbaData =
      format === 'BC6H' && options.floatRgbaData instanceof Float32Array
        ? options.floatRgbaData
        : undefined;
    if (floatRgbData && floatRgbaData) {
      throw new Error('BC6H compression accepts only one typed float source');
    }
    const typedFloatData = floatRgbaData ?? floatRgbData;
    const bytesPerTexel = floatRgbaData ? 16 : floatRgbData ? 12 : 4;
    const depth = compressor.algorithmName === 'ASTC' ? Number(options.depth ?? 1) : 1;
    if (!Number.isSafeInteger(depth) || depth <= 0) {
      throw new Error(`Invalid compression depth: ${String(options.depth)}`);
    }
    const { decodedBytes } = assertTextureDimensions(
      imageData.width,
      imageData.height,
      depth,
      bytesPerTexel,
      typedFloatData ? 'Compression typed float input' : 'Compression input'
    );
    const inputByteLength = typedFloatData?.byteLength ?? imageData.data.byteLength;
    if (inputByteLength !== decodedBytes) {
      throw new Error(
        `${typedFloatData ? 'Typed float' : 'RGBA'} input size mismatch: expected ${decodedBytes} bytes, got ${inputByteLength}`
      );
    }
    return await compressor.compress(imageData, options);
  } catch (error) {
    throw new TextureCodecError(
      `[CodecService] compress failed (${format}): ${toErrorMessage(error)}`,
      {
        code: getTextureCodecErrorCode(error) ?? 'ENCODE_FAILED',
        stage: 'compress',
        cause: error,
      }
    );
  }
}

export async function decompressByFormat(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  ensureDefaultDecompressorsRegistered();
  const decompressor = DecompressorRegistry.getByFormat(options.format);
  if (!decompressor) {
    throw new TextureCodecError(
      `[CodecService] decompress failed: no decompressor for format=${options.format}`,
      { code: 'UNSUPPORTED_FORMAT', stage: 'decompress' }
    );
  }

  try {
    assertTextureFileSize(compressedData, 'Compressed texture payload');
    assertTextureDimensions(options.width, options.height, 1, 4, 'Decompression output');
    return await decompressor.decompress(compressedData, options);
  } catch (error) {
    throw new TextureCodecError(
      `[CodecService] decompress failed (${options.format}): ${toErrorMessage(error)}`,
      {
        code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
        stage: 'decompress',
        cause: error,
      }
    );
  }
}

export function getCodecCapabilities(): CodecCapability[] {
  ensureDefaultCompressorsRegistered();
  ensureDefaultDecompressorsRegistered();
  const compressMap = new Map<string, string[]>();
  const decompressMap = new Map<string, string[]>();

  for (const algorithm of CompressorRegistry.getAllAlgorithms()) {
    compressMap.set(algorithm, CompressorRegistry.getSupportedFormats(algorithm));
  }
  for (const algorithm of DecompressorRegistry.getAllAlgorithms()) {
    decompressMap.set(algorithm, DecompressorRegistry.getSupportedFormats(algorithm));
  }

  const algorithms = new Set([
    ...compressMap.keys(),
    ...decompressMap.keys(),
  ]);

  return Array.from(algorithms).map((algorithm) => ({
    algorithm,
    compressFormats: compressMap.get(algorithm) ?? [],
    decompressFormats: decompressMap.get(algorithm) ?? [],
  }));
}
