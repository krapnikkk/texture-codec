// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/astc-decoder/astc-decoder.js';
import type { WasmModuleFactory } from './index.js';

export interface ASTCDecoderModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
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

export const wasmUrl: URL = new URL('../../wasm/astc-decoder/astc-decoder.wasm', import.meta.url);
export const createASTCDecoderModule: WasmModuleFactory<ASTCDecoderModule> =
  rawFactory as WasmModuleFactory<ASTCDecoderModule>;
export default createASTCDecoderModule;
