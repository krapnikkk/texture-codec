/**
 * Basis Universal Encoder TypeScript Definitions
 * Generated from basis_wrappers.cpp Emscripten bindings
 */

export interface BasisModule extends EmscriptenModule {
  // Encoder class
  BasisEncoder: typeof BasisEncoder;

  // Enums
  hdr_image_type: typeof hdr_image_type;
  ldr_image_type: typeof ldr_image_type;
  basis_texture_type: typeof basis_texture_type;
  basis_tex_format: typeof basis_tex_format;

  // Constants
  BASISU_MAX_SUPPORTED_TEXTURE_DIMENSION: number;
  BASISU_DEFAULT_ENDPOINT_RDO_THRESH: number;
  BASISU_DEFAULT_SELECTOR_RDO_THRESH: number;
  BASISU_DEFAULT_QUALITY: number;
  BASISU_DEFAULT_HYBRID_SEL_CB_QUALITY_THRESH: number;
  BASISU_MAX_IMAGE_DIMENSION: number;
  BASISU_QUALITY_MIN: number;
  BASISU_QUALITY_MAX: number;
  BASISU_MAX_ENDPOINT_CLUSTERS: number;
  BASISU_MAX_SELECTOR_CLUSTERS: number;
  BASISU_MAX_SLICES: number;
  BASISU_RDO_UASTC_DICT_SIZE_DEFAULT: number;
  BASISU_RDO_UASTC_DICT_SIZE_MIN: number;
  BASISU_RDO_UASTC_DICT_SIZE_MAX: number;
  BASISU_MAX_RESAMPLER_FILTERS: number;
  BASISU_DEFAULT_COMPRESSION_LEVEL: number;
  BASISU_MAX_COMPRESSION_LEVEL: number;
  ASTC_HDR_MAX_VAL: number;

  // UASTC constants
  cPackUASTCLevelFastest: number;
  cPackUASTCLevelFaster: number;
  cPackUASTCLevelDefault: number;
  cPackUASTCLevelSlower: number;
  cPackUASTCLevelVerySlow: number;
  cPackUASTCLevelMask: number;
  cPackUASTCFavorUASTCError: number;
  cPackUASTCFavorBC7Error: number;
  cPackUASTCETC1FasterHints: number;
  cPackUASTCETC1FastestHints: number;
  cPackUASTCETC1DisableFlipAndIndividual: number;

  UASTC_RDO_DEFAULT_MAX_ALLOWED_RMS_INCREASE_RATIO: number;
  UASTC_RDO_DEFAULT_SKIP_BLOCK_RMS_THRESH: number;

  cPackASTC6x6MaxUserCompLevel: number;
}

export enum hdr_image_type {
  cImageTypeRGBA_half,
  cImageTypeRGBA_float,
  cImageTypeRGB_half,
  cImageTypeRGB_float,
  cImageTypeTotal
}

export enum ldr_image_type {
  cImageTypeRGBA,
  cImageTypeRGB,
  cImageTypeY,
  cImageTypeA,
  cImageTypeLDRTotal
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

export class BasisEncoder {
  constructor();
  delete(): void;

  encode(dst_basis_file_js_val: Uint8Array): boolean;
  setSliceSourceImage(
    slice_index: number,
    src_image_js_val: Uint8Array,
    width: number,
    height: number,
    img_type: ldr_image_type
  ): void;
  setSliceSourceImageHDR(
    slice_index: number,
    src_image_js_val: Float32Array | Uint16Array,
    width: number,
    height: number,
    img_type: hdr_image_type
  ): void;
  controlThreading(enable_threading: boolean, num_extra_worker_threads: number): void;
  setFormatMode(tex_format: basis_tex_format): void;
  setUASTC(uastc_flag: boolean): void;
  setHDR(hdr_flag: boolean): void;
  setUASTCHDRQualityLevel(level: number): void;
  setYFlip(y_flip_flag: boolean): void;
  setDebug(debug_flag: boolean): void;
  setPerceptual(perceptual_flag: boolean): void;
  setCheckForAlpha(check_for_alpha_flag: boolean): void;
  setForceAlpha(force_alpha_flag: boolean): void;
  setSwizzle(r: number, g: number, b: number, a: number): void;
  setLambda(rdo_quality: number): void;
  setRec2020(rec2020: boolean): void;
  setJND(thresh: number): void;
  setASTC_HDR_6x6_Level(level: number): void;
  setASTC_HDR_6x6_ExtraPats(flag: boolean): void;
  setASTC_HDR_6x6_BruteForcePats(flag: boolean): void;
  setASTC_HDR_6x6_SetGaussian1(strength: number): void;
  setASTC_HDR_6x6_SetGaussian2(strength: number): void;
  setLDR_HDR_Upconversion_sRGBToLinear(srgb_to_linear: boolean): void;
  setLDR_HDR_Upconversion_NitMultiplier(multiplier: number): void;
  setRenormalize(renormalize_flag: boolean): void;
  setMaxEndpointClusters(max_endpoint_clusters: number): void;
  setMaxSelectorClusters(max_selector_clusters: number): void;
  setQualityLevel(quality_level: number): void;
  setCompressionLevel?(comp_level: number): void;
  setETC1SCompressionLevel?(comp_level: number): void;
  setNormalMap(): void;
  setSelectorRDOThresh(selector_rdo_thresh: number): void;
  setEndpointRDOThresh(endpoint_rdo_thresh: number): void;
  setCreateKTX2File(create_ktx2_file: boolean): void;
  setKTX2UASTCSupercompression(use_zstandard: boolean): void;
  setKTX2SRGBTransferFunc?(srgb_transfer_func: boolean): void;
  setKTX2AndBasisSRGBTransferFunc?(srgb_transfer_func: boolean): void;
  setMipGen(mip_gen_flag: boolean): void;
  setMipScale(mip_scale: number): void;
  setMipFilter(mip_filter: number): void;
  setMipSRGB(mip_srgb_flag: boolean): void;
  setMipRenormalize(mip_renormalize_flag: boolean): void;
  setMipWrapping(mip_wrapping_flag: boolean): void;
  setMipSmallestDimension(mip_smallest_dimension: number): void;
  setTexType(tex_type: basis_texture_type): void;
  setUserData0(userdata0: number): void;
  setUserData1(userdata1: number): void;
  setPackUASTCFlags(pack_uastc_flags: number): void;
  setRDOUASTC(rdo_uastc: boolean): void;
  setRDOUASTCQualityScalar(rdo_quality: number): void;
  setRDOUASTCDictSize(dict_size: number): void;
  setRDOUASTCMaxAllowedRMSIncreaseRatio(rdo_uastc_max_allowed_rms_increase_ratio: number): void;
  setRDOUASTCSkipBlockRMSThresh(rdo_uastc_skip_block_rms_thresh: number): void;
  setNoSelectorRDO(no_selector_rdo_flag: boolean): void;
  setNoEndpointRDO(no_endpoint_rdo_flag: boolean): void;
  setComputeStats(compute_stats_flag: boolean): void;
  setDebugImages(debug_images_flag: boolean): void;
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
