import {
  findTextureFormatDescriptorByGLInternalFormat,
  getTextureFormatDescriptor,
  getTextureFormatDescriptorsForCodec,
} from './texture-format-descriptors';

export type ETCAlphaMode = 'opaque' | 'punchthrough' | 'full';

export interface ETCFormatDescriptor {
  readonly blockWidth: 4;
  readonly blockHeight: 4;
  readonly bytesPerBlock: 8 | 16;
  readonly colorSpace: 'linear' | 'srgb';
  readonly alphaMode: ETCAlphaMode;
  readonly channelType: 'unorm' | 'snorm';
  readonly vkFormat: string | null;
  readonly glInternalFormat: number;
  readonly glBaseInternalFormat: number;
  readonly pixelFormat: string;
  readonly description: string;
}

function toEtcDescriptor(format: string): ETCFormatDescriptor {
  const descriptor = getTextureFormatDescriptor(format);
  const block = descriptor?.block;
  const vkFormat = descriptor?.vkFormats?.[0];
  if (
    descriptor?.family !== 'etc' ||
    !descriptor.codec ||
    !block ||
    block.width !== 4 ||
    block.height !== 4 ||
    block.depth !== 1 ||
    (block.bytes !== 8 && block.bytes !== 16) ||
    (descriptor.colorSpace !== 'linear' && descriptor.colorSpace !== 'srgb') ||
    (descriptor.channelType !== 'unorm' && descriptor.channelType !== 'snorm') ||
    descriptor.glInternalFormat === undefined ||
    descriptor.glBaseInternalFormat === undefined
  ) {
    throw new Error(`Invalid ETC texture format descriptor: ${format}`);
  }
  return {
    blockWidth: 4,
    blockHeight: 4,
    bytesPerBlock: block.bytes,
    colorSpace: descriptor.colorSpace,
    alphaMode:
      descriptor.alpha === 'none'
        ? 'opaque'
        : descriptor.alpha === 'binary'
          ? 'punchthrough'
          : 'full',
    channelType: descriptor.channelType,
    vkFormat: vkFormat?.key ?? null,
    glInternalFormat: descriptor.glInternalFormat,
    glBaseInternalFormat: descriptor.glBaseInternalFormat,
    pixelFormat: vkFormat?.pixelFormat ?? 'ETC1_RGB8_UNORM',
    description: descriptor.description,
  };
}

export const ETC_FORMATS = getTextureFormatDescriptorsForCodec('etc', 'decode').map(
  ({ id }) => id
);

export type ETCFormat = (typeof ETC_FORMATS)[number];

export const ETC_FORMAT_DESCRIPTORS: Readonly<Record<string, ETCFormatDescriptor>> =
  Object.freeze(Object.fromEntries(ETC_FORMATS.map((format) => [format, toEtcDescriptor(format)])));

export function getETCFormatDescriptor(format: string): ETCFormatDescriptor | null {
  return ETC_FORMAT_DESCRIPTORS[format] ?? null;
}

export function findETCFormatDescriptorByGLInternalFormat(
  glInternalFormat: number
): { format: ETCFormat; descriptor: ETCFormatDescriptor } | null {
  const format = findTextureFormatDescriptorByGLInternalFormat(glInternalFormat)?.id;
  if (!format || !ETC_FORMAT_DESCRIPTORS[format]) {
    return null;
  }
  return { format, descriptor: ETC_FORMAT_DESCRIPTORS[format] };
}
