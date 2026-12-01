// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/astc-decoder/astc-decoder.js';
import type { WasmModuleFactory } from './index.js';

export interface ASTCDecoderModule {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  /**
   * Inspects raw 16-byte ASTC block headers without pixel decompression or
   * context allocation.
   * Returns:
   * - `1` if at least one valid (non-error) HDR block is present (including FP16 void-extent blocks)
   * - `0` if no valid HDR blocks are present
   * - `< 0` on invalid arguments, misaligned length, or unsupported block footprint
   */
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

export const wasmUrl: URL = new URL('../../wasm/astc-decoder/astc-decoder.wasm', import.meta.url);
export const createASTCDecoderModule: WasmModuleFactory<ASTCDecoderModule> =
  rawFactory as WasmModuleFactory<ASTCDecoderModule>;
export default createASTCDecoderModule;
