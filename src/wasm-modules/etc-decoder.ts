// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/etc-decoder/etc-decoder.js';
import type { WasmModuleFactory } from './index.js';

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

export const wasmUrl: URL = new URL('../../wasm/etc-decoder/etc-decoder.wasm', import.meta.url);
export const createETCDecoderModule: WasmModuleFactory<ETCDecoderModule> =
  rawFactory as WasmModuleFactory<ETCDecoderModule>;
export default createETCDecoderModule;
