/**
 * Basis Universal Encoder Implementation
 * Encodes images to .basis format using local WASM files
 */

import { BaseEncoder } from '../../core/index';
import type { ImageData, EncodeOptions, EncodeResult } from '../../core/index';
import { BasisProtocol, BasisTextureFormat } from '../../core/index';
import {
  getBasisEncoderModule,
  type BasisEncoderModule,
} from '../wasm/codec-runtime';
import {
  PARSER_HARD_LIMITS,
  assertAllocationByteLength,
  checkedAdd,
  checkedMultiply,
} from '../../core/index';

async function ensureEncoderInitialized(): Promise<BasisEncoderModule> {
  return getBasisEncoderModule();
}

type BasisEncoderInstance = InstanceType<BasisEncoderModule['BasisEncoder']>;

const ETC1S_QUALITY_MIN = 1;
const ETC1S_QUALITY_MAX = 255;
const ETC1S_COMPRESSION_MIN = 0;
const ETC1S_COMPRESSION_MAX = 5;
const UASTC_PACK_LEVEL_MIN = 0;
const UASTC_PACK_LEVEL_MAX = 4;
const UASTC_RDO_QUALITY_SCALAR_MIN = 0.001;
const UASTC_RDO_QUALITY_SCALAR_MAX = 10;
const BASIS_MIN_SCRATCH_BYTES = 64 * 1024;
const BASIS_SCRATCH_OVERHEAD_BYTES = 64 * 1024;

type BasisQualityPreset = 'fast' | 'normal' | 'high';

export interface NormalizedBasisEncodeOptions {
  format: 'ETC1S' | 'UASTC';
  quality?: BasisQualityPreset;
  qualityLevel?: number;
  compressionLevel?: number;
  uastcPackLevel?: number;
  uastcRdo: boolean;
  uastcRdoQualityScalar?: number;
  generateMipmaps: boolean;
  mipRenormalize: boolean;
  colorSpace?: 'srgb' | 'linear';
  perceptual: boolean;
  outputKTX2: boolean;
  yFlip: boolean;
  debug: boolean;
}

function assertBooleanOption(value: unknown, name: string, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`${name} must be a boolean`);
  }
  return value;
}

function assertIntegerOption(
  value: unknown,
  name: string,
  min: number,
  max: number
): number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value as number;
}

function getEtc1sQualityLevel(
  qualityLevel: unknown,
  quality: BasisQualityPreset | undefined
): number {
  if (qualityLevel !== undefined) {
    return assertIntegerOption(
      qualityLevel,
      'qualityLevel',
      ETC1S_QUALITY_MIN,
      ETC1S_QUALITY_MAX
    );
  }

  switch (quality) {
    case 'fast':
      return 64;
    case 'high':
      return 192;
    case 'normal':
    default:
      return 128;
  }
}

export function normalizeBasisEncodeOptions(
  options: BasisEncodeOptions = {}
): NormalizedBasisEncodeOptions {
  const format = options.format ?? 'ETC1S';
  if (format !== 'ETC1S' && format !== 'UASTC') {
    throw new Error('format must be ETC1S or UASTC');
  }

  const quality = options.quality;
  if (
    quality !== undefined &&
    quality !== 'fast' &&
    quality !== 'normal' &&
    quality !== 'high'
  ) {
    throw new Error('quality must be fast, normal, or high');
  }

  const colorSpace = options.colorSpace;
  if (colorSpace !== undefined && colorSpace !== 'srgb' && colorSpace !== 'linear') {
    throw new Error('colorSpace must be srgb or linear');
  }

  const common = {
    format,
    generateMipmaps: assertBooleanOption(
      options.generateMipmaps,
      'generateMipmaps',
      false
    ),
    mipRenormalize: assertBooleanOption(
      options.mipRenormalize,
      'mipRenormalize',
      false
    ),
    colorSpace,
    // Perceptual metrics corrupt normal/data texture semantics, so this is opt-in and disabled for linear data.
    perceptual:
      colorSpace === 'linear'
        ? false
        : assertBooleanOption(options.perceptual, 'perceptual', false),
    outputKTX2: assertBooleanOption(options.outputKTX2, 'outputKTX2', false),
    yFlip: assertBooleanOption(options.yFlip, 'yFlip', false),
    debug: assertBooleanOption(options.debug, 'debug', false),
  };

  if (format === 'ETC1S') {
    if (options.uastcPackLevel !== undefined) {
      throw new Error('uastcPackLevel is only valid for UASTC');
    }
    if (options.uastcRdo !== undefined || options.uastcRdoQualityScalar !== undefined) {
      throw new Error('UASTC RDO options are only valid for UASTC');
    }

    return {
      ...common,
      quality,
      qualityLevel: getEtc1sQualityLevel(options.qualityLevel, quality),
      compressionLevel: assertIntegerOption(
        options.compressionLevel ?? 2,
        'compressionLevel',
        ETC1S_COMPRESSION_MIN,
        ETC1S_COMPRESSION_MAX
      ),
      uastcRdo: false,
    };
  }

  if (quality !== undefined || options.qualityLevel !== undefined) {
    throw new Error('UASTC uses uastcPackLevel, not quality or qualityLevel');
  }
  if (options.compressionLevel !== undefined) {
    throw new Error('compressionLevel is only valid for ETC1S');
  }

  const uastcRdo = assertBooleanOption(options.uastcRdo, 'uastcRdo', false);
  let uastcRdoQualityScalar: number | undefined;
  if (options.uastcRdoQualityScalar !== undefined) {
    if (!uastcRdo) {
      throw new Error('uastcRdoQualityScalar requires uastcRdo=true');
    }
    if (
      typeof options.uastcRdoQualityScalar !== 'number' ||
      !Number.isFinite(options.uastcRdoQualityScalar) ||
      options.uastcRdoQualityScalar < UASTC_RDO_QUALITY_SCALAR_MIN ||
      options.uastcRdoQualityScalar > UASTC_RDO_QUALITY_SCALAR_MAX
    ) {
      throw new Error(
        `uastcRdoQualityScalar must be between ${UASTC_RDO_QUALITY_SCALAR_MIN} and ${UASTC_RDO_QUALITY_SCALAR_MAX}`
      );
    }
    uastcRdoQualityScalar = options.uastcRdoQualityScalar;
  } else if (uastcRdo) {
    uastcRdoQualityScalar = 1;
  }

  return {
    ...common,
    uastcPackLevel: assertIntegerOption(
      options.uastcPackLevel ?? 2,
      'uastcPackLevel',
      UASTC_PACK_LEVEL_MIN,
      UASTC_PACK_LEVEL_MAX
    ),
    uastcRdo,
    uastcRdoQualityScalar,
  };
}

function setKtx2SrgbTransferFunc(encoder: BasisEncoderInstance, isSrgb: boolean) {
  if (typeof encoder.setKTX2AndBasisSRGBTransferFunc === 'function') {
    encoder.setKTX2AndBasisSRGBTransferFunc(isSrgb);
    return;
  }

  if (typeof encoder.setKTX2SRGBTransferFunc === 'function') {
    encoder.setKTX2SRGBTransferFunc(isSrgb);
    return;
  }

  throw new Error('Basis encoder does not expose a KTX2 sRGB transfer function setter');
}

function setEtc1sCompressionLevel(encoder: BasisEncoderInstance, level: number) {
  if (typeof encoder.setCompressionLevel === 'function') {
    encoder.setCompressionLevel(level);
    return;
  }

  if (typeof encoder.setETC1SCompressionLevel === 'function') {
    encoder.setETC1SCompressionLevel(level);
    return;
  }

  throw new Error('Basis encoder does not expose an ETC1S compression level setter');
}

export interface BasisEncodeOptions extends EncodeOptions {
  /**
   * Texture format:
   * - 'ETC1S': Universal format (smaller size, good quality)
   * - 'UASTC': High quality format (larger size, excellent quality)
   */
  format?: 'ETC1S' | 'UASTC';

  /** ETC1S convenience preset. UASTC uses uastcPackLevel instead. */
  quality?: BasisQualityPreset;

  /**
   * ETC1S quality level (1-255, default: 128).
   */
  qualityLevel?: number;

  /**
   * Compression level (0-5 for ETC1S, affects encoding speed)
   * Higher = slower but better compression
   */
  compressionLevel?: number;

  /** UASTC pack effort level (0-4, default: 2). This is not a linear quality score. */
  uastcPackLevel?: number;

  /** Explicitly enable UASTC rate-distortion optimization. */
  uastcRdo?: boolean;

  /** UASTC RDO quality scalar (0.001-10). Lower values favor smaller output. */
  uastcRdoQualityScalar?: number;

  /**
   * Explicit transfer function / mip color space for KTX2 and Basis encoding.
   * Use `'linear'` for normal, roughness, metallic, and occlusion maps.
   */
  colorSpace?: 'srgb' | 'linear';

  /**
   * Renormalize unit normal vectors when generating mipmaps (default: false).
   */
  mipRenormalize?: boolean;

  /**
   * Enable perceptual color metrics for color textures (default: false).
   * Keep disabled for normal maps and data textures.
   */
  perceptual?: boolean;

  /**
   * Output as KTX2 file instead of .basis
   */
  outputKTX2?: boolean;

  /**
   * Y-flip the texture during encoding
   */
  yFlip?: boolean;

  /**
   * Enable debug output
   */
  debug?: boolean;
}

export function compactBasisEncoderOutput(
  outputBuffer: Uint8Array,
  byteLength: number
): Uint8Array {
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > outputBuffer.length) {
    throw new Error(
      `Invalid Basis encoder output size: ${byteLength} (capacity ${outputBuffer.length})`
    );
  }
  return outputBuffer.slice(0, byteLength);
}

function getMipLevelCount(width: number, height: number, generateMipmaps: boolean): number {
  if (!generateMipmaps) {
    return 1;
  }

  return Math.floor(Math.log2(Math.max(width, height))) + 1;
}

function getTotalMipTexels(width: number, height: number, mipLevels: number): number {
  let total = 0;
  let mipWidth = width;
  let mipHeight = height;
  for (let level = 0; level < mipLevels; level += 1) {
    total = checkedAdd(
      total,
      checkedMultiply(mipWidth, mipHeight, 'Basis mip texel count'),
      'Basis total mip texel count'
    );
    mipWidth = Math.max(1, mipWidth >> 1);
    mipHeight = Math.max(1, mipHeight >> 1);
  }
  return total;
}

export function getBasisEncoderScratchLimits(
  width: number,
  height: number,
  format: 'ETC1S' | 'UASTC',
  hasAlpha: boolean,
  generateMipmaps: boolean
): { initialBytes: number; maxBytes: number } {
  const mipLevels = getMipLevelCount(width, height, generateMipmaps);
  const estimatedBytes = BasisProtocol.estimateFileSize(
    width,
    height,
    format === 'UASTC' ? BasisTextureFormat.UASTC : BasisTextureFormat.ETC1S,
    hasAlpha,
    mipLevels
  );
  const totalMipTexels = getTotalMipTexels(width, height, mipLevels);
  const rawMipBytes = checkedMultiply(totalMipTexels, 4, 'Basis raw mip byte length');
  const maxBytes = Math.min(
    PARSER_HARD_LIMITS.maxFileBytes,
    checkedAdd(rawMipBytes, 1024 * 1024, 'Basis maximum output byte length')
  );
  const initialBytes = Math.min(
    maxBytes,
    Math.max(
      BASIS_MIN_SCRATCH_BYTES,
      checkedAdd(
        Math.ceil(estimatedBytes * 1.25),
        BASIS_SCRATCH_OVERHEAD_BYTES,
        'Basis initial output byte length'
      )
    )
  );
  assertAllocationByteLength(initialBytes, 'Basis initial scratch byte length');
  assertAllocationByteLength(maxBytes, 'Basis maximum scratch byte length');
  return { initialBytes, maxBytes };
}

function hasTransparentAlpha(data: Uint8Array): boolean {
  for (let offset = 3; offset < data.length; offset += 4) {
    if (data[offset] !== 255) {
      return true;
    }
  }
  return false;
}

function getUastcPackFlags(module: BasisEncoderModule, level: number): number {
  const exportedFlags = [
    module.cPackUASTCLevelFastest,
    module.cPackUASTCLevelFaster,
    module.cPackUASTCLevelDefault,
    module.cPackUASTCLevelSlower,
    module.cPackUASTCLevelVerySlow,
  ][level];
  // Older generated wrappers omit the named constants. The effort enum occupies
  // the low flag bits and its ABI values are the validated 0-4 pack levels.
  if (exportedFlags === undefined) {
    return level;
  }
  if (!Number.isSafeInteger(exportedFlags)) {
    throw new Error(`Basis module exposes an invalid UASTC pack level ${level}`);
  }
  return exportedFlags;
}

function encodeBasisAttempt(
  module: BasisEncoderModule,
  imageData: ImageData,
  options: NormalizedBasisEncodeOptions,
  capacity: number
): { data?: Uint8Array; requiredBytes?: number } {
  const encoder = new module.BasisEncoder() as BasisEncoderInstance;
  try {
    encoder.setSliceSourceImage(0, imageData.data, imageData.width, imageData.height, 0);
    encoder.setFormatMode(options.format === 'UASTC' ? 1 : 0);
    encoder.setCreateKTX2File(options.outputKTX2);
    encoder.setMipGen(options.generateMipmaps);
    if (options.colorSpace !== undefined) {
      const isSrgb = options.colorSpace === 'srgb';
      setKtx2SrgbTransferFunc(encoder, isSrgb);
      if (typeof encoder.setMipSRGB === 'function') {
        encoder.setMipSRGB(isSrgb);
      }
    }
    if (options.mipRenormalize && typeof encoder.setMipRenormalize === 'function') {
      encoder.setMipRenormalize(true);
    }
    encoder.setYFlip(options.yFlip);
    encoder.setPerceptual(options.perceptual);
    encoder.setDebug(options.debug);

    if (options.format === 'UASTC') {
      encoder.setPackUASTCFlags(getUastcPackFlags(module, options.uastcPackLevel!));
      encoder.setRDOUASTC(options.uastcRdo);
      if (options.uastcRdoQualityScalar !== undefined) {
        encoder.setRDOUASTCQualityScalar(options.uastcRdoQualityScalar);
      }
    } else {
      encoder.setQualityLevel(options.qualityLevel!);
      setEtc1sCompressionLevel(encoder, options.compressionLevel!);
    }

    const outputBuffer = new Uint8Array(capacity);
    const encodeToBuffer = encoder.encode as unknown as (output: Uint8Array) => number;
    const outputBytes = encodeToBuffer.call(encoder, outputBuffer);
    if (Number.isSafeInteger(outputBytes) && outputBytes > capacity) {
      return { requiredBytes: outputBytes };
    }
    if (!Number.isSafeInteger(outputBytes) || outputBytes <= 0) {
      return {};
    }
    return { data: compactBasisEncoderOutput(outputBuffer, outputBytes) };
  } finally {
    encoder.delete();
  }
}

export class BasisEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'Basis Universal';
  }

  getExtension(): string {
    return '.basis';
  }

  async encode(
    imageData: ImageData,
    options?: BasisEncodeOptions
  ): Promise<EncodeResult> {
    this.validateImageData(imageData);

    const { width, height, data } = imageData;

    // Validate dimensions
    const validation = BasisProtocol.validateDimensions(width, height);
    if (!validation.valid) {
      throw new Error(validation.message);
    }

    const normalizedOptions = normalizeBasisEncodeOptions(options);

    // Initialize encoder module
    const module = await ensureEncoderInitialized();

    try {
      const scratch = getBasisEncoderScratchLimits(
        width,
        height,
        normalizedOptions.format,
        hasTransparentAlpha(data),
        normalizedOptions.generateMipmaps
      );
      let capacity = scratch.initialBytes;
      let encodedData: Uint8Array | undefined;

      while (!encodedData) {
        const attempt = encodeBasisAttempt(module, imageData, normalizedOptions, capacity);
        encodedData = attempt.data;
        if (encodedData) {
          break;
        }
        if (capacity >= scratch.maxBytes) {
          throw new Error(
            `Encoding failed within the ${scratch.maxBytes}-byte output limit`
          );
        }
        capacity = Math.min(
          scratch.maxBytes,
          Math.max(attempt.requiredBytes ?? 0, capacity * 2)
        );
        assertAllocationByteLength(capacity, 'Basis retry scratch byte length');
      }

      return {
        data: encodedData,
        width,
        height,
        format: normalizedOptions.format,
      };
    } catch (error) {
      throw new Error(
        `Basis encoding failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Estimate output file size
   */
  estimateSize(
    width: number,
    height: number,
    format: 'ETC1S' | 'UASTC',
    hasAlpha: boolean,
    mipLevels: number = 1
  ): number {
    const basisFormat =
      format === 'UASTC'
        ? BasisTextureFormat.UASTC
        : BasisTextureFormat.ETC1S;
    return BasisProtocol.estimateFileSize(
      width,
      height,
      basisFormat,
      hasAlpha,
      mipLevels
    );
  }
}
