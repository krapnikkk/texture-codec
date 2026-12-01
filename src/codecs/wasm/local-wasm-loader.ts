import { getRetryablePromise } from './retryable-promise';
import {
  getBundledWasmLoader,
  getWasmRuntimeConfig,
  instantiateEmscriptenFactory,
  registerWasmCacheResetter,
  resolveWasmModuleFile,
  type WasmModuleId,
} from './wasm-runtime';

const WASM_BASE = '/assets/wasm';

export function getWasmAssetUrl(relativePath: string): string {
  const config = getWasmRuntimeConfig();
  const base = (config.baseUrl ?? WASM_BASE).replace(/\/+$/, '');
  const normalizedPath = relativePath.replace(/^\/+/, '');
  const url = `${base}/${normalizedPath}`;
  const version = config.cacheKey;
  return version ? `${url}?v=${version}` : url;
}

type WasmFactory<T> = (moduleArg?: Record<string, unknown>) => Promise<T>;

type RuntimeGlobal = typeof globalThis & {
  document?: Document;
  importScripts?: (...urls: string[]) => void;
  location?: Location;
};

function assertResolvableModuleUrl(url: string): void {
  if (!url.startsWith('/')) {
    return;
  }
  const runtime = globalThis as RuntimeGlobal;
  if (
    !runtime.document &&
    typeof runtime.importScripts !== 'function' &&
    typeof runtime.location === 'undefined'
  ) {
    throw new Error(
      'Relative WASM URLs require a browser/Worker runtime; in Node.js omit baseUrl to use bundled texture-codec/wasm or pass a file:// baseUrl'
    );
  }
}

async function importEsmFactory<T>(url: string): Promise<WasmFactory<T>> {
  assertResolvableModuleUrl(url);
  const mod = await import(/* @vite-ignore */ /* webpackIgnore: true */ url);
  const factory = (mod as { default?: unknown }).default;
  if (typeof factory !== 'function') {
    throw new Error(`Invalid WASM module factory: ${url}`);
  }
  return factory as WasmFactory<T>;
}

export type ASTCQualityPreset =
  | 'fastest'
  | 'fast'
  | 'medium'
  | 'thorough'
  | 'verythorough'
  | 'exhaustive';
export type ASTCBlockSize =
  | '4x4'
  | '5x4'
  | '5x5'
  | '6x5'
  | '6x6'
  | '8x5'
  | '8x6'
  | '8x8'
  | '10x5'
  | '10x6'
  | '10x8'
  | '10x10'
  | '12x10'
  | '12x12'
  | '3x3x3'
  | '4x3x3'
  | '4x4x3'
  | '4x4x4'
  | '5x4x4'
  | '5x5x4'
  | '5x5x5'
  | '6x5x5'
  | '6x6x5'
  | '6x6x6';

export interface ASTCModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_astc_compress_hdr_rgba32f(
    sourcePointer: number,
    sourceFloatCount: number,
    destinationPointer: number,
    destinationByteLength: number,
    width: number,
    height: number,
    blockWidth: number,
    blockHeight: number,
    quality: number
  ): number;
  _tco_astc_decompress_hdr_rgba32f(
    sourcePointer: number,
    sourceByteLength: number,
    destinationPointer: number,
    destinationFloatCount: number,
    width: number,
    height: number,
    blockWidth: number,
    blockHeight: number
  ): number;
  compressImage(
    data: Uint8Array,
    width: number,
    height: number,
    blockSize: ASTCBlockSize,
    quality: ASTCQualityPreset
  ): { success: boolean; data?: Uint8Array; error?: string };
  decompressImage(
    data: Uint8Array,
    width: number,
    height: number,
    blockSize: ASTCBlockSize
  ): { success: boolean; data?: Uint8Array; error?: string };
  decompressVolume?: (
    data: Uint8Array,
    width: number,
    height: number,
    depth: number,
    blockSize: ASTCBlockSize
  ) => { success: boolean; data?: Uint8Array; error?: string };
  compressVolume?: (
    data: Uint8Array,
    width: number,
    height: number,
    depth: number,
    blockSize: ASTCBlockSize,
    quality: ASTCQualityPreset
  ) => { success: boolean; data?: Uint8Array; error?: string };
}

export interface ASTCDecoderModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_astc_has_hdr_blocks(
    sourcePointer: number,
    sourceByteLength: number,
    blockWidth: number,
    blockHeight: number,
    blockDepth: number
  ): number;
  _tco_astc_decompress_ldr_rgba8(
    sourcePointer: number,
    sourceByteLength: number,
    destinationPointer: number,
    destinationByteLength: number,
    width: number,
    height: number,
    depth: number,
    blockWidth: number,
    blockHeight: number,
    blockDepth: number,
    isSrgb: number
  ): number;
  _tco_astc_decompress_hdr_rgba32f(
    sourcePointer: number,
    sourceByteLength: number,
    destinationPointer: number,
    destinationFloatCount: number,
    width: number,
    height: number,
    depth: number,
    blockWidth: number,
    blockHeight: number,
    blockDepth: number
  ): number;
  _tco_astc_release_context(): void;
}

export const ETC_WASM_FORMAT = {
  ETC1_RGB: 0,
  ETC2_RGB: 1,
  ETC2_SRGB: 2,
  ETC2_RGBA: 3,
  ETC2_SRGBA8: 4,
  ETC2_RGB_A1: 5,
  ETC2_SRGBA1: 6,
  ETC2_R11: 7,
  ETC2_R11_SIGNED: 8,
  ETC2_RG11: 9,
  ETC2_RG11_SIGNED: 10,
} as const;

export type ETCWasmFormatId = (typeof ETC_WASM_FORMAT)[keyof typeof ETC_WASM_FORMAT];

export const ETC_WASM_ERROR_METRIC = {
  RGBA: 0,
  RGBX: 1,
  REC709: 2,
  NUMERIC: 3,
} as const;

export type ETCWasmErrorMetricId =
  (typeof ETC_WASM_ERROR_METRIC)[keyof typeof ETC_WASM_ERROR_METRIC];

export interface ETCModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_etc_encode_rgba8(
    srcRgbaPtr: number,
    srcByteLen: number,
    width: number,
    height: number,
    formatId: number,
    effort: number,
    errorMetricId: number,
    dstBlocksPtr: number,
    dstByteLen: number
  ): number;
  _tco_etc_encode_rgba32f(
    srcRgba32fPtr: number,
    srcFloatCount: number,
    width: number,
    height: number,
    formatId: number,
    effort: number,
    dstBlocksPtr: number,
    dstByteLen: number
  ): number;
  _tco_etc_decode_rgba8(
    srcBlocksPtr: number,
    srcByteLen: number,
    width: number,
    height: number,
    formatId: number,
    dstRgbaPtr: number,
    dstByteLen: number
  ): number;
  _tco_etc_decode_eac_snorm_rgba32f(
    srcBlocksPtr: number,
    srcByteLen: number,
    width: number,
    height: number,
    channelCount: number,
    dstRgba32fPtr: number,
    dstFloatCount: number
  ): number;
}

export interface ETCDecoderModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_etc_decode_rgba8(
    srcBlocksPtr: number,
    srcByteLen: number,
    width: number,
    height: number,
    formatId: number,
    dstRgbaPtr: number,
    dstByteLen: number
  ): number;
  _tco_etc_decode_eac_snorm_rgba32f(
    srcBlocksPtr: number,
    srcByteLen: number,
    width: number,
    height: number,
    channelCount: number,
    dstRgba32fPtr: number,
    dstFloatCount: number
  ): number;
}

export interface BCNModuleType {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _init(mode: number): void;
  _init_bc7(): void;
  _get_bc1_ideal_mode(): number;
  _encode_bc1_image(level: number, pDst: number, pSrc: number, width: number, height: number, allow3Color: boolean, useTransparent: boolean): void;
  _encode_bc2_image(level: number, pDst: number, pSrc: number, width: number, height: number): void;
  _encode_bc3_image(level: number, pDst: number, pSrc: number, width: number, height: number): void;
  _encode_bc4_image(pDst: number, pSrc: number, width: number, height: number, channel: number): void;
  _encode_bc5_image(pDst: number, pSrc: number, width: number, height: number, chan0: number, chan1: number): void;
  _encode_bc6h_image(pDst: number, pSrc: number, width: number, height: number): void;
  _tco_bcn_encode_bc6h_ufloat_rgba32f(
    destination: number,
    destinationSize: number,
    source: number,
    sourceFloatCount: number,
    width: number,
    height: number
  ): number;
  _tco_bcn_encode_bc6h_sfloat_rgba32f(
    destination: number,
    destinationSize: number,
    source: number,
    sourceFloatCount: number,
    width: number,
    height: number
  ): number;
  _encode_bc7_image(pDst: number, pSrc: number, width: number, height: number, quality: number): void;
  _decode_bc1_image(pSrc: number, pDst: number, width: number, height: number, setAlpha: boolean, mode: number): void;
  _decode_bc4_image(pSrc: number, pDst: number, width: number, height: number): void;
  _decode_bc6h_image(pSrc: number, pDst: number, width: number, height: number): void;
  _decode_bc7_image(pSrc: number, pDst: number, width: number, height: number): void;
  _unpack_bc1(pBlockBits: number, pPixels: number, setAlpha: boolean, mode: number): boolean;
  _unpack_bc4(pBlockBits: number, pPixels: number, stride: number): void;
}

export const BCDEC_UNORM_FORMAT = {
  BC1: 0,
  BC2: 1,
  BC3: 2,
  BC4: 3,
  BC5: 4,
  BC7: 5,
} as const;

export type BCDECUnormFormatId =
  (typeof BCDEC_UNORM_FORMAT)[keyof typeof BCDEC_UNORM_FORMAT];

export interface BCDECModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_bcdec_decode_snorm_rgba32f(
    sourcePointer: number,
    sourceSize: number,
    destinationPointer: number,
    destinationFloatCount: number,
    width: number,
    height: number,
    channelCount: number
  ): number;
  _tco_bcdec_decode_bc7_rgba8(
    sourcePointer: number,
    sourceSize: number,
    destinationPointer: number,
    destinationSize: number,
    width: number,
    height: number
  ): number;
  _tco_bcdec_decode_unorm_rgba8(
    sourcePointer: number,
    sourceSize: number,
    destinationPointer: number,
    destinationSize: number,
    width: number,
    height: number,
    formatId: number
  ): number;
  _tco_bcdec_decode_bc6h_ufloat_rgba32f(
    sourcePointer: number,
    sourceSize: number,
    destinationPointer: number,
    destinationFloatCount: number,
    width: number,
    height: number
  ): number;
  _tco_bcdec_decode_bc6h_sfloat_rgba32f(
    source: number,
    sourceSize: number,
    destination: number,
    destinationFloatCount: number,
    width: number,
    height: number
  ): number;
}

export interface PVRTCModule {
  EncodeRgb2Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  EncodeRgba2Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  EncodeRgb4Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  EncodeRgba4Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  EncodeRgba2BppV2(width: number, height: number, data: Uint8Array): Uint8Array;
  EncodeRgba4BppV2(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgb2Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgba2Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgb4Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgba4Bpp(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgba2BppV2(width: number, height: number, data: Uint8Array): Uint8Array;
  DecodeRgba4BppV2(width: number, height: number, data: Uint8Array): Uint8Array;
}

export interface PVRTC1TwoBppModule {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_pvrtc1_2bpp_encode_rgba8(
    rgbaPointer: number,
    width: number,
    height: number,
    outputPointer: number,
    outputSize: number
  ): number;
}

export interface PVRCoreModule {
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  UTF8ToString(pointer: number): string;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _tco_pvr_header_field_count(): number;
  _tco_pvr_inspect_header(
    dataPointer: number,
    dataSize: number,
    outputPointer: number,
    outputCount: number
  ): number;
  _tco_pvr_rewrite(
    dataPointer: number,
    dataSize: number,
    outputPointer: number,
    outputSize: number
  ): number;
  _tco_pvr_create_raw(
    pixelFormatLow: number,
    pixelFormatHigh: number,
    colorSpace: number,
    channelType: number,
    width: number,
    height: number,
    depth: number,
    surfaceCount: number,
    faceCount: number,
    mipLevelCount: number,
    flags: number,
    dataPointer: number,
    dataSize: number,
    outputPointer: number,
    outputSize: number
  ): number;
  _tco_pvr_decompress_pvrtc(
    dataPointer: number,
    dataSize: number,
    is2Bpp: number,
    width: number,
    height: number,
    outputPointer: number,
    outputSize: number
  ): number;
  _tco_pvr_last_error(): number;
}

export interface CrunchModule {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _crn_get_width(srcPtr: number, srcSize: number): number;
  _crn_get_height(srcPtr: number, srcSize: number): number;
  _crn_get_levels(srcPtr: number, srcSize: number): number;
  _tco_crn_get_faces(srcPtr: number, srcSize: number): number;
  _crn_get_dxt_format(srcPtr: number, srcSize: number): number;
  _crn_get_bytes_per_block(srcPtr: number, srcSize: number): number;
  _crn_get_uncompressed_size(srcPtr: number, srcSize: number, level: number): number;
  _crn_decompress(
    srcPtr: number,
    srcSize: number,
    dstPtr: number,
    dstSize: number,
    firstLevel: number,
    levelCount: number
  ): void;
  _tco_crn_decompress_level_faces(
    srcPtr: number,
    srcSize: number,
    dstPtr: number,
    dstSize: number,
    level: number
  ): number;
  _crn_encode_rgba(
    rgbaPtr: number,
    width: number,
    height: number,
    crnFormat: number,
    quality: number,
    outPtrPtr: number,
    outSizePtr: number
  ): number;
  _crn_free_data(ptr: number): void;
}

export interface CrunchDecoderModule {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _crn_get_width(srcPtr: number, srcSize: number): number;
  _crn_get_height(srcPtr: number, srcSize: number): number;
  _crn_get_levels(srcPtr: number, srcSize: number): number;
  _tco_crn_get_faces(srcPtr: number, srcSize: number): number;
  _crn_get_dxt_format(srcPtr: number, srcSize: number): number;
  _crn_get_bytes_per_block(srcPtr: number, srcSize: number): number;
  _crn_get_uncompressed_size(srcPtr: number, srcSize: number, level: number): number;
  _crn_decompress(
    srcPtr: number,
    srcSize: number,
    dstPtr: number,
    dstSize: number,
    firstLevel: number,
    levelCount: number
  ): void;
  _tco_crn_decompress_level_faces(
    srcPtr: number,
    srcSize: number,
    dstPtr: number,
    dstSize: number,
    level: number
  ): number;
}

type KtxEnumValue = number | { value: number };

export interface KTXModule {
  error_code: {
    SUCCESS: KtxEnumValue;
  };
  transcode_fmt: {
    RGBA32?: KtxEnumValue;
    RGBA4444?: KtxEnumValue;
  };
  VkFormat: Record<string, KtxEnumValue>;
  TextureCreateStorageEnum: {
    ALLOC_STORAGE: KtxEnumValue;
  };
  textureCreateInfo: new () => {
    baseWidth: number;
    baseHeight: number;
    baseDepth: number;
    numDimensions: number;
    numLevels: number;
    numLayers: number;
    numFaces: number;
    isArray: boolean;
    generateMipmaps: boolean;
    vkFormat: KtxEnumValue;
  };
  basisParams: new () => {
    uastc: boolean;
    noSSE?: boolean;
    verbose?: boolean;
    qualityLevel?: number;
    compressionLevel?: number;
  };
  texture: new (
    input: Uint8Array | InstanceType<KTXModule['textureCreateInfo']>,
    storage?: KtxEnumValue
  ) => {
    baseWidth?: number;
    baseHeight?: number;
    numComponents?: number;
    needsTranscoding?: boolean;
    vkFormat?: KtxEnumValue;
    setImageFromMemory(level: number, layer: number, faceSlice: number, data: Uint8Array): KtxEnumValue;
    compressBasis(params: InstanceType<KTXModule['basisParams']>): KtxEnumValue;
    transcodeBasis(format: KtxEnumValue, flags: number): KtxEnumValue;
    writeToMemory(): Uint8Array;
    getImage(level: number, layer: number, faceSlice: number): Uint8Array;
    delete(): void;
  };
}

let astcModulePromise: Promise<ASTCModule> | null = null;
let astcDecoderModulePromise: Promise<ASTCDecoderModule> | null = null;
let etcModulePromise: Promise<ETCModule> | null = null;
let etcDecoderModulePromise: Promise<ETCDecoderModule> | null = null;
let bcnModulePromise: Promise<BCNModuleType> | null = null;
let bcdecModulePromise: Promise<BCDECModule> | null = null;
let pvrtcModulePromise: Promise<PVRTCModule> | null = null;
let pvrtc1TwoBppModulePromise: Promise<PVRTC1TwoBppModule> | null = null;
let pvrCoreModulePromise: Promise<PVRCoreModule> | null = null;
let crunchModulePromise: Promise<CrunchModule> | null = null;
let crunchDecoderModulePromise: Promise<CrunchDecoderModule> | null = null;
let ktxModulePromise: Promise<KTXModule> | null = null;
let basisEncoderModulePromise: Promise<unknown> | null = null;
let basisTranscoderModulePromise: Promise<unknown> | null = null;

registerWasmCacheResetter(() => {
  astcModulePromise = null;
  astcDecoderModulePromise = null;
  etcModulePromise = null;
  etcDecoderModulePromise = null;
  bcnModulePromise = null;
  bcdecModulePromise = null;
  pvrtcModulePromise = null;
  pvrtc1TwoBppModulePromise = null;
  pvrCoreModulePromise = null;
  crunchModulePromise = null;
  crunchDecoderModulePromise = null;
  ktxModulePromise = null;
  basisEncoderModulePromise = null;
  basisTranscoderModulePromise = null;
});

async function loadEsmWasmModule<T>(
  moduleId: WasmModuleId,
  directory: string,
  jsFileName: string,
  wasmFileName: string
): Promise<T> {
  const config = getWasmRuntimeConfig();
  const customLoader = config.loaders?.[moduleId];
  if (customLoader) {
    return (await customLoader()) as T;
  }

  if (config.baseUrl !== undefined || config.locateFile !== undefined) {
    const scriptUrl = resolveWasmModuleFile(moduleId, directory, jsFileName, getWasmAssetUrl);
    const factory = await importEsmFactory<T>(scriptUrl);
    return instantiateEmscriptenFactory(
      moduleId,
      directory,
      wasmFileName,
      factory,
      getWasmAssetUrl
    );
  }

  const bundledLoader = getBundledWasmLoader(moduleId);
  if (!bundledLoader) {
    throw new Error(
      `No WASM baseUrl, locateFile, or bundled loader configured for '${moduleId}'. Call configureWasmRuntime({ baseUrl }) or import from 'texture-codec'.`
    );
  }

  const bundled = await bundledLoader();
  const factory = bundled.default as WasmFactory<T>;
  const bundledWasmHref = bundled.wasmUrl.href;
  return instantiateEmscriptenFactory(
    moduleId,
    directory,
    wasmFileName,
    factory,
    () => bundledWasmHref
  );
}

export async function loadASTCModule(): Promise<ASTCModule> {
  return getRetryablePromise(
    () => astcModulePromise,
    (value) => { astcModulePromise = value; },
    () => loadEsmWasmModule<ASTCModule>('astc', 'astc', 'astcenc.js', 'astcenc.wasm')
  );
}

export async function loadASTCDecoderModule(): Promise<ASTCDecoderModule> {
  return getRetryablePromise(
    () => astcDecoderModulePromise,
    (value) => { astcDecoderModulePromise = value; },
    () =>
      loadEsmWasmModule<ASTCDecoderModule>(
        'astc-decoder',
        'astc-decoder',
        'astc-decoder.js',
        'astc-decoder.wasm'
      )
  );
}

export async function loadETCModule(): Promise<ETCModule> {
  return getRetryablePromise(
    () => etcModulePromise,
    (value) => { etcModulePromise = value; },
    () => loadEsmWasmModule<ETCModule>('etc', 'etc', 'etc.js', 'etc.wasm')
  );
}

export async function loadETCDecoderModule(): Promise<ETCDecoderModule> {
  return getRetryablePromise(
    () => etcDecoderModulePromise,
    (value) => { etcDecoderModulePromise = value; },
    () =>
      loadEsmWasmModule<ETCDecoderModule>(
        'etc-decoder',
        'etc-decoder',
        'etc-decoder.js',
        'etc-decoder.wasm'
      )
  );
}

export async function loadBCNModule(): Promise<BCNModuleType> {
  return getRetryablePromise(
    () => bcnModulePromise,
    (value) => { bcnModulePromise = value; },
    () => loadEsmWasmModule<BCNModuleType>('bcn', 'bcnenc', 'bcn.js', 'bcn.wasm')
  );
}

export async function loadBCDECModule(): Promise<BCDECModule> {
  return getRetryablePromise(
    () => bcdecModulePromise,
    (value) => { bcdecModulePromise = value; },
    () => loadEsmWasmModule<BCDECModule>('bcdec', 'bcdec', 'bcdec.js', 'bcdec.wasm')
  );
}

export async function loadPVRTCModule(): Promise<PVRTCModule> {
  return getRetryablePromise(
    () => pvrtcModulePromise,
    (value) => { pvrtcModulePromise = value; },
    () => loadEsmWasmModule<PVRTCModule>('pvrtc', 'pvrtc', 'pvrtc.js', 'pvrtc.wasm')
  );
}

export async function loadPVRTC1TwoBppModule(): Promise<PVRTC1TwoBppModule> {
  return getRetryablePromise(
    () => pvrtc1TwoBppModulePromise,
    (value) => { pvrtc1TwoBppModulePromise = value; },
    () =>
      loadEsmWasmModule<PVRTC1TwoBppModule>(
        'pvrtc1-2bpp',
        'pvrtc1-2bpp',
        'pvrtc1-2bpp.js',
        'pvrtc1-2bpp.wasm'
      )
  );
}

export async function loadPVRCoreModule(): Promise<PVRCoreModule> {
  return getRetryablePromise(
    () => pvrCoreModulePromise,
    (value) => { pvrCoreModulePromise = value; },
    () => loadEsmWasmModule<PVRCoreModule>('pvr-core', 'pvr-core', 'pvr-core.js', 'pvr-core.wasm')
  );
}

export async function loadCrunchModule(): Promise<CrunchModule> {
  return getRetryablePromise(
    () => crunchModulePromise,
    (value) => { crunchModulePromise = value; },
    () => loadEsmWasmModule<CrunchModule>('crunch', 'crunch', 'crunch.js', 'crunch.wasm')
  );
}

export async function loadCrunchDecoderModule(): Promise<CrunchDecoderModule> {
  return getRetryablePromise(
    () => crunchDecoderModulePromise,
    (value) => { crunchDecoderModulePromise = value; },
    () =>
      loadEsmWasmModule<CrunchDecoderModule>(
        'crunch-decoder',
        'crunch-decoder',
        'crunch-decoder.js',
        'crunch-decoder.wasm'
      )
  );
}

export async function loadKTXModule(): Promise<KTXModule> {
  return getRetryablePromise(
    () => ktxModulePromise,
    (value) => { ktxModulePromise = value; },
    () => loadEsmWasmModule<KTXModule>('ktx2', 'ktx2', 'libktx.js', 'libktx.wasm')
  );
}

async function initBasisEsmModule<T>(
  moduleId: Extract<WasmModuleId, 'basis-encoder' | 'basis-transcoder'>,
  directory: string,
  jsFileName: string,
  wasmFileName: string
): Promise<T> {
  const loaded = await loadEsmWasmModule<T>(moduleId, directory, jsFileName, wasmFileName);
  if (typeof (loaded as { initializeBasis?: unknown }).initializeBasis === 'function') {
    ((loaded as { initializeBasis: () => void }).initializeBasis)();
  }
  return loaded;
}

export async function loadBasisEncoderModule<T>(): Promise<T> {
  return getRetryablePromise(
    () => basisEncoderModulePromise as Promise<T> | null,
    (value) => { basisEncoderModulePromise = value; },
    () =>
      initBasisEsmModule<T>(
        'basis-encoder',
        'basis/encoder',
        'basis_encoder.js',
        'basis_encoder.wasm'
      )
  );
}

export async function loadBasisTranscoderModule<T>(): Promise<T> {
  return getRetryablePromise(
    () => basisTranscoderModulePromise as Promise<T> | null,
    (value) => { basisTranscoderModulePromise = value; },
    () =>
      initBasisEsmModule<T>(
        'basis-transcoder',
        'basis/transcoder',
        'basis_transcoder.js',
        'basis_transcoder.wasm'
      )
  );
}
