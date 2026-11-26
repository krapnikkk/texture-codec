/**
 * Basis Universal Transcoder TypeScript Definitions
 * Generated from basis_wrappers.cpp Emscripten bindings
 */

export interface BasisModule extends EmscriptenModule {
  // Initialization
  initializeBasis(): void;

  // Debug functions
  setDebugFlags(flags: number): void;
  getDebugFlags(): number;

  // Transcoder classes
  BasisFile: typeof BasisFile;
  KTX2File: typeof KTX2File;
  LowLevelETC1SImageTranscoder: typeof LowLevelETC1SImageTranscoder;

  // Enums
  transcoder_texture_format: typeof transcoder_texture_format;
  basis_texture_type: typeof basis_texture_type;
  basis_tex_format: typeof basis_tex_format;
  basisu_decode_flags: typeof basisu_decode_flags;
  ktx2_supercompression: typeof ktx2_supercompression;
  ktx2_df_channel_id: typeof ktx2_df_channel_id;
  ktx2_df_color_primaries: typeof ktx2_df_color_primaries;

  // Format utility functions
  getBytesPerBlockOrPixel(format: transcoder_texture_format): number;
  formatHasAlpha(format: transcoder_texture_format): boolean;
  formatIsHDR(format: transcoder_texture_format): boolean;
  formatIsLDR(format: transcoder_texture_format): boolean;
  formatIsUncompressed(format: transcoder_texture_format): boolean;
  isFormatSupported(format: transcoder_texture_format): boolean;
  getFormatBlockWidth(format: transcoder_texture_format): number;
  getFormatBlockHeight(format: transcoder_texture_format): number;
  getBasisTexFormatBlockWidth(format: basis_tex_format): number;
  getBasisTexFormatBlockHeight(format: basis_tex_format): number;
  isBasisTexFormatHDR(format: basis_tex_format): boolean;
  isBasisTexFormatLDR(format: basis_tex_format): boolean;

  // Half float conversion
  convertFloatToHalf(f: number): number;
  convertHalfToFloat(h: number): number;

  // Low level UASTC transcoding
  transcodeUASTCImage(
    basisTexFormat: basis_tex_format | number,
    targetFormat: transcoder_texture_format | number,
    outputBlocks: Uint8Array,
    outputSizeInBlocksOrPixels: number,
    compressedData: Uint8Array,
    srcNumBlocksX: number,
    srcNumBlocksY: number,
    origWidth: number,
    origHeight: number,
    levelIndex: number,
    sliceOffset: number,
    sliceLength: number,
    decodeFlags: number,
    hasAlpha: boolean,
    isVideo: boolean,
    outputRowPitchInBlocksOrPixels: number,
    outputRowsInPixels: number,
    channel0: number,
    channel1: number
  ): boolean;

  transcodeUASTCImage2(
    basisTexFormat: basis_tex_format | number,
    useAstcSrgbDecodeProfile: boolean,
    targetFormat: transcoder_texture_format | number,
    outputBlocks: Uint8Array,
    outputSizeInBlocksOrPixels: number,
    compressedData: Uint8Array,
    srcNumBlocksX: number,
    srcNumBlocksY: number,
    origWidth: number,
    origHeight: number,
    levelIndex: number,
    sliceOffset: number,
    sliceLength: number,
    decodeFlags: number,
    hasAlpha: boolean,
    isVideo: boolean,
    outputRowPitchInBlocksOrPixels: number,
    outputRowsInPixels: number,
    channel0: number,
    channel1: number
  ): boolean;

  // KTX2 support
  transcoderSupportsKTX2(): boolean;
  transcoderSupportsKTX2Zstd(): boolean;

  // KTX2 constants
  KTX2_VK_FORMAT_UNDEFINED: number;
  KTX2_KDF_DF_MODEL_UASTC: number;
  KTX2_KDF_DF_MODEL_ETC1S: number;
  KTX2_KDF_DF_MODEL_ASTC_HDR_6X6_INTERMEDIATE: number;
  KTX2_IMAGE_IS_P_FRAME: number;
  KTX2_UASTC_BLOCK_SIZE: number;
  KTX2_MAX_SUPPORTED_LEVEL_COUNT: number;
  KTX2_KHR_DF_TRANSFER_LINEAR: number;
  KTX2_KHR_DF_TRANSFER_SRGB: number;

  // Basis constants
  BASISU_MAX_SUPPORTED_TEXTURE_DIMENSION: number;
  ASTC_HDR_MAX_VAL: number;
}

export enum transcoder_texture_format {
  cTFETC1_RGB = 0,
  cTFETC2_RGBA = 1,
  cTFBC1_RGB = 2,
  cTFBC3_RGBA = 3,
  cTFBC4_R = 4,
  cTFBC5_RG = 5,
  cTFBC7_RGBA = 6,
  cTFPVRTC1_4_RGB = 8,
  cTFPVRTC1_4_RGBA = 9,
  cTFASTC_4x4_RGBA = 10,
  cTFATC_RGB = 11,
  cTFATC_RGBA = 12,
  cTFRGBA32 = 13,
  cTFRGB565 = 14,
  cTFBGR565 = 15,
  cTFRGBA4444 = 16,
  cTFFXT1_RGB = 17,
  cTFPVRTC2_4_RGB = 18,
  cTFPVRTC2_4_RGBA = 19,
  cTFETC2_EAC_R11 = 20,
  cTFETC2_EAC_RG11 = 21,
  cTFASTC_HDR_4x4_RGBA_FP16 = 22,
  cTFASTC_HDR_4x4_RGBA_F32 = 23,
  cTFRGBA_half = 24,
  cTFRGBA_float = 25,
  cTFRGB_half = 26,
  cTFRGB_float = 27,
  cTFBC6H = 28,
  cTFASTC_HDR_6x6_RGBA_FP16 = 29,
  cTFASTC_HDR_6x6_RGBA_F32 = 30,
  cTFTotalTextureFormats = 31
}

export enum basis_texture_type {
  cBASISTexType2D = 0,
  cBASISTexType2DArray = 1,
  cBASISTexTypeCubemapArray = 2,
  cBASISTexTypeVideoFrames = 3,
  cBASISTexTypeVolume = 4
}

export enum basis_tex_format {
  cETC1S = 0,
  cUASTC_LDR_4x4 = 1,
  cUASTC_HDR_4x4 = 2,
  cUASTC_HDR_6x6 = 3
}

export enum basisu_decode_flags {
  cDecodeFlagsHighQuality = 1,
  cDecodeFlagsPVRTCDecodeToNextPow2 = 2,
  cDecodeFlagsPVRTCWrapAddressing = 4,
  cDecodeFlagsBC1ForbidThreeColorBlocks = 8,
  cDecodeFlagsOutputHasAlphaIndices = 16,
  cDecodeFlagsBC7Faster = 32,
  cDecodeFlagsLegacyQualityLookup = 64
}

export enum ktx2_supercompression {
  KTX2_SS_NONE = 0,
  KTX2_SS_BASISLZ = 1,
  KTX2_SS_ZSTANDARD = 2
}

export enum ktx2_df_channel_id {
  KTX2_DF_CHANNEL_RGBSDA_RED = 0,
  KTX2_DF_CHANNEL_RGBSDA_GREEN = 1,
  KTX2_DF_CHANNEL_RGBSDA_BLUE = 2,
  KTX2_DF_CHANNEL_RGBSDA_STENCIL = 13,
  KTX2_DF_CHANNEL_RGBSDA_DEPTH = 14,
  KTX2_DF_CHANNEL_RGBSDA_ALPHA = 15
}

export enum ktx2_df_color_primaries {
  KTX2_DF_PRIMARIES_UNSPECIFIED = 0,
  KTX2_DF_PRIMARIES_BT709 = 1,
  KTX2_DF_PRIMARIES_SRGB = 1,
  KTX2_DF_PRIMARIES_BT601_EBU = 2,
  KTX2_DF_PRIMARIES_BT601_SMPTE = 3,
  KTX2_DF_PRIMARIES_BT2020 = 4,
  KTX2_DF_PRIMARIES_CIEXYZ = 5,
  KTX2_DF_PRIMARIES_ACES = 6,
  KTX2_DF_PRIMARIES_ACESCC = 7,
  KTX2_DF_PRIMARIES_NTSC1953 = 8,
  KTX2_DF_PRIMARIES_PAL525 = 9,
  KTX2_DF_PRIMARIES_DISPLAYP3 = 11,
  KTX2_DF_PRIMARIES_ADOBERGB = 12
}

export interface BasisFileDesc {
  version: number;
  usPerFrame: number;
  totalImages: number;
  userdata0: number;
  userdata1: number;
  texFormat: basis_tex_format;
  yFlipped: boolean;
  hasAlphaSlices: boolean;
  numEndpoints: number;
  endpointPaletteOfs: number;
  endpointPaletteLen: number;
  numSelectors: number;
  selectorPaletteOfs: number;
  selectorPaletteLen: number;
  tablesOfs: number;
  tablesLen: number;
  blockWidth: number;
  blockHeight: number;
}

export interface BasisImageDesc {
  origWidth: number;
  origHeight: number;
  numBlocksX: number;
  numBlocksY: number;
  numLevels: number;
  blockWidth: number;
  blockHeight: number;
  alphaFlag: boolean;
  iframeFlag: boolean;
}

export interface BasisImageLevelDesc {
  rgbFileOfs: number;
  rgbFileLen: number;
  alphaFileOfs: number;
  alphaFileLen: number;
}

export interface KTX2ImageLevelInfo {
  origWidth: number;
  origHeight: number;
  numBlocksX: number;
  numBlocksY: number;
  totalBlocks: number;
  alphaFlag: boolean;
  iframeFlag: boolean;
}

export interface KTX2Header {
  pixelWidth: number;
  pixelHeight: number;
  pixelDepth: number;
  layerCount: number;
  faceCount: number;
  levelCount: number;
  supercompressionScheme: ktx2_supercompression;
}

export class BasisFile {
  constructor(data: Uint8Array);
  delete(): void;

  close(): void;
  getHasAlpha(): boolean;
  getBasisTexFormat(): basis_tex_format;
  isUASTC_LDR_4x4(): boolean;
  isUASTC(): boolean;
  isETC1S(): boolean;
  isHDR(): boolean;
  isHDR4x4(): boolean;
  isHDR6x6(): boolean;
  isLDR(): boolean;
  getNumImages(): number;
  getNumLevels(imageIndex: number): number;
  getImageWidth(imageIndex: number, levelIndex: number): number;
  getImageHeight(imageIndex: number, levelIndex: number): number;
  getBlockWidth(): number;
  getBlockHeight(): number;
  getImageTranscodedSizeInBytes(imageIndex: number, levelIndex: number, format: transcoder_texture_format): number;
  startTranscoding(): boolean;
  transcodeImage(
    dst: Uint8Array,
    imageIndex: number,
    levelIndex: number,
    format: transcoder_texture_format,
    unused: number,
    getAlphaForOpaqueFormats: number
  ): boolean;
  transcodeImageWithFlags(
    dst: Uint8Array,
    imageIndex: number,
    levelIndex: number,
    format: transcoder_texture_format,
    flags: number
  ): boolean;
  getFileDesc(): BasisFileDesc;
  getImageDesc(imageIndex: number): BasisImageDesc;
  getImageLevelDesc(imageIndex: number, levelIndex: number): BasisImageLevelDesc;
}

export class KTX2File {
  constructor(data: Uint8Array);
  delete(): void;

  isValid(): boolean;
  close(): void;
  getDFDSize(): number;
  getDFD(): Uint8Array;
  getHeader(): KTX2Header;
  hasKey(key: string): boolean;
  getTotalKeys(): number;
  getKey(index: number): string;
  getKeyValueSize(key: string): number;
  getKeyValue(key: string): Uint8Array;
  getWidth(): number;
  getHeight(): number;
  getBlockWidth(): number;
  getBlockHeight(): number;
  getFaces(): number;
  getLayers(): number;
  getLevels(): number;
  getBasisTexFormat(): basis_tex_format;
  isUASTC_LDR_4x4(): boolean;
  isUASTC(): boolean;
  isHDR(): boolean;
  isHDR4x4(): boolean;
  isHDR6x6(): boolean;
  isLDR(): boolean;
  isETC1S(): boolean;
  getHasAlpha(): boolean;
  getDFDColorModel(): number;
  getDFDColorPrimaries(): ktx2_df_color_primaries;
  getDFDTransferFunc(): number;
  getDFDFlags(): number;
  getDFDTotalSamples(): number;
  getDFDChannelID0(): ktx2_df_channel_id;
  getDFDChannelID1(): ktx2_df_channel_id;
  isVideo(): boolean;
  getLDRHDRUpconversionNitMultiplier(): number;
  getETC1SImageDescImageFlags(level: number, layer: number, face: number): number;
  getImageLevelInfo(level: number, layer: number, face: number): KTX2ImageLevelInfo;
  getImageTranscodedSizeInBytes(level: number, layer: number, face: number, format: transcoder_texture_format): number;
  startTranscoding(): boolean;
  transcodeImage(
    dst: Uint8Array,
    level: number,
    layer: number,
    face: number,
    format: transcoder_texture_format,
    getAlphaForOpaqueFormats: number
  ): boolean;
  transcodeImageWithFlags(
    dst: Uint8Array,
    level: number,
    layer: number,
    face: number,
    format: transcoder_texture_format,
    flags: number
  ): boolean;
}

export class LowLevelETC1SImageTranscoder {
  constructor();
  delete(): void;

  decodePalettes(
    num_endpoints: number,
    endpoints_data: Uint8Array,
    endpoints_data_size: number,
    num_selectors: number,
    selectors_data: Uint8Array,
    selectors_data_size: number
  ): boolean;
  decodeTables(tables_data: Uint8Array, tables_data_size: number): boolean;
  transcodeImage(
    dst: Uint8Array,
    dst_size: number,
    image_data: Uint8Array,
    image_data_size: number,
    format: transcoder_texture_format,
    num_blocks_x: number,
    num_blocks_y: number,
    orig_width: number,
    orig_height: number,
    level_index: number,
    rgb_offset: number,
    rgb_length: number,
    alpha_offset: number,
    alpha_length: number,
    decode_flags: number,
    has_alpha: boolean,
    is_video: boolean,
    output_row_pitch_in_blocks: number,
    output_rows_in_pixels: number
  ): boolean;
}

export interface EmscriptenModule {
  HEAP8: Int8Array;
  HEAP16: Int16Array;
  HEAP32: Int32Array;
  HEAPU8: Uint8Array;
  HEAPU16: Uint16Array;
  HEAPU32: Uint32Array;
  HEAPF32: Float32Array;
  HEAPF64: Float64Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
}

declare const BASIS: (moduleOverrides?: Partial<BasisModule>) => Promise<BasisModule>;
export default BASIS;
