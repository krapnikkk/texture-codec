import {
  TextureCodecError,
  getTextureCodecErrorCode,
  type TextureCodecErrorCode,
} from '../../core/index';
import {
  loadASTCModule,
  loadASTCDecoderModule,
  loadBCDECModule,
  loadBCNModule,
  loadBasisEncoderModule,
  loadBasisTranscoderModule,
  loadCrunchModule,
  loadCrunchDecoderModule,
  loadETCModule,
  loadETCDecoderModule,
  loadKTXModule,
  loadPVRCoreModule,
  loadPVRTC1TwoBppModule,
  loadPVRTCModule,
  type ASTCModule,
  type ASTCDecoderModule,
  type BCDECModule,
  type BCNModuleType,
  type CrunchModule,
  type CrunchDecoderModule,
  type ETCModule,
  type ETCDecoderModule,
  type KTXModule,
  type PVRCoreModule,
  type PVRTC1TwoBppModule,
  type PVRTCModule,
} from './local-wasm-loader';
import type {
  BasisModule as EncoderBasisModule,
  BasisEncoder as BasisEncoderClass,
  ldr_image_type,
  hdr_image_type,
  basis_texture_type,
  basis_tex_format,
} from './types/basis-encoder';
import type {
  BasisModule as TranscoderBasisModule,
  BasisFile as BasisFileClass,
  KTX2File as KTX2FileClass,
  LowLevelETC1SImageTranscoder as LowLevelETC1SImageTranscoderClass,
  transcoder_texture_format,
  basisu_decode_flags,
  ktx2_supercompression,
  ktx2_df_channel_id,
  ktx2_df_color_primaries,
  BasisFileDesc,
  BasisImageDesc,
  BasisImageLevelDesc,
  KTX2ImageLevelInfo,
  KTX2Header,
} from './types/basis-transcoder';

export type { KTXModule };
export type BasisEncoderModule = EncoderBasisModule;
export type BasisTranscoderModule = TranscoderBasisModule;
export type BasisEncoder = BasisEncoderClass;
export type BasisFile = BasisFileClass;
export type KTX2File = KTX2FileClass;
export type LowLevelETC1SImageTranscoder = LowLevelETC1SImageTranscoderClass;

export type { ldr_image_type as LDRImageType };
export type { hdr_image_type as HDRImageType };
export type { basis_texture_type as BasisTextureType };
export type { basis_tex_format as BasisTexFormat };
export type { transcoder_texture_format as TranscoderTextureFormat };
export type { basisu_decode_flags as DecodeFlags };
export type { ktx2_supercompression as KTX2Supercompression };
export type { ktx2_df_channel_id as KTX2DFChannelID };
export type { ktx2_df_color_primaries as KTX2DFColorPrimaries };
export type {
  BasisFileDesc,
  BasisImageDesc,
  BasisImageLevelDesc,
  KTX2ImageLevelInfo,
  KTX2Header,
};

export interface WasmHeapAllocator {
  _malloc(size: number): number;
  _free(pointer: number): void;
}

export interface WasmBufferSpec {
  byteLength: number;
  label: string;
}

function asErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function createUnsupportedFormatError(algorithmName: string, format: string): TextureCodecError {
  return new TextureCodecError(`[${algorithmName}] unsupported format: ${format}`, {
    code: 'UNSUPPORTED_FORMAT',
  });
}

export function assertSupportedFormat(
  algorithmName: string,
  format: string,
  supportedFormats: readonly string[]
): void {
  if (!supportedFormats.includes(format)) {
    throw createUnsupportedFormatError(algorithmName, format);
  }
}

export function wrapCodecError(
  algorithmName: string,
  stage: 'init' | 'compress' | 'decompress',
  error: unknown
): never {
  const defaultCode: TextureCodecErrorCode =
    stage === 'init'
      ? 'WASM_LOAD_FAILED'
      : stage === 'compress'
        ? 'ENCODE_FAILED'
        : 'DECODE_FAILED';
  throw new TextureCodecError(`[${algorithmName}] ${stage} failed: ${asErrorMessage(error)}`, {
    code: getTextureCodecErrorCode(error) ?? defaultCode,
    stage,
    cause: error,
  });
}

export function assertRGBADataSize(
  algorithmName: string,
  data: Uint8Array,
  width: number,
  height: number
): void {
  const expected = width * height * 4;
  if (data.length !== expected) {
    throw new TextureCodecError(
      `[${algorithmName}] Invalid RGBA output size: expected=${expected}, actual=${data.length}`,
      { code: 'INVALID_INPUT' }
    );
  }
}

export function assertWasmAllocation(
  pointer: number,
  byteLength: number,
  label: string
): void {
  if (byteLength > 0 && pointer === 0) {
    throw new TextureCodecError(`WASM allocation failed for ${label}: ${byteLength} bytes`, {
      code: 'WASM_ALLOCATION_FAILED',
    });
  }
}

export function withWasmBuffers<T>(
  module: WasmHeapAllocator,
  specs: readonly WasmBufferSpec[],
  fn: (pointers: readonly number[]) => T
): T {
  const pointers: number[] = [];
  try {
    for (const spec of specs) {
      const pointer = module._malloc(spec.byteLength);
      assertWasmAllocation(pointer, spec.byteLength, spec.label);
      pointers.push(pointer);
    }
    return fn(pointers);
  } finally {
    for (let index = pointers.length - 1; index >= 0; index -= 1) {
      const pointer = pointers[index];
      if (pointer !== 0) {
        module._free(pointer);
      }
    }
  }
}

export function getASTCModule(): Promise<ASTCModule> {
  return loadASTCModule();
}

export function getASTCDecoderModule(): Promise<ASTCDecoderModule> {
  return loadASTCDecoderModule();
}

export function getETCModule(): Promise<ETCModule> {
  return loadETCModule();
}

export function getETCDecoderModule(): Promise<ETCDecoderModule> {
  return loadETCDecoderModule();
}

export function getBCNModule(): Promise<BCNModuleType> {
  return loadBCNModule();
}

export function getBCDECModule(): Promise<BCDECModule> {
  return loadBCDECModule();
}

export function getPVRTCModule(): Promise<PVRTCModule> {
  return loadPVRTCModule();
}

export function getPVRTC1TwoBppModule(): Promise<PVRTC1TwoBppModule> {
  return loadPVRTC1TwoBppModule();
}

export function getPVRCoreModule(): Promise<PVRCoreModule> {
  return loadPVRCoreModule();
}

export function getCrunchModule(): Promise<CrunchModule> {
  return loadCrunchModule();
}

export function getCrunchDecoderModule(): Promise<CrunchDecoderModule> {
  return loadCrunchDecoderModule();
}

export function getKTXModule(): Promise<KTXModule> {
  return loadKTXModule();
}

export function getBasisTranscoderModule(): Promise<BasisTranscoderModule> {
  return loadBasisTranscoderModule<BasisTranscoderModule>();
}

export function getBasisEncoderModule(): Promise<BasisEncoderModule> {
  return loadBasisEncoderModule<BasisEncoderModule>();
}
