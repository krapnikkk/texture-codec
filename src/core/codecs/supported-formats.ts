import {
  getTextureFormatDescriptorsForCodec,
  getTextureFormatDescriptorsForContainer,
  type TextureFormatDescriptor,
} from './texture-format-descriptors';

export { ETC_FORMATS } from './etc-format-descriptors';

const ids = (descriptors: readonly TextureFormatDescriptor[]): string[] =>
  descriptors.map(({ id }) => id);

const pvrEncodeDescriptors = getTextureFormatDescriptorsForContainer('pvr', 'encode');
const pvrPreviewDescriptors = getTextureFormatDescriptorsForContainer('pvr', 'previewDecode');

export const ASTC_FORMATS = ids(
  getTextureFormatDescriptorsForCodec('astc', 'decode').filter(
    (descriptor) => descriptor.block?.depth === 1
  )
);

export const ASTC_3D_FORMATS = ids(
  getTextureFormatDescriptorsForCodec('astc', 'encode').filter(
    (descriptor) => (descriptor.block?.depth ?? 1) > 1
  )
);

// Signed EAC remains available to the bare codec but is intentionally absent
// from certified PKM/KTX capabilities until the ETCPACK signedness path is certified.
export const ETC_CERTIFIED_FORMATS = ids(
  getTextureFormatDescriptorsForContainer('pkm', 'previewDecode')
);

export const BCN_FORMATS = ids(getTextureFormatDescriptorsForCodec('bcn', 'encode'));
export const BCN_DECODE_FORMATS = ids(getTextureFormatDescriptorsForCodec('bcn', 'decode'));

export const DDS_ATC_DECODE_FORMATS = ids(
  getTextureFormatDescriptorsForContainer('dds', 'previewDecode').filter(
    ({ family }) => family === 'atc'
  )
);
export const DDS_DECODE_FORMATS = ids(
  getTextureFormatDescriptorsForContainer('dds', 'previewDecode')
);

export const PVRTC_2BPP_FORMATS = ids(
  getTextureFormatDescriptorsForCodec('pvrtc', 'encode').filter(
    ({ block }) => block?.width === 8
  )
);
export const PVRTC_4BPP_FORMATS = ids(
  getTextureFormatDescriptorsForCodec('pvrtc', 'encode').filter(
    ({ block }) => block?.width === 4
  )
);
export const PVRTC_FORMATS = ids(getTextureFormatDescriptorsForCodec('pvrtc', 'encode'));
export const PVRTC_DECODE_FORMATS = ids(getTextureFormatDescriptorsForCodec('pvrtc', 'decode'));

export const PVR_RAW_CERTIFIED_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ pvr }) => pvr?.kind === 'raw')
);
export const PVR_PACKED_FLOAT_CERTIFIED_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ pvr }) => pvr?.kind === 'packed-float')
);
export const PVR_RANGE_CERTIFIED_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ pvr }) => pvr?.kind === 'range')
);
export const PVR_RANGE_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(({ pvr }) => pvr?.kind === 'range')
);

const hasFileUploadKind = (
  descriptor: TextureFormatDescriptor,
  inputKind: 'rgba8-sdr' | 'rgba32f-hdr',
  conversion?: 'direct' | 'tone-map-to-sdr' | 'preserve-hdr'
): boolean => descriptor.capabilities.pvr?.fileUpload?.some(
  (upload) => upload.inputKind === inputKind &&
    (conversion === undefined || upload.conversion === conversion)
) ?? false;

export const PVR_RAW_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    (descriptor) => descriptor.pvr?.kind === 'raw' &&
      hasFileUploadKind(descriptor, 'rgba8-sdr', 'direct')
  )
);
export const PVR_RAW_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    (descriptor) => descriptor.pvr?.kind === 'raw' &&
      !hasFileUploadKind(descriptor, 'rgba8-sdr', 'direct')
  )
);
export const PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(({ pvr }) => pvr?.kind === 'packed-float')
);

export const PVR_BC6H_UFLOAT_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'ufloat'
  )
);
export const PVR_BC6H_SFLOAT_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'float'
  )
);
export const PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ family, channelType }) => family === 'etc' && channelType === 'snorm'
  )
);
export const PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'snorm'
  )
);
export const PVR_SOURCE_ENCODE_FORMATS = [
  ...PVR_RAW_SOURCE_ENCODE_FORMATS,
  ...PVR_PACKED_FLOAT_SOURCE_ENCODE_FORMATS,
  ...PVR_BC6H_UFLOAT_ENCODE_FORMATS,
  ...PVR_BC6H_SFLOAT_ENCODE_FORMATS,
  ...PVR_SIGNED_EAC_SOURCE_ENCODE_FORMATS,
  ...PVR_SIGNED_BCN_SOURCE_ENCODE_FORMATS,
  ...PVR_RANGE_SOURCE_ENCODE_FORMATS,
];

export const PVR_ASTC_FORMATS = ids(
  pvrEncodeDescriptors.filter(({ family }) => family === 'astc')
);
export const PVR_ASTC_HDR_SOURCE_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    (descriptor) => descriptor.family === 'astc' &&
      hasFileUploadKind(descriptor, 'rgba32f-hdr', 'preserve-hdr')
  )
);

export const PVR_ETC_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ family, channelType }) => family === 'etc' && channelType !== 'snorm'
  )
);
export const PVR_SIGNED_EAC_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(
    ({ family, channelType }) => family === 'etc' && channelType === 'snorm'
  )
);
export const PVR_ETC_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ family }) => family === 'etc')
);

export const PVR_BCN_FORMATS = ids(
  pvrEncodeDescriptors.filter(
    ({ id, family, codec }) => family === 'bcn' && Boolean(codec) && id !== 'BC7'
  )
);
export const PVR_BC7_ENCODE_FORMATS = ids(
  pvrEncodeDescriptors.filter(({ id }) => id === 'BC7')
);
export const PVR_BCN_ENCODE_FORMATS = [
  ...PVR_BCN_FORMATS,
  ...PVR_BC7_ENCODE_FORMATS,
];
export const PVR_SIGNED_BCN_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'snorm'
  )
);
export const PVR_BC6H_UFLOAT_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'ufloat'
  )
);
export const PVR_BC6H_SFLOAT_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(
    ({ family, channelType }) => family === 'bcn' && channelType === 'float'
  )
);
export const PVR_BC7_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ id }) => id === 'BC7')
);
export const PVR_BCN_DECODE_FORMATS = ids(
  pvrPreviewDescriptors.filter(({ family }) => family === 'bcn')
);
