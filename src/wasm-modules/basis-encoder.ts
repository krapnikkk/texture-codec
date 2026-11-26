// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/basis/encoder/basis_encoder.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/basis/encoder/basis_encoder.wasm', import.meta.url);
export const createBasisEncoderModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createBasisEncoderModule;
