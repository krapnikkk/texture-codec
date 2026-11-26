export {
  CAPABILITY_MATRIX,
  CAPABILITY_MATRIX as CONTAINER_CAPABILITY_MATRIX,
  CODEC_CONTAINERS,
  CODEC_REGISTRY,
  getCodecRegistration,
  getCodecRegistration as getContainerCodecRegistration,
  getFileUploadEncodeInputContract,
  getFileUploadEncodeInputContract as getContainerFileUploadEncodeInputContract,
  getFileUploadEncodeInputContracts,
  getFileUploadEncodeInputContracts as getContainerFileUploadEncodeInputContracts,
  getFileUploadInputKind,
  getFileUploadInputKind as getContainerFileUploadInputKind,
  getSupportedAssetEncodeFormats,
  getSupportedAssetEncodeFormats as getContainerSupportedAssetEncodeFormats,
  getSupportedDecodeFormats,
  getSupportedDecodeFormats as getContainerSupportedDecodeFormats,
  getSupportedEncodeFormats,
  getSupportedEncodeFormats as getContainerSupportedEncodeFormats,
  getSupportedFileUploadEncodeFormats,
  getSupportedFileUploadEncodeFormats as getContainerSupportedFileUploadEncodeFormats,
  validateFileUploadEncodeInput,
  validateFileUploadEncodeInput as validateContainerFileUploadEncodeInput,
  type CodecContainer,
  type ContainerAssetEncodeCapability,
  type ContainerCapability,
  type ContainerCodecRegistration,
  type ContainerDecodeCapability,
  type ContainerEncodeCapability,
  type ContainerFileUploadChannelContract,
  type ContainerFileUploadConversion,
  type ContainerFileUploadInputContract,
  type ContainerFileUploadInputKind,
  type PixelTranscodeRouteCapability,
  type TextureDimensionCapability,
  type TextureMipCapability,
  type TextureMipGenerationCapability,
} from './codecs/capability-matrix';

export {
  CONTAINER_TRANSCODE_MATRIX,
  getContainerTranscodeCapability,
  getSupportedTranscodeFormats,
  getSupportedTranscodeFormats as getContainerSupportedTranscodeFormats,
  getSupportedTranscodeTargets,
  getSupportedTranscodeTargets as getContainerSupportedTranscodeTargets,
  isContainerTranscodeSupported,
  type ContainerTranscodeCapability,
} from './codecs/container-transcode-matrix';

export * from './codecs/texture-format-descriptors';
export * from './codecs/encode-option-schema';
export * from './codecs/etc-format-descriptors';
export * from './codecs/ktx-format-header-descriptors';
export * from './codecs/format-categorizer';
export * from './codecs/format-display';
export * from './codecs/supported-formats';
