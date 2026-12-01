// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/crunch-decoder/crunch-decoder.js';
import type { WasmModuleFactory } from './index.js';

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

export const wasmUrl: URL = new URL(
  '../../wasm/crunch-decoder/crunch-decoder.wasm',
  import.meta.url
);
export const createCrunchDecoderModule: WasmModuleFactory<CrunchDecoderModule> =
  rawFactory as WasmModuleFactory<CrunchDecoderModule>;
export default createCrunchDecoderModule;
