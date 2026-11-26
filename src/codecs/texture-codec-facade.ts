import {
  getContainerTranscodeCapability,
  getContainerSupportedAssetEncodeFormats,
  getContainerSupportedDecodeFormats,
  getContainerSupportedEncodeFormats,
  getContainerSupportedTranscodeFormats,
  getContainerCodecRegistration,
  isContainerTranscodeSupported,
  type CodecContainer,
  type ContainerCodecRegistration,
} from '../core/index';
import {
  createDefaultContainerCodecs,
  type ContainerCodecEntry,
  type ContainerCodecPlugin,
} from './container-codecs';
import type { ASTCEncodeOptions } from './encoders/astc-encoder';
import type { BasisEncodeOptions } from './encoders/basis-encoder';
import type { CRNEncodeOptions } from './encoders/crn-encoder';
import type { DDSEncodeOptions } from './encoders/dds-encoder';
import type { KTXEncodeOptions } from './encoders/ktx-encoder';
import type { KTX2EncodeOptions } from './encoders/ktx2-encoder';
import type { PKMEncodeOptions } from './encoders/pkm-encoder';
import type { PVREncodeOptions } from './encoders/pvr/model';
import { TextureCodecError, getTextureCodecErrorCode } from '../core/index';
import {
  sourceImageDataToRgba8,
  type HdrToneMapper,
  type HdrToneMappingMode,
} from '../core/index';
import { assertSourceImageDataLayout } from '../core/index';
import { buildEncodeReport } from '../core/index';
import { flipRgbaRows } from '../core/index';
import {
  assertAllocationByteLength,
  assertTextureDimensions,
  assertTextureFileSize,
  checkedAdd,
} from '../core/index';
import { configureWasmRuntime, type WasmRuntimeConfig } from './wasm/wasm-runtime';
import type { DecodeResult } from '../core/index';
import type {
  TextureAsset,
  TextureAssetCompleteness,
  TextureChannelType,
  TextureColorSpace,
} from '../core/index';
import type {
  EncodeOptions,
  EncodeReport,
  EncodeResult,
  ImageData,
  SourceImageData,
} from '../core/index';

export type TextureContainer = CodecContainer;

export interface FacadeEncodeBaseOptions {
  flipY?: boolean;
  reportInputBytes?: number;
}

export interface FacadeSourceEncodeBaseOptions extends FacadeEncodeBaseOptions {
  hdrToneMapping?: HdrToneMappingMode;
  hdrExposure?: number;
  maxRange?: number;
}

export type TextureEncodeOptions = Record<string, unknown> & FacadeEncodeBaseOptions;

export type TextureSourceEncodeOptions = TextureEncodeOptions & FacadeSourceEncodeBaseOptions;

export interface ContainerEncodeOptionsMap {
  astc: ASTCEncodeOptions & FacadeEncodeBaseOptions;
  basis: BasisEncodeOptions & FacadeEncodeBaseOptions;
  crn: CRNEncodeOptions & FacadeEncodeBaseOptions;
  dds: Partial<DDSEncodeOptions> & FacadeEncodeBaseOptions;
  ktx: KTXEncodeOptions & FacadeEncodeBaseOptions;
  ktx2: KTX2EncodeOptions & FacadeEncodeBaseOptions;
  pkm: PKMEncodeOptions & FacadeEncodeBaseOptions;
  pvr: PVREncodeOptions & FacadeEncodeBaseOptions;
}

export type ContainerEncodeOptions<C extends TextureContainer = TextureContainer> =
  [TextureContainer] extends [C]
    ? TextureEncodeOptions
    : ContainerEncodeOptionsMap[C] & Record<string, unknown>;

export type ContainerSourceEncodeOptions<C extends TextureContainer = TextureContainer> =
  [TextureContainer] extends [C]
    ? TextureSourceEncodeOptions
    : ContainerEncodeOptionsMap[C] & FacadeSourceEncodeBaseOptions & Record<string, unknown>;

export type TextureAssetEncodeOptions = Record<string, unknown> & {
  format?: string;
  colorSpace?: 'linear' | 'srgb';
  generateMipmaps?: boolean;
  reportInputBytes?: number;
};

export type TextureDecodeOptions = {
  flipY?: boolean;
};

export type TextureTranscodeOptions = Record<string, unknown> & {
  format?: string;
};

export interface TextureTranscodeResult extends EncodeResult {
  mode: 'pixel-round-trip';
  preservesPayload: false;
  sourceContainer: TextureContainer;
  targetContainer: TextureContainer;
  sourceImage: DecodeResult;
  sourceAsset: TextureAsset;
}

export interface TextureCodecFacadeOptions {
  /**
   * Explicit subset or custom container plugins for tree-shakeable instantiation.
   * When omitted, all 8 built-in container codecs are registered.
   */
  codecs?:
    | Partial<Record<TextureContainer, ContainerCodecEntry>>
    | readonly ContainerCodecPlugin[];
  /** Optional WASM runtime configuration applied before codec execution. */
  wasm?: WasmRuntimeConfig;
  /** Optional custom HDR tone mapper used when falling back to RGBA8 encoding. */
  toneMapper?: HdrToneMapper;
}

// Signature overlap is intentional: BasisDecoder can read Basis-supercompressed
// KTX2. Auto-detection must still prefer the container-specific KTX2 decoder so
// the same file follows the same validation and pixel semantics as the KTX2 UI.
const DECODE_AUTO_PRIORITY: readonly TextureContainer[] = [
  'astc',
  'crn',
  'dds',
  'ktx2',
  'ktx',
  'pkm',
  'basis',
  'pvr',
];

function isCodecPluginList(
  codecs: NonNullable<TextureCodecFacadeOptions['codecs']>
): codecs is readonly ContainerCodecPlugin[] {
  return Array.isArray(codecs);
}

function resolveCodecMap(
  codecs: TextureCodecFacadeOptions['codecs']
): Partial<Record<TextureContainer, ContainerCodecEntry>> {
  if (!codecs) {
    const defaults = createDefaultContainerCodecs();
    assertRuntimeCodecCoverage(defaults);
    return defaults;
  }
  if (isCodecPluginList(codecs)) {
    const map: Partial<Record<TextureContainer, ContainerCodecEntry>> = {};
    for (const plugin of codecs) {
      map[plugin.container] = {
        encoder: plugin.encoder,
        decoder: plugin.decoder,
      };
    }
    return map;
  }
  return { ...codecs };
}

function assertRuntimeCodecCoverage(
  registry: Record<TextureContainer, ContainerCodecEntry>
): void {
  for (const container of Object.keys(registry) as TextureContainer[]) {
    const capability = getContainerCodecRegistration(container);
    const runtime = registry[container];
    if (capability.encode && !runtime.encoder) {
      throw new Error(`Missing runtime encoder for declared ${container} capability`);
    }
    if (capability.encodeAsset && !runtime.encoder) {
      throw new Error(`Missing runtime asset encoder for declared ${container} capability`);
    }
    if ((capability.decodePreview || capability.decodeAsset) && !runtime.decoder) {
      throw new Error(`Missing runtime decoder for declared ${container} capability`);
    }
  }
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function flipTypedRgbaRows<T extends Uint8Array | Uint16Array | Uint32Array | Float32Array>(
  data: T,
  width: number,
  height: number,
  depth = 1
): T {
  const rowSize = width * 4;
  const sliceSize = rowSize * height;
  const TypedArrayConstructor = data.constructor as {
    new (length: number): Uint8Array | Uint16Array | Uint32Array | Float32Array;
  };
  const flipped = new TypedArrayConstructor(data.length);

  for (let slice = 0; slice < depth; slice += 1) {
    const sliceOffset = slice * sliceSize;
    for (let row = 0; row < height; row += 1) {
      const sourceOffset = sliceOffset + row * rowSize;
      const targetOffset = sliceOffset + (height - 1 - row) * rowSize;
      flipped.set(data.subarray(sourceOffset, sourceOffset + rowSize), targetOffset);
    }
  }

  return flipped as T;
}

function flipEncodeInputRows<T extends Uint8Array | Uint16Array | Uint32Array | Float32Array>(
  data: T,
  width: number,
  atlasHeight: number,
  container: TextureContainer,
  options: TextureEncodeOptions | undefined
): T {
  if (container !== 'astc') {
    return flipTypedRgbaRows(data, width, atlasHeight);
  }

  const depth = Number(options?.depth ?? 1);
  if (!Number.isSafeInteger(depth) || depth <= 0) {
    throw new TextureCodecError(`Invalid ASTC depth: ${String(options?.depth)}`, {
      code: 'INVALID_INPUT',
      container,
      stage: 'encode',
    });
  }
  if (atlasHeight % depth !== 0) {
    throw new TextureCodecError(
      `Invalid ASTC 3D source image. Height (${atlasHeight}) must be divisible by depth (${depth}).`,
      { code: 'INVALID_INPUT', container, stage: 'encode' }
    );
  }

  return flipTypedRgbaRows(data, width, atlasHeight / depth, depth);
}

function getReportInputBytes(options: { reportInputBytes?: number } | undefined, fallbackBytes: number): number {
  const bytes = options?.reportInputBytes;
  return typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : fallbackBytes;
}

function stripFacadeOnlyEncodeOptions(
  options: TextureEncodeOptions | TextureAssetEncodeOptions | undefined
): Record<string, unknown> | undefined {
  if (!options) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(options).filter(
      ([key]) =>
        key !== 'flipY' &&
        key !== 'reportInputBytes' &&
        key !== 'hdrToneMapping' &&
        key !== 'hdrExposure'
    )
  );
}

function getTextureAssetPixelByteLength(asset: TextureAsset): number {
  let byteLength = 0;
  for (const layer of asset.layers) {
    for (const face of layer.faces) {
      for (const level of face.levels) {
        assertAllocationByteLength(level.data.byteLength, 'Texture asset level pixels');
        byteLength = checkedAdd(
          byteLength,
          level.data.byteLength,
          'Texture asset pixel byte length'
        );
      }
    }
  }
  return byteLength;
}

function withEncodeReport(
  result: EncodeResult,
  params: {
    container: TextureContainer;
    inputBytes: number;
    rawRgbaBytes: number;
    options?: Record<string, unknown>;
  }
): EncodeResult {
  const report: EncodeReport = buildEncodeReport({
    container: params.container,
    format: result.format,
    width: result.width,
    height: result.height,
    inputBytes: params.inputBytes,
    outputBytes: result.data.length,
    rawRgbaBytes: params.rawRgbaBytes,
    options: params.options,
  });

  return {
    ...result,
    report,
  };
}

function getMetadataString(
  metadata: Readonly<Record<string, unknown>>,
  key: string
): string | undefined {
  const value = metadata[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function normalizeColorSpace(value: string | undefined): TextureColorSpace {
  return value === 'linear' || value === 'srgb' ? value : 'unknown';
}

function normalizeChannelType(value: string | undefined): TextureChannelType {
  switch (value) {
    case 'unorm':
    case 'snorm':
    case 'uint':
    case 'sint':
    case 'float':
    case 'ufloat':
      return value;
    default:
      return 'unknown';
  }
}

function flipTextureOrientationY(orientation: string | undefined): string | undefined {
  return orientation?.replace(
    /(^|,)T=([ud])(?=,|$)/,
    (_match, prefix: string, direction: string) =>
      `${prefix}T=${direction === 'u' ? 'd' : 'u'}`
  );
}

function buildTextureAsset(
  container: TextureContainer,
  decoded: DecodeResult
): TextureAsset {
  const metadata = decoded.metadata ?? {};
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
  const declaredMipLevelCount = metadata.mipLevelCount;
  const sourceMipLevelCount =
    typeof declaredMipLevelCount === 'number' &&
    Number.isSafeInteger(declaredMipLevelCount) &&
    declaredMipLevelCount > 0
      ? declaredMipLevelCount
      : levels.length;
  const completeness: TextureAssetCompleteness =
    levels.length >= sourceMipLevelCount
      ? 'complete'
      : levels.length === 1
        ? 'base-level-only'
        : 'partial-mip-chain';

  return {
    container,
    dimension: '2d',
    sourceFormat: decoded.format,
    pixelFormat: getMetadataString(metadata, 'pixelFormat') ?? decoded.format,
    colorSpace: normalizeColorSpace(getMetadataString(metadata, 'colorSpace')),
    channelType: normalizeChannelType(getMetadataString(metadata, 'channelType')),
    alphaMode: 'unknown',
    orientation: getMetadataString(metadata, 'orientation'),
    swizzle: getMetadataString(metadata, 'swizzle'),
    semantic: 'unknown',
    sourceMipLevelCount,
    completeness,
    layers: [{ layer: 0, faces: [{ face: 0, levels }] }],
    metadata,
    rawMetadata: new Map(),
  };
}

function flipTextureAssetRows(asset: TextureAsset): TextureAsset {
  const orientation = flipTextureOrientationY(asset.orientation);
  return {
    ...asset,
    orientation,
    metadata: {
      ...asset.metadata,
      ...(orientation ? { orientation } : {}),
    },
    layers: asset.layers.map((layer) => ({
      ...layer,
      faces: layer.faces.map((face) => ({
        ...face,
        levels: face.levels.map((level) => ({
          ...level,
          data: flipTypedRgbaRows(level.data, level.width, level.height, level.depth),
        })),
      })),
    })),
  };
}

export class TextureCodecFacade {
  private readonly codecs: Partial<Record<TextureContainer, ContainerCodecEntry>>;
  private readonly toneMapper?: HdrToneMapper;

  constructor(options: TextureCodecFacadeOptions = {}) {
    if (options.wasm) {
      configureWasmRuntime(options.wasm);
    }
    this.codecs = resolveCodecMap(options.codecs);
    this.toneMapper = options.toneMapper;
  }

  async encode<C extends TextureContainer>(
    container: C,
    imageData: ImageData,
    options?: ContainerEncodeOptions<C>
  ): Promise<EncodeResult> {
    const rawOptions = options as TextureEncodeOptions | undefined;
    const flipY = rawOptions?.flipY === true;
    const format = rawOptions?.format;
    const inputBytes = getReportInputBytes(rawOptions, imageData.data.byteLength);
    const supportedFormats = this.getSupportedEncodeFormats(container);
    if (supportedFormats.length === 0) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encode ${container} failed: container capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'encode' }
      );
    }
    if (typeof format === 'string' && !supportedFormats.includes(format)) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encode ${container} failed: unsupported format=${format}`,
        { code: 'UNSUPPORTED_FORMAT', container, stage: 'encode' }
      );
    }

    const encoder = this.codecs[container]?.encoder;
    if (!encoder) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encode ${container} failed: unsupported container`,
        { code: 'UNSUPPORTED_CONTAINER', container, stage: 'encode' }
      );
    }
    try {
      const { decodedBytes } = assertTextureDimensions(
        imageData.width,
        imageData.height,
        1,
        4,
        'Encode input'
      );
      if (imageData.data.byteLength !== decodedBytes) {
        throw new TextureCodecError(
          `RGBA input size mismatch: expected ${decodedBytes} bytes, got ${imageData.data.byteLength}`,
          { code: 'INVALID_INPUT', container, stage: 'encode' }
        );
      }
      const normalizedImageData: ImageData = flipY
        ? {
            width: imageData.width,
            height: imageData.height,
            data: flipEncodeInputRows(
              imageData.data,
              imageData.width,
              imageData.height,
              container,
              rawOptions
            ),
          }
        : imageData;

      const normalizedOptions = stripFacadeOnlyEncodeOptions(rawOptions);

      const encoded = await encoder.encode(
        normalizedImageData,
        normalizedOptions as EncodeOptions | undefined
      );
      return withEncodeReport(encoded, {
        container,
        inputBytes,
        rawRgbaBytes: normalizedImageData.data.byteLength,
        options: normalizedOptions,
      });
    } catch (error) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encode ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'ENCODE_FAILED',
          container,
          stage: 'encode',
          cause: error,
        }
      );
    }
  }

  async encodeAsset(
    container: TextureContainer,
    asset: TextureAsset,
    options?: TextureAssetEncodeOptions
  ): Promise<EncodeResult> {
    const registration = getContainerCodecRegistration(container);
    const capability = registration.encodeAsset;
    if (!capability) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encodeAsset ${container} failed: asset encode capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'encodeAsset' }
      );
    }
    const format = options?.format ?? capability.formats[0];
    if (!capability.formats.includes(format)) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encodeAsset ${container} failed: unsupported format=${format}`,
        { code: 'UNSUPPORTED_FORMAT', container, stage: 'encodeAsset' }
      );
    }
    if (!capability.dimensions.includes(asset.dimension)) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encodeAsset ${container} failed: unsupported dimension=${asset.dimension}`,
        { code: 'UNSUPPORTED_DIMENSION', container, stage: 'encodeAsset' }
      );
    }

    const encoder = this.codecs[container]?.encoder;
    if (typeof encoder?.encodeAsset !== 'function') {
      throw new TextureCodecError(
        `[TextureCodecFacade] encodeAsset ${container} failed: runtime asset encoder unavailable`,
        { code: 'UNSUPPORTED_CONTAINER', container, stage: 'encodeAsset' }
      );
    }

    try {
      const rawRgbaBytes = getTextureAssetPixelByteLength(asset);
      const normalizedOptions = {
        ...stripFacadeOnlyEncodeOptions(options),
        format,
      };
      const encoded = await encoder.encodeAsset(asset, normalizedOptions);
      return withEncodeReport(encoded, {
        container,
        inputBytes: getReportInputBytes(options, rawRgbaBytes),
        rawRgbaBytes,
        options: normalizedOptions,
      });
    } catch (error) {
      throw new TextureCodecError(
        `[TextureCodecFacade] encodeAsset ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'ENCODE_FAILED',
          container,
          stage: 'encodeAsset',
          cause: error,
        }
      );
    }
  }

  async decodePreview(
    container: TextureContainer,
    fileData: Uint8Array,
    options: TextureDecodeOptions = {}
  ): Promise<DecodeResult> {
    if (this.getSupportedDecodeFormats(container).length === 0) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodePreview ${container} failed: container capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'decodePreview' }
      );
    }
    const decoder = this.codecs[container]?.decoder;
    if (!decoder) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodePreview ${container} failed: unsupported container`,
        { code: 'UNSUPPORTED_CONTAINER', container, stage: 'decodePreview' }
      );
    }
    try {
      assertTextureFileSize(fileData, `${container.toUpperCase()} file`);
      const decoded = await decoder.decode(fileData);
      if (!options.flipY) {
        return decoded;
      }
      const outputOrientation = decoded.metadata
        ? getMetadataString(decoded.metadata, 'outputOrientation')
        : undefined;

      return {
        ...decoded,
        data: flipRgbaRows(decoded.data, decoded.width, decoded.height),
        metadata: outputOrientation
          ? {
              ...decoded.metadata,
              outputOrientation: flipTextureOrientationY(outputOrientation),
            }
          : decoded.metadata,
        mipmaps: decoded.mipmaps?.map((mip) => ({
          ...mip,
          data: flipRgbaRows(mip.data, mip.width, mip.height),
        })),
      };
    } catch (error) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodePreview ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
          container,
          stage: 'decodePreview',
          cause: error,
        }
      );
    }
  }

  /** @deprecated Use decodePreview when requesting display-ready RGBA pixels. */
  async decode(
    container: TextureContainer,
    fileData: Uint8Array,
    options: TextureDecodeOptions = {}
  ): Promise<DecodeResult> {
    return this.decodePreview(container, fileData, options);
  }

  async decodeAsset(
    container: TextureContainer,
    fileData: Uint8Array,
    options: TextureDecodeOptions = {}
  ): Promise<TextureAsset> {
    const registration = getContainerCodecRegistration(container);
    if (!registration.decodeAsset) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodeAsset ${container} failed: asset decode capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'decodeAsset' }
      );
    }
    const decoder = this.codecs[container]?.decoder;
    if (!decoder) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodeAsset ${container} failed: unsupported container`,
        { code: 'UNSUPPORTED_CONTAINER', container, stage: 'decodeAsset' }
      );
    }
    try {
      assertTextureFileSize(fileData, `${container.toUpperCase()} file`);
      const asset = decoder.decodeAsset
        ? await decoder.decodeAsset(fileData)
        : buildTextureAsset(container, await decoder.decode(fileData));
      return options.flipY ? flipTextureAssetRows(asset) : asset;
    } catch (error) {
      throw new TextureCodecError(
        `[TextureCodecFacade] decodeAsset ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
          container,
          stage: 'decodeAsset',
          cause: error,
        }
      );
    }
  }

  async decodeAuto(fileData: Uint8Array): Promise<DecodeResult> {
    assertTextureFileSize(fileData);
    for (const container of DECODE_AUTO_PRIORITY) {
      const runtimeCodec = this.codecs[container];
      if (!runtimeCodec?.decoder || this.getSupportedDecodeFormats(container).length === 0) {
        continue;
      }
      if (!runtimeCodec.decoder.validate(fileData)) {
        continue;
      }
      return this.decodePreview(container, fileData);
    }
    throw new TextureCodecError('[TextureCodecFacade] decode failed: unknown container format', {
      code: 'UNSUPPORTED_CONTAINER',
      stage: 'decodeAuto',
    });
  }

  async transcodeViaPixels(
    sourceContainer: TextureContainer,
    targetContainer: TextureContainer,
    fileData: Uint8Array,
    options?: TextureTranscodeOptions
  ): Promise<TextureTranscodeResult> {
    if (!isContainerTranscodeSupported(sourceContainer, targetContainer)) {
      throw new TextureCodecError(
        `[TextureCodecFacade] transcodeViaPixels ${sourceContainer}->${targetContainer} failed: unsupported route`,
        { code: 'UNSUPPORTED_ROUTE', container: targetContainer, stage: 'transcodeViaPixels' }
      );
    }

    const capability = getContainerTranscodeCapability(sourceContainer, targetContainer);
    if (!capability) {
      throw new TextureCodecError(
        `[TextureCodecFacade] transcodeViaPixels ${sourceContainer}->${targetContainer} failed: missing route capability`,
        { code: 'CAPABILITY_DISABLED', container: targetContainer, stage: 'transcodeViaPixels' }
      );
    }

    const requestedFormat = typeof options?.format === 'string' ? options.format : undefined;
    if (
      requestedFormat &&
      !getContainerSupportedTranscodeFormats(sourceContainer, targetContainer).includes(
        requestedFormat
      )
    ) {
      throw new TextureCodecError(
        `[TextureCodecFacade] transcodeViaPixels ${sourceContainer}->${targetContainer} failed: unsupported target format=${requestedFormat}`,
        { code: 'UNSUPPORTED_FORMAT', container: targetContainer, stage: 'transcodeViaPixels' }
      );
    }

    try {
      const sourceImage = await this.decodePreview(sourceContainer, fileData, { flipY: false });
      const sourceAsset = buildTextureAsset(sourceContainer, sourceImage);

      if (
        targetContainer === 'dds' &&
        (sourceImage.width % 4 !== 0 || sourceImage.height % 4 !== 0)
      ) {
        throw new TextureCodecError(
          `DDS target formats require width and height to be multiples of 4, got ${sourceImage.width}x${sourceImage.height}`,
          { code: 'INVALID_INPUT', container: targetContainer, stage: 'transcodeViaPixels' }
        );
      }

      const encodeOptions: TextureEncodeOptions = {
        ...capability.defaultEncodeOptions,
        ...(options ?? {}),
        flipY: false,
      };

      const encoded = await this.encode(
        targetContainer,
        {
          width: sourceImage.width,
          height: sourceImage.height,
          data: sourceImage.data,
        },
        encodeOptions
      );

      return {
        ...encoded,
        mode: 'pixel-round-trip',
        preservesPayload: false,
        sourceContainer,
        targetContainer,
        sourceImage: {
          width: sourceImage.width,
          height: sourceImage.height,
          format: sourceImage.format,
          data: sourceImage.data,
        },
        sourceAsset,
      };
    } catch (error) {
      throw new TextureCodecError(
        `[TextureCodecFacade] transcodeViaPixels ${sourceContainer}->${targetContainer} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'TRANSCODE_FAILED',
          container: targetContainer,
          stage: 'transcodeViaPixels',
          cause: error,
        }
      );
    }
  }

  async encodeSource<C extends TextureContainer>(
    container: C,
    sourceImageData: SourceImageData,
    options?: ContainerSourceEncodeOptions<C>
  ): Promise<EncodeResult> {
    const rawOptions = options as TextureSourceEncodeOptions | undefined;
    assertSourceImageDataLayout(sourceImageData, 'Source encode input');
    assertTextureDimensions(
      sourceImageData.width,
      sourceImageData.height,
      1,
      4,
      'Source encode input'
    );
    assertAllocationByteLength(sourceImageData.data.byteLength, 'Source encode input pixels');
    const flipY = rawOptions?.flipY === true;
    const normalizedSourceImageData: SourceImageData = flipY
      ? {
          ...sourceImageData,
          data: flipEncodeInputRows(
            sourceImageData.data,
            sourceImageData.width,
            sourceImageData.height,
            container,
            rawOptions
          ),
        }
      : sourceImageData;

    const encoder = this.codecs[container]?.encoder;
    if (
      encoder &&
      typeof encoder.encodeSource === 'function' &&
      encoder.supportsSourceEncode?.(normalizedSourceImageData, rawOptions)
    ) {
      const supportedFormats = this.getSupportedEncodeFormats(container);
      if (supportedFormats.length === 0) {
        throw new TextureCodecError(
          `[TextureCodecFacade] encode ${container} failed: container capability disabled`,
          { code: 'CAPABILITY_DISABLED', container, stage: 'encodeSource' }
        );
      }
      if (typeof rawOptions?.format === 'string' && !supportedFormats.includes(rawOptions.format)) {
        throw new TextureCodecError(
          `[TextureCodecFacade] encode ${container} failed: unsupported format=${rawOptions.format}`,
          { code: 'UNSUPPORTED_FORMAT', container, stage: 'encodeSource' }
        );
      }
      try {
        const normalizedOptions = stripFacadeOnlyEncodeOptions(rawOptions);
        const encoded = await encoder.encodeSource(normalizedSourceImageData, normalizedOptions);
        return withEncodeReport(encoded, {
          container,
          inputBytes: getReportInputBytes(rawOptions, normalizedSourceImageData.data.byteLength),
          rawRgbaBytes: normalizedSourceImageData.data.byteLength,
          options: normalizedOptions,
        });
      } catch (error) {
        if (error instanceof TextureCodecError) {
          throw error;
        }
        // Preserve the original message verbatim for contract/golden compatibility
        // while attaching structured TextureCodecError metadata.
        throw new TextureCodecError(toErrorMessage(error), {
          code: getTextureCodecErrorCode(error) ?? 'ENCODE_FAILED',
          container,
          stage: 'encodeSource',
          cause: error,
        });
      }
    }

    const rgba8ImageData = await sourceImageDataToRgba8(normalizedSourceImageData, {
      toneMapping: rawOptions?.hdrToneMapping,
      exposure: rawOptions?.hdrExposure,
      toneMapper: this.toneMapper,
    });

    const normalizedOptions = rawOptions
      ? Object.fromEntries(
          Object.entries(rawOptions).filter(
            ([key]) => key !== 'flipY' && key !== 'hdrToneMapping' && key !== 'hdrExposure'
          )
        )
      : undefined;

    return this.encode(
      container,
      rgba8ImageData,
      normalizedOptions as ContainerEncodeOptions<C> | undefined
    );
  }

  getSupportedContainers(): TextureContainer[] {
    return (Object.keys(this.codecs) as TextureContainer[]).filter(
      (container) =>
        this.getSupportedEncodeFormats(container).length > 0 ||
        this.getSupportedAssetEncodeFormats(container).length > 0 ||
        this.getSupportedDecodeFormats(container).length > 0
    );
  }

  getSupportedEncodeFormats(container: TextureContainer): string[] {
    return getContainerSupportedEncodeFormats(container);
  }

  getSupportedAssetEncodeFormats(container: TextureContainer): string[] {
    return getContainerSupportedAssetEncodeFormats(container);
  }

  getSupportedDecodeFormats(container: TextureContainer): string[] {
    return getContainerSupportedDecodeFormats(container);
  }

  getSupportedTranscodeFormats(
    sourceContainer: TextureContainer,
    targetContainer: TextureContainer
  ): string[] {
    return getContainerSupportedTranscodeFormats(sourceContainer, targetContainer);
  }

  getCapability(container: TextureContainer): ContainerCodecRegistration {
    return getContainerCodecRegistration(container);
  }
}

export function createTextureCodecFacade(
  options?: TextureCodecFacadeOptions
): TextureCodecFacade {
  return new TextureCodecFacade(options);
}

export const textureCodecFacade = new TextureCodecFacade();
