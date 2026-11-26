import {
  getTextureFormatDescriptor,
  getTextureFormatDescriptorsForContainer,
} from './texture-format-descriptors';

export interface KTXFormatHeaderDescriptor {
  readonly glInternalFormat: number;
  readonly glBaseInternalFormat: number;
}

const ktxFormats = new Set([
  ...getTextureFormatDescriptorsForContainer('ktx', 'encode'),
  ...getTextureFormatDescriptorsForContainer('ktx', 'previewDecode'),
  ...getTextureFormatDescriptorsForContainer('ktx', 'assetDecode'),
]);

export const KTX_FORMAT_HEADER_DESCRIPTORS: Readonly<
  Record<string, KTXFormatHeaderDescriptor>
> = Object.freeze(Object.fromEntries([...ktxFormats].map(({ id, glInternalFormat, glBaseInternalFormat }) => {
  if (glInternalFormat === undefined || glBaseInternalFormat === undefined) {
    throw new Error(`KTX texture format descriptor is missing GL header data: ${id}`);
  }
  return [id, { glInternalFormat, glBaseInternalFormat }];
})));

export function getKTXFormatHeaderDescriptor(
  format: string
): KTXFormatHeaderDescriptor | null {
  const descriptor = getTextureFormatDescriptor(format);
  if (
    !descriptor ||
    descriptor.glInternalFormat === undefined ||
    descriptor.glBaseInternalFormat === undefined
  ) {
    return null;
  }
  return {
    glInternalFormat: descriptor.glInternalFormat,
    glBaseInternalFormat: descriptor.glBaseInternalFormat,
  };
}
