import {
  getTextureFormatDescriptorsForContainer,
  getTextureFormatIdsForContainer,
  type TextureFormatFileUploadCapability,
  type TextureFormatFileUploadChannels,
  type TextureFormatFileUploadConversion,
  type TextureFormatFileUploadInputKind,
} from './texture-format-descriptors';

export type CodecContainer =
  | 'astc'
  | 'basis'
  | 'crn'
  | 'dds'
  | 'ktx'
  | 'ktx2'
  | 'pkm'
  | 'pvr';

export type TextureDimensionCapability = '2d' | '3d' | 'cube' | '2d-array' | 'cube-array';
export type TextureMipCapability = 'none' | 'base-only' | 'available';
export type TextureMipGenerationCapability = 'none' | 'encoder' | 'format-dependent';

export type ContainerFileUploadInputKind = TextureFormatFileUploadInputKind;
export type ContainerFileUploadConversion = TextureFormatFileUploadConversion;
export type ContainerFileUploadChannelContract = TextureFormatFileUploadChannels;

export interface ContainerFileUploadInputContract extends TextureFormatFileUploadCapability {
  formats: readonly string[];
}

export interface ContainerDecodeCapability {
  formats: readonly string[];
  dimensions: readonly TextureDimensionCapability[];
  mipLevels: TextureMipCapability;
  arrays: boolean;
  cubemaps: boolean;
  outputPixelFormats: readonly string[];
}

export interface ContainerEncodeCapability {
  formats: readonly string[];
  /** Formats reachable from the shared image-file upload workflow. Defaults to all formats. */
  fileUploadFormats?: readonly string[];
  /** Source precision and semantic routes exposed by the shared image-file upload workflow. */
  fileUploadInputContracts?: readonly ContainerFileUploadInputContract[];
  dimensions: readonly TextureDimensionCapability[];
  mipGeneration: TextureMipGenerationCapability;
}

export interface ContainerAssetEncodeCapability {
  formats: readonly string[];
  dimensions: readonly TextureDimensionCapability[];
  mipLevels: TextureMipCapability;
  inputPixelFormats: readonly string[];
}

export interface PixelTranscodeRouteCapability {
  supportedTargetFormats: readonly string[];
  defaultEncodeOptions: Readonly<Record<string, string | number | boolean>>;
}

export interface ContainerCodecRegistration {
  container: CodecContainer;
  inspect: boolean;
  decodePreview: ContainerDecodeCapability | null;
  decodeAsset: ContainerDecodeCapability | null;
  encode: ContainerEncodeCapability | null;
  encodeAsset: ContainerAssetEncodeCapability | null;
  transcodeViaPixels: Readonly<
    Partial<Record<CodecContainer, PixelTranscodeRouteCapability>>
  > | null;
}

export interface ContainerCapability {
  encodeFormats: readonly string[];
  decodeFormats: readonly string[];
}

const ASTC_ENCODE_FORMATS = getTextureFormatIdsForContainer('astc', 'encode');
const ASTC_DECODE_FORMATS = getTextureFormatIdsForContainer('astc', 'previewDecode');
const BASIS_ENCODE_FORMATS = getTextureFormatIdsForContainer('basis', 'encode');
const CRN_ENCODE_FORMATS = getTextureFormatIdsForContainer('crn', 'encode');
const DDS_ENCODE_FORMATS = getTextureFormatIdsForContainer('dds', 'encode');
const DDS_DECODE_FORMATS = getTextureFormatIdsForContainer('dds', 'previewDecode');
const KTX_ENCODE_FORMATS = getTextureFormatIdsForContainer('ktx', 'encode');
const KTX_PREVIEW_FORMATS = getTextureFormatIdsForContainer('ktx', 'previewDecode');
const KTX_ASSET_FORMATS = getTextureFormatIdsForContainer('ktx', 'assetDecode');
const KTX2_ENCODE_FORMATS = getTextureFormatIdsForContainer('ktx2', 'encode');
const PKM_ENCODE_FORMATS = getTextureFormatIdsForContainer('pkm', 'encode');
const PKM_DECODE_FORMATS = getTextureFormatIdsForContainer('pkm', 'previewDecode');
const PVR_ENCODE_FORMATS = getTextureFormatIdsForContainer('pvr', 'encode');
const PVR_PREVIEW_FORMATS = getTextureFormatIdsForContainer('pvr', 'previewDecode');
const PVR_ASSET_FORMATS = getTextureFormatIdsForContainer('pvr', 'assetDecode');
const PVR_ASSET_ENCODE_FORMATS = getTextureFormatIdsForContainer('pvr', 'assetEncode');

const rgba8Preview = {
  dimensions: ['2d'],
  arrays: false,
  cubemaps: false,
  outputPixelFormats: ['rgba8'],
} as const;

function buildPvrFileUploadInputContracts(): ContainerFileUploadInputContract[] {
  const grouped = new Map<string, ContainerFileUploadInputContract>();
  for (const descriptor of getTextureFormatDescriptorsForContainer('pvr', 'encode')) {
    for (const upload of descriptor.capabilities.pvr?.fileUpload ?? []) {
      const key = [
        upload.inputKind,
        upload.conversion,
        upload.outputColorSpace,
        upload.channels,
      ].join(':');
      const current = grouped.get(key);
      if (current) {
        (current.formats as string[]).push(descriptor.id);
        continue;
      }
      const typedUpload: TextureFormatFileUploadCapability = upload;
      grouped.set(key, {
        inputKind: typedUpload.inputKind,
        formats: [descriptor.id],
        conversion: typedUpload.conversion,
        outputColorSpace: typedUpload.outputColorSpace,
        channels: typedUpload.channels,
      });
    }
  }
  return [...grouped.values()];
}

const PVR_FILE_UPLOAD_INPUT_CONTRACTS = buildPvrFileUploadInputContracts();

const PVR_FILE_UPLOAD_FORMATS = Object.freeze([
  ...new Set(PVR_FILE_UPLOAD_INPUT_CONTRACTS.flatMap((contract) => contract.formats)),
]);

export const CODEC_REGISTRY = {
  astc: {
    container: 'astc',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: ASTC_DECODE_FORMATS, mipLevels: 'none' },
    decodeAsset: { ...rgba8Preview, formats: ASTC_DECODE_FORMATS, mipLevels: 'none' },
    encode: {
      formats: ASTC_ENCODE_FORMATS,
      dimensions: ['2d', '3d'],
      mipGeneration: 'none',
    },
    encodeAsset: null,
    transcodeViaPixels: null,
  },
  basis: {
    container: 'basis',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: ['basis', 'ktx2'], mipLevels: 'available' },
    decodeAsset: { ...rgba8Preview, formats: ['basis', 'ktx2'], mipLevels: 'available' },
    encode: {
      formats: BASIS_ENCODE_FORMATS,
      dimensions: ['2d'],
      mipGeneration: 'encoder',
    },
    encodeAsset: null,
    transcodeViaPixels: null,
  },
  crn: {
    container: 'crn',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: ['crn'], mipLevels: 'base-only' },
    decodeAsset: {
      formats: ['crn'],
      dimensions: ['2d', 'cube'],
      mipLevels: 'available',
      arrays: false,
      cubemaps: true,
      outputPixelFormats: ['rgba8'],
    },
    encode: { formats: CRN_ENCODE_FORMATS, dimensions: ['2d'], mipGeneration: 'none' },
    encodeAsset: null,
    transcodeViaPixels: null,
  },
  dds: {
    container: 'dds',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: DDS_DECODE_FORMATS, mipLevels: 'base-only' },
    decodeAsset: {
      formats: DDS_DECODE_FORMATS,
      dimensions: ['2d', 'cube', '2d-array', 'cube-array'],
      mipLevels: 'available',
      arrays: true,
      cubemaps: true,
      outputPixelFormats: ['rgba8'],
    },
    encode: { formats: DDS_ENCODE_FORMATS, dimensions: ['2d'], mipGeneration: 'none' },
    encodeAsset: null,
    transcodeViaPixels: {
      ktx2: {
        supportedTargetFormats: ['ETC1S', 'UASTC'],
        defaultEncodeOptions: {
          format: 'UASTC',
          compressionLevel: 2,
          generateMipmaps: false,
          flipY: false,
        },
      },
    },
  },
  ktx: {
    container: 'ktx',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: KTX_PREVIEW_FORMATS, mipLevels: 'base-only' },
    decodeAsset: {
      formats: KTX_ASSET_FORMATS,
      dimensions: ['2d', 'cube', '2d-array', 'cube-array'],
      mipLevels: 'available',
      arrays: true,
      cubemaps: true,
      outputPixelFormats: ['rgba8'],
    },
    encode: { formats: KTX_ENCODE_FORMATS, dimensions: ['2d'], mipGeneration: 'none' },
    encodeAsset: null,
    transcodeViaPixels: null,
  },
  ktx2: {
    container: 'ktx2',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: ['ktx2'], mipLevels: 'base-only' },
    decodeAsset: {
      formats: ['ktx2'],
      dimensions: ['2d', 'cube', '2d-array', 'cube-array'],
      mipLevels: 'available',
      arrays: true,
      cubemaps: true,
      outputPixelFormats: ['rgba8'],
    },
    encode: {
      formats: KTX2_ENCODE_FORMATS,
      dimensions: ['2d'],
      mipGeneration: 'format-dependent',
    },
    encodeAsset: null,
    transcodeViaPixels: {
      dds: {
        supportedTargetFormats: ['BC1', 'BC3', 'BC7'],
        defaultEncodeOptions: {
          format: 'BC7',
          qualityLevel: 2,
          generateMipmaps: false,
          flipY: false,
        },
      },
    },
  },
  pkm: {
    container: 'pkm',
    inspect: false,
    decodePreview: { ...rgba8Preview, formats: PKM_DECODE_FORMATS, mipLevels: 'none' },
    decodeAsset: { ...rgba8Preview, formats: PKM_DECODE_FORMATS, mipLevels: 'none' },
    encode: { formats: PKM_ENCODE_FORMATS, dimensions: ['2d'], mipGeneration: 'none' },
    encodeAsset: null,
    transcodeViaPixels: null,
  },
  pvr: {
    container: 'pvr',
    inspect: true,
    decodePreview: {
      ...rgba8Preview,
      formats: PVR_PREVIEW_FORMATS,
      mipLevels: 'base-only',
    },
    decodeAsset: {
      formats: PVR_ASSET_FORMATS,
      dimensions: ['2d', '3d', 'cube', '2d-array', 'cube-array'],
      mipLevels: 'available',
      arrays: true,
      cubemaps: true,
      outputPixelFormats: ['rgba8', 'rgba16', 'rgba32f', 'rgba32u'],
    },
    encode: {
      formats: PVR_ENCODE_FORMATS,
      fileUploadFormats: PVR_FILE_UPLOAD_FORMATS,
      fileUploadInputContracts: PVR_FILE_UPLOAD_INPUT_CONTRACTS,
      dimensions: ['2d'],
      mipGeneration: 'encoder',
    },
    encodeAsset: {
      formats: PVR_ASSET_ENCODE_FORMATS,
      dimensions: ['2d', '3d', 'cube', '2d-array', 'cube-array'],
      mipLevels: 'available',
      inputPixelFormats: ['rgba8', 'rgba32f', 'rgba16', 'rgba32u'],
    },
    transcodeViaPixels: null,
  },
} as const satisfies Record<CodecContainer, ContainerCodecRegistration>;

export const CODEC_CONTAINERS = Object.freeze(
  Object.keys(CODEC_REGISTRY) as CodecContainer[]
);

export const CAPABILITY_MATRIX: Record<CodecContainer, ContainerCapability> =
  Object.fromEntries(
    CODEC_CONTAINERS.map((container) => {
      const registration = CODEC_REGISTRY[container];
      return [
        container,
        {
          encodeFormats: registration.encode?.formats ?? [],
          decodeFormats: registration.decodePreview?.formats ?? [],
        },
      ];
    })
  ) as unknown as Record<CodecContainer, ContainerCapability>;

export function getCodecRegistration(container: CodecContainer): ContainerCodecRegistration {
  return CODEC_REGISTRY[container];
}

export function getSupportedEncodeFormats(container: CodecContainer): string[] {
  return [...(CODEC_REGISTRY[container].encode?.formats ?? [])];
}

export function getSupportedFileUploadEncodeFormats(container: CodecContainer): string[] {
  const encode: ContainerEncodeCapability | null = CODEC_REGISTRY[container].encode;
  return [...(encode?.fileUploadFormats ?? encode?.formats ?? [])];
}

export function getFileUploadEncodeInputContracts(
  container: CodecContainer,
  format?: string
): ContainerFileUploadInputContract[] {
  const encode: ContainerEncodeCapability | null = CODEC_REGISTRY[container].encode;
  const contracts = encode?.fileUploadInputContracts ?? [];
  return contracts
    .filter((contract) => format === undefined || contract.formats.includes(format))
    .map((contract) => ({ ...contract, formats: [...contract.formats] }));
}

export function getFileUploadInputKind(source: {
  pixelFormat: string;
  dynamicRange: string;
}): ContainerFileUploadInputKind | null {
  if (source.pixelFormat === 'rgba8' && source.dynamicRange === 'sdr') {
    return 'rgba8-sdr';
  }
  if (source.pixelFormat === 'rgba32f' && source.dynamicRange === 'hdr') {
    return 'rgba32f-hdr';
  }
  return null;
}

export function getFileUploadEncodeInputContract(
  container: CodecContainer,
  format: string,
  source: { pixelFormat: string; dynamicRange: string }
): ContainerFileUploadInputContract | null {
  const inputKind = getFileUploadInputKind(source);
  if (!inputKind) {
    return null;
  }
  return getFileUploadEncodeInputContracts(container, format).find(
    (contract) => contract.inputKind === inputKind
  ) ?? null;
}

function assertFileUploadChannelContract(
  container: CodecContainer,
  format: string,
  source: {
    pixelFormat: string;
    data: Uint8Array | Uint16Array | Uint32Array | Float32Array;
  },
  channels: ContainerFileUploadChannelContract
): void {
  if (channels === 'rgba' || channels === 'alpha-only') {
    return;
  }
  const opaque = source.pixelFormat === 'rgba32f' ? 1 : 255;
  const data = source.data;
  for (let offset = 0; offset < data.length; offset += 4) {
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const alpha = data[offset + 3];
    const valid =
      channels === 'rgb-opaque'
        ? alpha === opaque
        : channels === 'binary-alpha'
          ? alpha === 0 || alpha === opaque
          : channels === 'red-zero-gb-opaque'
            ? green === 0 && blue === 0 && alpha === opaque
            : channels === 'rg-zero-b-opaque'
              ? blue === 0 && alpha === opaque
              : channels === 'luminance-opaque'
                ? red === green && red === blue && alpha === opaque
                : red === green && red === blue;
    if (!valid) {
      throw new Error(
        `${container.toUpperCase()} ${format} file-upload input violates channel contract=${channels} at texel=${offset / 4}`
      );
    }
  }
}

export function validateFileUploadEncodeInput(
  container: CodecContainer,
  format: string,
  source: {
    width: number;
    height: number;
    pixelFormat: string;
    dynamicRange: string;
    colorSpace?: string;
    data: Uint8Array | Uint16Array | Uint32Array | Float32Array;
  },
  options: { colorSpace?: string } = {}
): ContainerFileUploadInputContract {
  const expectedSamples = source.width * source.height * 4;
  if (
    !Number.isSafeInteger(source.width) ||
    source.width < 1 ||
    !Number.isSafeInteger(source.height) ||
    source.height < 1 ||
    !Number.isSafeInteger(expectedSamples) ||
    source.data.length !== expectedSamples
  ) {
    throw new Error(
      `${container.toUpperCase()} ${format} file-upload input has invalid dimensions or sample count`
    );
  }
  if (
    (source.pixelFormat === 'rgba8' && !(source.data instanceof Uint8Array)) ||
    (source.pixelFormat === 'rgba32f' && !(source.data instanceof Float32Array))
  ) {
    throw new Error(
      `${container.toUpperCase()} ${format} file-upload input data does not match pixelFormat=${source.pixelFormat}`
    );
  }
  const contract = getFileUploadEncodeInputContract(container, format, source);
  if (!contract) {
    const inputKind = getFileUploadInputKind(source) ?? `${source.pixelFormat}-${source.dynamicRange}`;
    throw new Error(
      `${container.toUpperCase()} ${format} is not available for file-upload input=${inputKind}`
    );
  }
  if (contract.outputColorSpace === 'linear' && source.colorSpace !== 'linear') {
    throw new Error(
      `${container.toUpperCase()} ${format} file-upload input requires a linear Rec.709 source, got color space=${source.colorSpace ?? 'none'}`
    );
  }
  if (contract.outputColorSpace === 'linear' && options.colorSpace === 'srgb') {
    throw new Error(`${container.toUpperCase()} ${format} file-upload input requires linear HDR color space`);
  }
  assertFileUploadChannelContract(container, format, source, contract.channels);
  return contract;
}

export function getSupportedAssetEncodeFormats(container: CodecContainer): string[] {
  return [...(CODEC_REGISTRY[container].encodeAsset?.formats ?? [])];
}

export function getSupportedDecodeFormats(container: CodecContainer): string[] {
  return [...(CODEC_REGISTRY[container].decodePreview?.formats ?? [])];
}
