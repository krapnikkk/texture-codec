import {
  TextureCodecError,
  assertTextureFileSize,
  flipRgbaRows,
  getContainerCodecRegistration,
  getContainerSupportedDecodeFormats,
  getTextureCodecErrorCode,
  type CodecContainer,
  type DecodeResult,
  type IDecoder,
  type TextureAsset,
  type TextureAssetCompleteness,
  type TextureChannelType,
  type TextureColorSpace,
} from '../core/index';
import type { ContainerCodecEntry, ContainerCodecPlugin } from './container-types';
import { configureWasmRuntime, type WasmRuntimeConfig } from './wasm/wasm-runtime';

export type TextureContainer = CodecContainer;

export type TextureDecodeOptions = {
  flipY?: boolean;
};

export interface ContainerDecoderEntry {
  readonly decoder: IDecoder;
}

export interface ContainerDecoderPlugin<C extends TextureContainer = TextureContainer>
  extends ContainerCodecPlugin<C> {
  readonly container: C;
  readonly decoder: IDecoder;
}

export interface TextureDecodeFacadeOptions {
  /**
   * Explicit subset or custom container decoders for tree-shakeable instantiation.
   */
  decoders:
    | Partial<Record<TextureContainer, IDecoder | ContainerDecoderEntry | ContainerCodecEntry>>
    | readonly ContainerDecoderPlugin[];
  /** Optional WASM runtime configuration applied before decoding. */
  wasm?: WasmRuntimeConfig;
}

// Signature overlap is intentional: BasisDecoder can read Basis-supercompressed
// KTX2. Auto-detection prefers KTX2 before Basis.
export const DECODE_AUTO_PRIORITY: readonly TextureContainer[] = [
  'astc',
  'crn',
  'dds',
  'ktx2',
  'ktx',
  'pkm',
  'basis',
  'pvr',
];

function isDecoderPluginList(
  decoders: TextureDecodeFacadeOptions['decoders']
): decoders is readonly ContainerDecoderPlugin[] {
  return Array.isArray(decoders);
}

function isIDecoder(value: unknown): value is IDecoder {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as IDecoder).decode === 'function' &&
    typeof (value as IDecoder).validate === 'function'
  );
}

function resolveDecoderMap(
  decoders: TextureDecodeFacadeOptions['decoders']
): Partial<Record<TextureContainer, IDecoder>> {
  const map: Partial<Record<TextureContainer, IDecoder>> = {};
  if (isDecoderPluginList(decoders)) {
    for (const plugin of decoders) {
      map[plugin.container] = plugin.decoder;
    }
    return map;
  }
  for (const [container, entry] of Object.entries(decoders) as Array<
    [TextureContainer, IDecoder | ContainerDecoderEntry | ContainerCodecEntry | undefined]
  >) {
    if (!entry) continue;
    if (isIDecoder(entry)) {
      map[container] = entry;
    } else if (entry.decoder) {
      map[container] = entry.decoder;
    }
  }
  return map;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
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

export function flipTypedRgbaRows<
  T extends Uint8Array | Uint16Array | Uint32Array | Float32Array,
>(data: T, width: number, height: number, depth = 1): T {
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

export function flipTextureOrientationY(orientation: string | undefined): string | undefined {
  return orientation?.replace(
    /(^|,)T=([ud])(?=,|$)/,
    (_match, prefix: string, direction: string) =>
      `${prefix}T=${direction === 'u' ? 'd' : 'u'}`
  );
}

export function buildTextureAsset(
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

export function flipTextureAssetRows(asset: TextureAsset): TextureAsset {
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

export class TextureDecodeFacade {
  private readonly decoders: Partial<Record<TextureContainer, IDecoder>>;

  constructor(options: TextureDecodeFacadeOptions) {
    if (options.wasm) {
      configureWasmRuntime(options.wasm);
    }
    this.decoders = resolveDecoderMap(options.decoders);
  }

  getRegisteredContainers(): TextureContainer[] {
    return Object.keys(this.decoders) as TextureContainer[];
  }

  getSupportedDecodeFormats(container: TextureContainer): string[] {
    if (!this.decoders[container]) {
      return [];
    }
    return [...getContainerSupportedDecodeFormats(container)];
  }

  detectContainer(fileData: Uint8Array): TextureContainer | null {
    for (const container of DECODE_AUTO_PRIORITY) {
      const decoder = this.decoders[container];
      if (!decoder || this.getSupportedDecodeFormats(container).length === 0) {
        continue;
      }
      if (decoder.validate(fileData)) {
        return container;
      }
    }
    return null;
  }

  async decodePreview(
    container: TextureContainer,
    fileData: Uint8Array,
    options: TextureDecodeOptions = {}
  ): Promise<DecodeResult> {
    if (this.getSupportedDecodeFormats(container).length === 0) {
      throw new TextureCodecError(
        `[TextureDecodeFacade] decodePreview ${container} failed: container capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'decodePreview' }
      );
    }
    const decoder = this.decoders[container];
    if (!decoder) {
      throw new TextureCodecError(
        `[TextureDecodeFacade] decodePreview ${container} failed: unsupported container`,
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
        `[TextureDecodeFacade] decodePreview ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
          container,
          stage: 'decodePreview',
          cause: error,
        }
      );
    }
  }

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
        `[TextureDecodeFacade] decodeAsset ${container} failed: asset decode capability disabled`,
        { code: 'CAPABILITY_DISABLED', container, stage: 'decodeAsset' }
      );
    }
    const decoder = this.decoders[container];
    if (!decoder) {
      throw new TextureCodecError(
        `[TextureDecodeFacade] decodeAsset ${container} failed: unsupported container`,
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
        `[TextureDecodeFacade] decodeAsset ${container} failed: ${toErrorMessage(error)}`,
        {
          code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
          container,
          stage: 'decodeAsset',
          cause: error,
        }
      );
    }
  }

  async decodeAuto(
    fileData: Uint8Array,
    options: TextureDecodeOptions = {}
  ): Promise<DecodeResult> {
    assertTextureFileSize(fileData);
    const container = this.detectContainer(fileData);
    if (!container) {
      throw new TextureCodecError('[TextureDecodeFacade] decode failed: unknown container format', {
        code: 'UNSUPPORTED_CONTAINER',
        stage: 'decodeAuto',
      });
    }
    return this.decodePreview(container, fileData, options);
  }
}
