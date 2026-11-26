export type TextureFormatFamily = 'astc' | 'etc' | 'bcn' | 'pvrtc' | 'atc' | 'raw';
export type TextureFormatChannels = 'r' | 'rg' | 'rgb' | 'rgba';
export type TextureFormatAlpha = 'none' | 'binary' | 'full';
export type TextureFormatColorSpace = 'linear' | 'srgb' | 'selectable';
export type TextureFormatChannelType =
  | 'unorm'
  | 'snorm'
  | 'uint'
  | 'float'
  | 'ufloat';

export type TextureFormatContainer =
  | 'astc'
  | 'basis'
  | 'crn'
  | 'dds'
  | 'ktx'
  | 'ktx2'
  | 'pkm'
  | 'pvr';

export type TextureFormatContainerOperation =
  | 'encode'
  | 'previewDecode'
  | 'assetDecode'
  | 'assetEncode';

export type TextureFormatFileUploadInputKind = 'rgba8-sdr' | 'rgba32f-hdr';
export type TextureFormatFileUploadConversion = 'direct' | 'tone-map-to-sdr' | 'preserve-hdr';
export type TextureFormatFileUploadChannels =
  | 'rgba'
  | 'rgb-opaque'
  | 'binary-alpha'
  | 'alpha-only'
  | 'red-zero-gb-opaque'
  | 'rg-zero-b-opaque'
  | 'luminance-opaque'
  | 'luminance-alpha';

export interface TextureFormatFileUploadCapability {
  readonly inputKind: TextureFormatFileUploadInputKind;
  readonly conversion: TextureFormatFileUploadConversion;
  readonly outputColorSpace: 'selectable' | 'linear';
  readonly channels: TextureFormatFileUploadChannels;
}

export interface TextureFormatContainerCapabilities {
  readonly encode?: true;
  readonly previewDecode?: true;
  readonly assetDecode?: true;
  readonly assetEncode?: true;
  readonly order?: number;
  readonly operationOrder?: Readonly<Partial<Record<TextureFormatContainerOperation, number>>>;
  readonly fileUpload?: readonly TextureFormatFileUploadCapability[];
}

export interface TextureFormatDescriptor {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly family: TextureFormatFamily;
  readonly block?: {
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    readonly bytes: number;
    readonly minimumWidth?: number;
    readonly minimumHeight?: number;
    readonly minimumDepth?: number;
  };
  readonly bytesPerTexel?: number;
  readonly channels: TextureFormatChannels;
  readonly alpha: TextureFormatAlpha;
  readonly colorSpace: TextureFormatColorSpace;
  readonly channelType: TextureFormatChannelType;
  readonly glInternalFormat?: number;
  readonly glBaseInternalFormat?: number;
  readonly vkFormats?: readonly {
    readonly key: string;
    readonly pixelFormat: string;
    readonly colorSpace: 'linear' | 'srgb';
    readonly channelType: TextureFormatChannelType;
  }[];
  readonly codec?: {
    readonly encode: boolean;
    readonly decode: boolean;
  };
  readonly pvr?: {
    readonly pixelFormat: string;
    readonly kind: 'block' | 'raw' | 'packed-float' | 'range';
    readonly codecFormat?: string;
    readonly channelType?: string;
    readonly perChannelType?: string;
    readonly alphaChannelType?: string;
    readonly srgbCodecFormat?: string;
  };
  readonly capabilities: Readonly<
    Partial<Record<TextureFormatContainer, TextureFormatContainerCapabilities>>
  >;
}

export const GL_FORMAT = Object.freeze({
  RED: 0x1903,
  RG: 0x8227,
  RGB: 0x1907,
  RGBA: 0x1908,
  ETC1_RGB8_OES: 0x8d64,
  ETC2_RGB8: 0x9274,
  ETC2_SRGB8: 0x9275,
  ETC2_RGB8_A1: 0x9276,
  ETC2_SRGB8_A1: 0x9277,
  ETC2_RGBA8: 0x9278,
  ETC2_SRGBA8: 0x9279,
  EAC_R11: 0x9270,
  EAC_R11_SIGNED: 0x9271,
  EAC_RG11: 0x9272,
  EAC_RG11_SIGNED: 0x9273,
  BC1_RGB: 0x83f0,
  BC1_RGBA: 0x83f1,
  BC2_RGBA: 0x83f2,
  BC3_RGBA: 0x83f3,
  PVRTC_4BPP_RGB: 0x8c00,
  PVRTC_2BPP_RGB: 0x8c01,
  PVRTC_4BPP_RGBA: 0x8c02,
  PVRTC_2BPP_RGBA: 0x8c03,
  ASTC_4x4: 0x93b0,
  ASTC_5x4: 0x93b1,
  ASTC_5x5: 0x93b2,
  ASTC_6x5: 0x93b3,
  ASTC_6x6: 0x93b4,
  ASTC_8x5: 0x93b5,
  ASTC_8x6: 0x93b6,
  ASTC_8x8: 0x93b7,
  ASTC_10x5: 0x93b8,
  ASTC_10x6: 0x93b9,
  ASTC_10x8: 0x93ba,
  ASTC_10x10: 0x93bb,
  ASTC_12x10: 0x93bc,
  ASTC_12x12: 0x93bd,
});

const descriptors: TextureFormatDescriptor[] = [];

function register(descriptor: TextureFormatDescriptor): void {
  if (descriptors.some(({ id }) => id === descriptor.id)) {
    throw new Error(`Duplicate texture format descriptor: ${descriptor.id}`);
  }
  descriptors.push(Object.freeze(descriptor));
}

const sdrUpload = (
  channels: TextureFormatFileUploadChannels
): readonly TextureFormatFileUploadCapability[] => [
  {
    inputKind: 'rgba8-sdr',
    conversion: 'direct',
    outputColorSpace: 'selectable',
    channels,
  },
];

const directUpload = (
  channels: TextureFormatFileUploadChannels
): readonly TextureFormatFileUploadCapability[] => [
  ...sdrUpload(channels),
  {
    inputKind: 'rgba32f-hdr',
    conversion: 'tone-map-to-sdr',
    outputColorSpace: 'selectable',
    channels,
  },
];

const hdrUpload = (
  channels: TextureFormatFileUploadChannels
): readonly TextureFormatFileUploadCapability[] => [
  {
    inputKind: 'rgba32f-hdr',
    conversion: 'preserve-hdr',
    outputColorSpace: 'linear',
    channels,
  },
];

const etcDefinitions = [
  ['ETC1_RGB', 8, 'rgb', 'none', 'linear', 'unorm', null, GL_FORMAT.ETC1_RGB8_OES, GL_FORMAT.RGB, 'ETC1_RGB8_UNORM', 'ETC1 RGB'],
  ['ETC2_RGB', 8, 'rgb', 'none', 'linear', 'unorm', 'ETC2_R8G8B8_UNORM_BLOCK', GL_FORMAT.ETC2_RGB8, GL_FORMAT.RGB, 'ETC2_RGB8_UNORM', 'ETC2 RGB'],
  ['ETC2_SRGB', 8, 'rgb', 'none', 'srgb', 'unorm', 'ETC2_R8G8B8_SRGB_BLOCK', GL_FORMAT.ETC2_SRGB8, GL_FORMAT.RGB, 'ETC2_RGB8_SRGB', 'ETC2 sRGB'],
  ['ETC2_RGBA', 16, 'rgba', 'full', 'linear', 'unorm', 'ETC2_R8G8B8A8_UNORM_BLOCK', GL_FORMAT.ETC2_RGBA8, GL_FORMAT.RGBA, 'ETC2_RGBA8_UNORM', 'ETC2 RGBA8'],
  ['ETC2_SRGBA8', 16, 'rgba', 'full', 'srgb', 'unorm', 'ETC2_R8G8B8A8_SRGB_BLOCK', GL_FORMAT.ETC2_SRGBA8, GL_FORMAT.RGBA, 'ETC2_RGBA8_SRGB', 'ETC2 sRGBA8'],
  ['ETC2_RGB_A1', 8, 'rgba', 'binary', 'linear', 'unorm', 'ETC2_R8G8B8A1_UNORM_BLOCK', GL_FORMAT.ETC2_RGB8_A1, GL_FORMAT.RGBA, 'ETC2_RGB8A1_UNORM', 'ETC2 RGBA1'],
  ['ETC2_SRGBA1', 8, 'rgba', 'binary', 'srgb', 'unorm', 'ETC2_R8G8B8A1_SRGB_BLOCK', GL_FORMAT.ETC2_SRGB8_A1, GL_FORMAT.RGBA, 'ETC2_RGB8A1_SRGB', 'ETC2 sRGBA1'],
  ['ETC2_R11', 8, 'r', 'none', 'linear', 'unorm', 'EAC_R11_UNORM_BLOCK', GL_FORMAT.EAC_R11, GL_FORMAT.RED, 'EAC_R11_UNORM', 'EAC R11'],
  ['ETC2_R11_SIGNED', 8, 'r', 'none', 'linear', 'snorm', 'EAC_R11_SNORM_BLOCK', GL_FORMAT.EAC_R11_SIGNED, GL_FORMAT.RED, 'EAC_R11_SNORM', 'EAC R11 Signed'],
  ['ETC2_RG11', 16, 'rg', 'none', 'linear', 'unorm', 'EAC_R11G11_UNORM_BLOCK', GL_FORMAT.EAC_RG11, GL_FORMAT.RG, 'EAC_RG11_UNORM', 'EAC RG11'],
  ['ETC2_RG11_SIGNED', 16, 'rg', 'none', 'linear', 'snorm', 'EAC_R11G11_SNORM_BLOCK', GL_FORMAT.EAC_RG11_SIGNED, GL_FORMAT.RG, 'EAC_RG11_SNORM', 'EAC RG11 Signed'],
] as const;

const pvrEtcFormats = new Set([
  'ETC1_RGB',
  'ETC2_RGB',
  'ETC2_RGBA',
  'ETC2_RGB_A1',
  'ETC2_R11',
  'ETC2_RG11',
  'ETC2_R11_SIGNED',
  'ETC2_RG11_SIGNED',
]);
const pkmEncodeFormats = new Set([
  'ETC2_RGB',
  'ETC2_RGBA',
  'ETC2_SRGB',
  'ETC2_SRGBA1',
]);
const pkmEncodeOrder = new Map([
  'ETC1',
  'ETC2_RGB',
  'ETC2_RGBA',
  'ETC2_RGBA1',
  'EAC_R11',
  'EAC_RG11',
  'ETC2_SRGB',
  'ETC2_SRGBA',
  'ETC2_SRGBA1',
].map((id, index) => [id, index]));
const pvrEtcPixelFormats: Record<string, string> = {
  ETC1_RGB: 'ETC1',
  ETC2_RGB: 'ETC2_RGB',
  ETC2_RGBA: 'ETC2_RGBA',
  ETC2_RGB_A1: 'ETC2_RGB_A1',
  ETC2_R11: 'EAC_R11',
  ETC2_RG11: 'EAC_RG11',
  ETC2_R11_SIGNED: 'EAC_R11',
  ETC2_RG11_SIGNED: 'EAC_RG11',
};

etcDefinitions.forEach((definition, index) => {
  const [id, bytes, channels, alpha, colorSpace, channelType, vkFormat, glInternalFormat, glBaseInternalFormat, pixelFormat, description] = definition;
  const pvr = pvrEtcFormats.has(id);
  const signed = channelType === 'snorm';
  const ldrChannels: TextureFormatFileUploadChannels =
    channels === 'r'
      ? 'luminance-opaque'
      : channels === 'rg'
        ? 'rg-zero-b-opaque'
        : alpha === 'binary'
          ? 'binary-alpha'
          : alpha === 'full'
            ? 'rgba'
            : 'rgb-opaque';
  register({
    id,
    displayName: description,
    description,
    family: 'etc',
    block: { width: 4, height: 4, depth: 1, bytes },
    channels,
    alpha,
    colorSpace,
    channelType,
    glInternalFormat,
    glBaseInternalFormat,
    vkFormats: vkFormat === null ? undefined : [{ key: vkFormat, pixelFormat, colorSpace, channelType }],
    codec: { encode: true, decode: true },
    pvr: pvr
      ? {
        pixelFormat: pvrEtcPixelFormats[id],
        kind: 'block',
        channelType:
            id === 'ETC2_R11'
              ? 'USHORT_NORM'
              : id === 'ETC2_RG11'
                ? 'UINT_NORM'
                : undefined,
        perChannelType:
            id === 'ETC2_R11_SIGNED'
              ? 'SSHORT_NORM'
              : id === 'ETC2_RG11_SIGNED'
                ? 'SINT_NORM'
                : undefined,
        srgbCodecFormat:
            id === 'ETC2_RGB'
              ? 'ETC2_SRGB'
              : id === 'ETC2_RGBA'
                ? 'ETC2_SRGBA8'
                : id === 'ETC2_RGB_A1'
                  ? 'ETC2_SRGBA1'
                  : undefined,
      }
      : undefined,
    capabilities: {
      ktx: signed
        ? undefined
        : { encode: true, previewDecode: true, assetDecode: true, order: index },
      pkm: signed
        ? undefined
        : {
          previewDecode: true,
          assetDecode: true,
          ...(pkmEncodeFormats.has(id) ? { encode: true as const } : {}),
          order: index,
          operationOrder: pkmEncodeFormats.has(id)
            ? { encode: pkmEncodeOrder.get(id) }
            : undefined,
        },
      pvr: pvr
        ? {
          encode: true,
          previewDecode: true,
          assetDecode: true,
          assetEncode: true,
          order: 200 + index,
          operationOrder: signed
            ? { encode: 530 + (id === 'ETC2_R11_SIGNED' ? 0 : 1), previewDecode: 220 + (id === 'ETC2_R11_SIGNED' ? 0 : 1), assetDecode: 220 + (id === 'ETC2_R11_SIGNED' ? 0 : 1) }
            : undefined,
          fileUpload: signed ? undefined : directUpload(ldrChannels),
        }
        : undefined,
    },
  });
});

const pkmAliases = [
  ['ETC1', 'ETC1 RGB', 'rgb', 'none', 8],
  ['ETC2_RGBA1', 'ETC2 RGBA1', 'rgba', 'binary', 8],
  ['EAC_R11', 'EAC R11', 'r', 'none', 8],
  ['EAC_RG11', 'EAC RG11', 'rg', 'none', 16],
  ['ETC2_SRGBA', 'ETC2 sRGBA8', 'rgba', 'full', 16],
] as const;
pkmAliases.forEach(([id, displayName, channels, alpha, bytes], index) => register({
  id,
  displayName,
  description: displayName,
  family: 'etc',
  block: { width: 4, height: 4, depth: 1, bytes },
  channels,
  alpha,
  colorSpace: id.startsWith('ETC2_S') ? 'srgb' : 'linear',
  channelType: 'unorm',
  capabilities: {
    pkm: { encode: true, order: 20 + index, operationOrder: { encode: pkmEncodeOrder.get(id) } },
  },
}));

const bcDefinitions = [
  ['BC1', 8, 'rgb', 'binary', GL_FORMAT.BC1_RGB, GL_FORMAT.RGB, ['BC1_RGB_UNORM_BLOCK', 'BC1_RGBA_UNORM_BLOCK'], ['BC1_RGB_SRGB_BLOCK', 'BC1_RGBA_SRGB_BLOCK']],
  ['BC2', 16, 'rgba', 'full', GL_FORMAT.BC2_RGBA, GL_FORMAT.RGBA, ['BC2_UNORM_BLOCK'], ['BC2_SRGB_BLOCK']],
  ['BC3', 16, 'rgba', 'full', GL_FORMAT.BC3_RGBA, GL_FORMAT.RGBA, ['BC3_UNORM_BLOCK'], ['BC3_SRGB_BLOCK']],
  ['BC4', 8, 'r', 'none', null, null, ['BC4_UNORM_BLOCK'], []],
  ['BC5', 16, 'rg', 'none', null, null, ['BC5_UNORM_BLOCK'], []],
  ['BC6H', 16, 'rgb', 'none', null, null, ['BC6H_UFLOAT_BLOCK'], []],
  ['BC7', 16, 'rgba', 'full', null, null, ['BC7_UNORM_BLOCK'], ['BC7_SRGB_BLOCK']],
] as const;
const signedBcVkFormats: Readonly<Record<string, readonly {
  key: string;
  pixelFormat: string;
  channelType: 'snorm' | 'float';
}[]>> = {
  BC4: [{ key: 'BC4_SNORM_BLOCK', pixelFormat: 'BC4_SNORM', channelType: 'snorm' }],
  BC5: [{ key: 'BC5_SNORM_BLOCK', pixelFormat: 'BC5_SNORM', channelType: 'snorm' }],
  BC6H: [{ key: 'BC6H_SFLOAT_BLOCK', pixelFormat: 'BC6H_SFLOAT', channelType: 'float' }],
};
bcDefinitions.forEach((definition, index) => {
  const [id, bytes, channels, alpha, glInternalFormat, glBaseInternalFormat, linearVk, srgbVk] = definition;
  const pvrLdr = id !== 'BC6H';
  const uploadChannels: TextureFormatFileUploadChannels =
    id === 'BC4'
      ? 'luminance-opaque'
      : id === 'BC5'
        ? 'rg-zero-b-opaque'
        : id === 'BC1'
          ? 'rgb-opaque'
          : 'rgba';
  register({
    id,
    displayName: id,
    description: id === 'BC1' ? 'BC1 (DXT1)' : id === 'BC2' ? 'BC2 (DXT3)' : id === 'BC3' ? 'BC3 (DXT5)' : id,
    family: 'bcn',
    block: { width: 4, height: 4, depth: 1, bytes },
    channels,
    alpha,
    colorSpace: id === 'BC6H' ? 'linear' : 'selectable',
    channelType: id === 'BC6H' ? 'ufloat' : 'unorm',
    glInternalFormat: glInternalFormat ?? undefined,
    glBaseInternalFormat: glBaseInternalFormat ?? undefined,
    vkFormats: [
      ...linearVk.map((key) => ({
        key,
        pixelFormat: id === 'BC6H' ? 'BC6H_UFLOAT' : `${id}_UNORM`,
        colorSpace: 'linear' as const,
        channelType: id === 'BC6H' ? 'ufloat' as const : 'unorm' as const,
      })),
      ...srgbVk.map((key) => ({
        key,
        pixelFormat: `${id}_SRGB`,
        colorSpace: 'srgb' as const,
        channelType: 'unorm' as const,
      })),
      ...(signedBcVkFormats[id] ?? []).map((variant) => ({
        ...variant,
        colorSpace: 'linear' as const,
      })),
    ],
    codec: { encode: true, decode: true },
    pvr: pvrLdr ? { pixelFormat: id, kind: 'block' } : undefined,
    capabilities: {
      crn: id === 'BC1' || id === 'BC3' ? { encode: true, order: index } : undefined,
      dds: { encode: true, previewDecode: true, assetDecode: true, order: index },
      ktx: index < 3
        ? { encode: true, previewDecode: true, assetDecode: true, order: 20 + index }
        : undefined,
      ktx2: id === 'BC6H' ? { encode: true, order: 20 } : undefined,
      pvr: pvrLdr
        ? {
          encode: true,
          previewDecode: true,
          assetDecode: true,
          assetEncode: true,
          order: 300 + index,
          operationOrder: id === 'BC7'
            ? { previewDecode: 340, assetDecode: 340 }
            : undefined,
          fileUpload: directUpload(uploadChannels),
        }
        : undefined,
    },
  });
});

['ATC', 'ATCA', 'ATCI'].forEach((id, index) => register({
  id,
  displayName: id,
  description: `Qualcomm ${id}`,
  family: 'atc',
  block: { width: 4, height: 4, depth: 1, bytes: id === 'ATC' ? 8 : 16 },
  channels: id === 'ATC' ? 'rgb' : 'rgba',
  alpha: id === 'ATC' ? 'none' : 'full',
  colorSpace: 'linear',
  channelType: 'unorm',
  capabilities: { dds: { previewDecode: true, assetDecode: true, order: 20 + index } },
}));

const pvrtcDefinitions = [
  ['PVRTC_2BPP_RGB', 8, 4, 16, 8, 'rgb', 'none', GL_FORMAT.PVRTC_2BPP_RGB],
  ['PVRTC_2BPP_RGBA', 8, 4, 16, 8, 'rgba', 'full', GL_FORMAT.PVRTC_2BPP_RGBA],
  ['PVRTC_4BPP_RGB', 4, 4, 8, 8, 'rgb', 'none', GL_FORMAT.PVRTC_4BPP_RGB],
  ['PVRTC_4BPP_RGBA', 4, 4, 8, 8, 'rgba', 'full', GL_FORMAT.PVRTC_4BPP_RGBA],
] as const;
pvrtcDefinitions.forEach(([id, width, height, minimumWidth, minimumHeight, channels, alpha, glInternalFormat], index) => register({
  id,
  displayName: id.replaceAll('_', ' '),
  description: id.replaceAll('_', ' '),
  family: 'pvrtc',
  block: { width, height, depth: 1, bytes: 8, minimumWidth, minimumHeight },
  channels,
  alpha,
  colorSpace: 'selectable',
  channelType: 'unorm',
  glInternalFormat,
  glBaseInternalFormat: channels === 'rgba' ? GL_FORMAT.RGBA : GL_FORMAT.RGB,
  codec: { encode: true, decode: true },
  pvr: { pixelFormat: id, kind: 'block' },
  capabilities: {
    ktx: {
      ...(index >= 2 ? { encode: true as const, assetDecode: true as const } : {}),
      previewDecode: true,
      order: 30 + index,
    },
    pvr: {
      encode: true,
      previewDecode: true,
      assetDecode: true,
      assetEncode: true,
      order: index,
      fileUpload: directUpload(channels === 'rgba' ? 'rgba' : 'rgb-opaque'),
    },
  },
}));

const astc2dBlocks = [
  ['4x4', 4, 4, GL_FORMAT.ASTC_4x4],
  ['5x4', 5, 4, GL_FORMAT.ASTC_5x4],
  ['5x5', 5, 5, GL_FORMAT.ASTC_5x5],
  ['6x5', 6, 5, GL_FORMAT.ASTC_6x5],
  ['6x6', 6, 6, GL_FORMAT.ASTC_6x6],
  ['8x5', 8, 5, GL_FORMAT.ASTC_8x5],
  ['8x6', 8, 6, GL_FORMAT.ASTC_8x6],
  ['8x8', 8, 8, GL_FORMAT.ASTC_8x8],
  ['10x5', 10, 5, GL_FORMAT.ASTC_10x5],
  ['10x6', 10, 6, GL_FORMAT.ASTC_10x6],
  ['10x8', 10, 8, GL_FORMAT.ASTC_10x8],
  ['10x10', 10, 10, GL_FORMAT.ASTC_10x10],
  ['12x10', 12, 10, GL_FORMAT.ASTC_12x10],
  ['12x12', 12, 12, GL_FORMAT.ASTC_12x12],
] as const;
astc2dBlocks.forEach(([id, width, height, glInternalFormat], index) => {
  register({
    id,
    displayName: `ASTC ${id.replace('x', '×')}`,
    description: `ASTC ${id.replace('x', '×')}`,
    family: 'astc',
    block: { width, height, depth: 1, bytes: 16 },
    channels: 'rgba',
    alpha: 'full',
    colorSpace: 'selectable',
    channelType: 'unorm',
    glInternalFormat,
    glBaseInternalFormat: GL_FORMAT.RGBA,
    codec: { encode: true, decode: true },
    capabilities: {
      astc: { encode: true, previewDecode: true, assetDecode: true, order: index },
      ktx: { encode: true, previewDecode: true, assetDecode: true, order: 40 + index },
    },
  });
  const pvrId = `ASTC_${id}`;
  register({
    id: pvrId,
    displayName: `ASTC ${id.replace('x', '×')}`,
    description: `ASTC ${id.replace('x', '×')}`,
    family: 'astc',
    block: { width, height, depth: 1, bytes: 16 },
    channels: 'rgba',
    alpha: 'full',
    colorSpace: 'selectable',
    channelType: 'unorm',
    pvr: { pixelFormat: pvrId, kind: 'block', codecFormat: id },
    capabilities: {
      pvr: {
        encode: true,
        previewDecode: true,
        assetDecode: true,
        assetEncode: true,
        order: 100 + index,
        // The Facade routes every HDR ASTC_4x4 source to the ASTC HDR encoder,
        // so 4x4 declares only the HDR-preserving upload, never tone mapping.
        fileUpload:
          id === '4x4'
            ? [...sdrUpload('rgba'), ...hdrUpload('rgb-opaque')]
            : directUpload('rgba'),
      },
    },
  });
});

const astc3dBlocks = [
  ['3x3x3', 3, 3, 3],
  ['4x3x3', 4, 3, 3],
  ['4x4x3', 4, 4, 3],
  ['4x4x4', 4, 4, 4],
  ['5x4x4', 5, 4, 4],
  ['5x5x4', 5, 5, 4],
  ['5x5x5', 5, 5, 5],
  ['6x5x5', 6, 5, 5],
  ['6x6x5', 6, 6, 5],
  ['6x6x6', 6, 6, 6],
] as const;
astc3dBlocks.forEach(([id, width, height, depth], index) => register({
  id,
  displayName: `ASTC ${id.replaceAll('x', '×')}`,
  description: `ASTC ${id.replaceAll('x', '×')}`,
  family: 'astc',
  block: { width, height, depth, bytes: 16 },
  channels: 'rgba',
  alpha: 'full',
  colorSpace: 'selectable',
  channelType: 'unorm',
  codec: { encode: true, decode: false },
  capabilities: { astc: { encode: true, order: 20 + index } },
}));

['ETC1S', 'UASTC'].forEach((id, index) => register({
  id,
  displayName: id,
  description: `Basis ${id}`,
  family: id === 'UASTC' ? 'astc' : 'etc',
  channels: 'rgba',
  alpha: 'full',
  colorSpace: 'selectable',
  channelType: 'unorm',
  vkFormats: [
    { key: 'R8G8B8A8_UNORM', pixelFormat: 'RGBA8', colorSpace: 'linear', channelType: 'unorm' },
    { key: 'R8G8B8A8_SRGB', pixelFormat: 'RGBA8', colorSpace: 'srgb', channelType: 'unorm' },
  ],
  capabilities: {
    basis: { encode: true, order: index },
    ktx2: { encode: true, order: index },
  },
}));

const rawDefinitions = [
  ['A8', 'rgba', 'full', 'unorm', 1, 'A8'],
  ['R8', 'r', 'none', 'unorm', 1, 'R8'],
  ['RG8', 'rg', 'none', 'unorm', 2, 'RG8'],
  ['L8', 'r', 'none', 'unorm', 1, 'L8'],
  ['LA8', 'rg', 'full', 'unorm', 2, 'LA8'],
  ['AL8', 'rg', 'full', 'unorm', 2, 'AL8'],
  ['AL4', 'rg', 'full', 'unorm', 1, 'AL4'],
  ['RGB8', 'rgb', 'none', 'unorm', 3, 'RGB8'],
  ['RGBA8', 'rgba', 'full', 'unorm', 4, 'RGBA8'],
  ['BGRA8', 'rgba', 'full', 'unorm', 4, 'BGRA8'],
  ['R5G6B5', 'rgb', 'none', 'unorm', 2, 'R5G6B5'],
  ['RGBA4', 'rgba', 'full', 'unorm', 2, 'RGBA4'],
  ['ARGB4', 'rgba', 'full', 'unorm', 2, 'ARGB4'],
  ['R5G5B5A1', 'rgba', 'binary', 'unorm', 2, 'R5G5B5A1'],
  ['A1R5G5B5', 'rgba', 'binary', 'unorm', 2, 'A1R5G5B5'],
  ['RG16F', 'rg', 'none', 'float', 4, 'RG16F'],
  ['RGBA32F', 'rgba', 'full', 'float', 16, 'RGBA32F'],
  ['RG16_UINT', 'rg', 'none', 'uint', 4, 'RG16_UINT'],
  ['RG32_UINT', 'rg', 'none', 'uint', 8, 'RG32_UINT'],
  ['RGBA16F', 'rgba', 'full', 'float', 8, 'RGBA16F'],
  ['L16', 'r', 'none', 'unorm', 2, 'L16'],
  ['R16F', 'r', 'none', 'float', 2, 'R16F'],
  ['R32F', 'r', 'none', 'float', 4, 'R32F'],
  ['RG32F', 'rg', 'none', 'float', 8, 'RG32F'],
  ['RGB16F', 'rgb', 'none', 'float', 6, 'RGB16F'],
  ['RGB32F', 'rgb', 'none', 'float', 12, 'RGB32F'],
  ['R16_UINT', 'r', 'none', 'uint', 2, 'R16_UINT'],
  ['R32_UINT', 'r', 'none', 'uint', 4, 'R32_UINT'],
  ['L32', 'r', 'none', 'uint', 4, 'L32'],
] as const;
const preserveHdrUploads = new Map<string, TextureFormatFileUploadChannels>([
  ['R16F', 'red-zero-gb-opaque'],
  ['R32F', 'red-zero-gb-opaque'],
  ['RG16F', 'rg-zero-b-opaque'],
  ['RG32F', 'rg-zero-b-opaque'],
  ['RGB16F', 'rgb-opaque'],
  ['RGB32F', 'rgb-opaque'],
  ['RGBA16F', 'rgba'],
  ['RGBA32F', 'rgba'],
]);
const rawDirectUploadChannels = new Map<string, TextureFormatFileUploadChannels>([
  ['A8', 'alpha-only'],
  ['R8', 'red-zero-gb-opaque'],
  ['RG8', 'rg-zero-b-opaque'],
  ['L8', 'luminance-opaque'],
  ['LA8', 'luminance-alpha'],
  ['AL8', 'luminance-alpha'],
  ['AL4', 'luminance-alpha'],
  ['RGB8', 'rgb-opaque'],
  ['RGBA8', 'rgba'],
  ['BGRA8', 'rgba'],
  ['R5G6B5', 'rgb-opaque'],
  ['RGBA4', 'rgba'],
  ['ARGB4', 'rgba'],
  ['R5G5B5A1', 'binary-alpha'],
  ['A1R5G5B5', 'binary-alpha'],
]);
const rawVkFormats: Record<string, readonly string[]> = {
  R8: ['R8_UNORM', 'R8_SRGB'],
  RG8: ['R8G8_UNORM', 'R8G8_SRGB'],
  RGB8: ['R8G8B8_UNORM', 'R8G8B8_SRGB'],
  RGBA8: ['R8G8B8A8_UNORM', 'R8G8B8A8_SRGB'],
  R16F: ['R16_SFLOAT'],
  RG16F: ['R16G16_SFLOAT'],
  RGB16F: ['R16G16B16_SFLOAT'],
  RGBA16F: ['R16G16B16A16_SFLOAT'],
  R32F: ['R32_SFLOAT'],
  RG32F: ['R32G32_SFLOAT'],
  RGB32F: ['R32G32B32_SFLOAT'],
  RGBA32F: ['R32G32B32A32_SFLOAT'],
};
const pvrRawDecodeOrder = new Map([
  'A8', 'R8', 'RG8', 'R16F', 'R32F', 'L8', 'L16', 'L32', 'LA8', 'AL8', 'AL4',
  'RGB8', 'RGBA8', 'BGRA8', 'RG16F', 'RG32F', 'RGB16F', 'RGB32F', 'R16_UINT',
  'R32_UINT', 'RGBA16F', 'RG16_UINT', 'RG32_UINT', 'RGBA32F', 'R5G6B5', 'RGBA4',
  'ARGB4', 'R5G5B5A1', 'A1R5G5B5',
].map((id, index) => [id, 400 + index]));
rawDefinitions.forEach(([id, channels, alpha, channelType, bytesPerTexel, pvrPixelFormat], index) => {
  const directChannels = rawDirectUploadChannels.get(id);
  const hdrChannels = preserveHdrUploads.get(id);
  const vkKeys = rawVkFormats[id] ?? [];
  register({
    id,
    displayName: id,
    description: id,
    family: 'raw',
    bytesPerTexel,
    channels,
    alpha,
    colorSpace: channelType === 'float' || channelType === 'uint' ? 'linear' : 'selectable',
    channelType,
    vkFormats: vkKeys.map((key) => ({
      key,
      pixelFormat: id,
      colorSpace: key.endsWith('_SRGB') ? 'srgb' as const : 'linear' as const,
      channelType,
    })),
    pvr: { pixelFormat: pvrPixelFormat, kind: 'raw' },
    capabilities: {
      ktx2:
        id === 'RGBA16F'
          ? { encode: true, order: 30 }
          : id === 'RGBA32F'
            ? { encode: true, order: 31 }
            : undefined,
      pvr: {
        encode: true,
        previewDecode: true,
        assetDecode: true,
        assetEncode: true,
        order: 400 + index,
        operationOrder: {
          previewDecode: pvrRawDecodeOrder.get(id),
          assetDecode: pvrRawDecodeOrder.get(id),
          assetEncode: id === 'RGBA8' ? -1 : undefined,
        },
        fileUpload: [
          ...(directChannels ? directUpload(directChannels) : []),
          ...(hdrChannels ? hdrUpload(hdrChannels) : []),
        ],
      },
    },
  });
});

const additionalRawVkDefinitions = [
  ['R16', 'r', 2, ['R16_UNORM']],
  ['RG16', 'rg', 4, ['R16G16_UNORM']],
  ['RGB16', 'rgb', 6, ['R16G16B16_UNORM']],
  ['RGBA16', 'rgba', 8, ['R16G16B16A16_UNORM']],
] as const;
additionalRawVkDefinitions.forEach(([id, channels, bytesPerTexel, vkFormats]) => register({
  id,
  displayName: id,
  description: id,
  family: 'raw',
  bytesPerTexel,
  channels,
  alpha: id === 'RGBA16' ? 'full' : 'none',
  colorSpace: 'linear',
  channelType: 'unorm',
  vkFormats: vkFormats.map((key) => ({ key, pixelFormat: id, colorSpace: 'linear', channelType: 'unorm' })),
  capabilities: {},
}));

const pvrSpecialFormats = [
  ['B10G11R11_UFLOAT', 'rgb', 'none', 'ufloat', 'B10G11R11_UFLOAT', 'rgb-opaque'],
  ['RGB9E5_UFLOAT', 'rgb', 'none', 'ufloat', 'RGB9E5_UFLOAT', 'rgb-opaque'],
  ['RGBM', 'rgb', 'none', 'ufloat', 'RGBM', null],
  ['RGBD', 'rgb', 'none', 'ufloat', 'RGBD', null],
] as const;
pvrSpecialFormats.forEach(([id, channels, alpha, channelType, pixelFormat, uploadChannels], index) => register({
  id,
  displayName: id,
  description: id,
  family: 'raw',
  bytesPerTexel: 4,
  channels,
  alpha,
  colorSpace: 'linear',
  channelType,
  pvr: {
    pixelFormat,
    kind: id === 'RGBM' || id === 'RGBD' ? 'range' : 'packed-float',
    perChannelType:
      id === 'B10G11R11_UFLOAT'
        ? 'UFLOAT'
        : id === 'RGB9E5_UFLOAT'
          ? 'UINT_NORM'
          : undefined,
    alphaChannelType: id === 'B10G11R11_UFLOAT' ? 'UBYTE_NORM' : undefined,
  },
  capabilities: {
    pvr: {
      encode: true,
      previewDecode: true,
      assetDecode: true,
      assetEncode: true,
      order: 500 + index,
      operationOrder: id === 'RGBM' || id === 'RGBD'
        ? { encode: 550 + (id === 'RGBM' ? 0 : 1), previewDecode: 600 + (id === 'RGBM' ? 0 : 1), assetDecode: 600 + (id === 'RGBM' ? 0 : 1) }
        : undefined,
      fileUpload: uploadChannels ? hdrUpload(uploadChannels) : undefined,
    },
  },
}));

const pvrBcnAliases = [
  ['BC4_SIGNED', 'BC4', 'r', 'none', 'snorm', 8, 'SBYTE_NORM'],
  ['BC5_SIGNED', 'BC5', 'rg', 'none', 'snorm', 16, 'SBYTE_NORM'],
  ['BC6H_UFLOAT', 'BC6H', 'rgb', 'none', 'ufloat', 16, null],
  ['BC6H_SFLOAT', 'BC6H', 'rgb', 'none', 'float', 16, null],
] as const;
pvrBcnAliases.forEach(([id, pixelFormat, channels, alpha, channelType, bytes, perChannelType], index) => register({
  id,
  displayName: id,
  description: id,
  family: 'bcn',
  block: { width: 4, height: 4, depth: 1, bytes },
  channels,
  alpha,
  colorSpace: 'linear',
  channelType,
  pvr: { pixelFormat, kind: 'block', perChannelType: perChannelType ?? undefined },
  capabilities: {
    pvr: {
      encode: true,
      previewDecode: true,
      assetDecode: true,
      assetEncode: true,
      order: 320 + index,
      operationOrder:
        id === 'BC4_SIGNED' || id === 'BC5_SIGNED'
          ? {
            encode: 540 + (id === 'BC4_SIGNED' ? 0 : 1),
            previewDecode: 320 + (id === 'BC4_SIGNED' ? 0 : 1),
            assetDecode: 320 + (id === 'BC4_SIGNED' ? 0 : 1),
          }
          : {
            encode: 520 + (id === 'BC6H_UFLOAT' ? 0 : 1),
            previewDecode: 330 + (id === 'BC6H_UFLOAT' ? 0 : 1),
            assetDecode: 330 + (id === 'BC6H_UFLOAT' ? 0 : 1),
          },
      fileUpload: id.startsWith('BC6H') ? hdrUpload('rgb-opaque') : undefined,
    },
  },
}));

export const TEXTURE_FORMAT_DESCRIPTORS: readonly TextureFormatDescriptor[] =
  Object.freeze(descriptors);

export function validateTextureFormatDescriptors(
  registry: readonly TextureFormatDescriptor[] = TEXTURE_FORMAT_DESCRIPTORS
): void {
  const ids = new Set<string>();
  for (const descriptor of registry) {
    if (ids.has(descriptor.id)) {
      throw new Error(`Duplicate texture format descriptor: ${descriptor.id}`);
    }
    ids.add(descriptor.id);
    if (
      descriptor.block &&
      (!Number.isSafeInteger(descriptor.block.width) || descriptor.block.width < 1 ||
        !Number.isSafeInteger(descriptor.block.height) || descriptor.block.height < 1 ||
        !Number.isSafeInteger(descriptor.block.depth) || descriptor.block.depth < 1 ||
        !Number.isSafeInteger(descriptor.block.bytes) || descriptor.block.bytes < 1)
    ) {
      throw new Error(`Invalid texture block descriptor: ${descriptor.id}`);
    }
    if (
      (descriptor.glInternalFormat === undefined) !==
      (descriptor.glBaseInternalFormat === undefined)
    ) {
      throw new Error(`Incomplete GL texture format descriptor: ${descriptor.id}`);
    }
    if (
      descriptor.capabilities.ktx &&
      (descriptor.glInternalFormat === undefined || descriptor.glBaseInternalFormat === undefined)
    ) {
      throw new Error(`KTX capability is missing GL format data: ${descriptor.id}`);
    }
    if (descriptor.capabilities.pvr && !descriptor.pvr) {
      throw new Error(`PVR capability is missing PVR format data: ${descriptor.id}`);
    }
    if (
      descriptor.capabilities.pvr?.fileUpload?.length &&
      descriptor.capabilities.pvr.encode !== true
    ) {
      throw new Error(`PVR file-upload capability is missing encode support: ${descriptor.id}`);
    }
    // A source matches the first contract of its input kind, so a second one
    // for the same kind could never be reached.
    const uploadKinds = (descriptor.capabilities.pvr?.fileUpload ?? []).map(({ inputKind }) => inputKind);
    if (new Set(uploadKinds).size !== uploadKinds.length) {
      throw new Error(`PVR file-upload capability declares an input kind twice: ${descriptor.id}`);
    }
  }
}

validateTextureFormatDescriptors();

const descriptorById = new Map(
  TEXTURE_FORMAT_DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor])
);

export function getTextureFormatDescriptor(id: string): TextureFormatDescriptor | null {
  return descriptorById.get(id) ?? null;
}

export function getTextureFormatDescriptorsForContainer(
  container: TextureFormatContainer,
  operation: TextureFormatContainerOperation
): TextureFormatDescriptor[] {
  return TEXTURE_FORMAT_DESCRIPTORS
    .filter((descriptor) => descriptor.capabilities[container]?.[operation] === true)
    .sort((left, right) =>
      (left.capabilities[container]?.operationOrder?.[operation] ??
        left.capabilities[container]?.order ?? Number.MAX_SAFE_INTEGER) -
      (right.capabilities[container]?.operationOrder?.[operation] ??
        right.capabilities[container]?.order ?? Number.MAX_SAFE_INTEGER)
    );
}

export function getTextureFormatIdsForContainer(
  container: TextureFormatContainer,
  operation: TextureFormatContainerOperation
): string[] {
  return getTextureFormatDescriptorsForContainer(container, operation).map(({ id }) => id);
}

export function getTextureFormatDescriptorsForCodec(
  family: TextureFormatFamily,
  operation: 'encode' | 'decode'
): TextureFormatDescriptor[] {
  return TEXTURE_FORMAT_DESCRIPTORS.filter(
    (descriptor) => descriptor.family === family && descriptor.codec?.[operation] === true
  );
}

export function findTextureFormatDescriptorByGLInternalFormat(
  glInternalFormat: number
): TextureFormatDescriptor | null {
  return TEXTURE_FORMAT_DESCRIPTORS.find(
    (descriptor) => descriptor.glInternalFormat === glInternalFormat
  ) ?? null;
}

export function findTextureFormatDescriptorByVkFormatKey(
  key: string
): { descriptor: TextureFormatDescriptor; variant: NonNullable<TextureFormatDescriptor['vkFormats']>[number] } | null {
  for (const descriptor of TEXTURE_FORMAT_DESCRIPTORS) {
    const variant = descriptor.vkFormats?.find((candidate) => candidate.key === key);
    if (variant) {
      return { descriptor, variant };
    }
  }
  return null;
}
