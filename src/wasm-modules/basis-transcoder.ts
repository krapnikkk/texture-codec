// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/basis/transcoder/basis_transcoder.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/basis/transcoder/basis_transcoder.wasm', import.meta.url);
export const createBasisTranscoderModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createBasisTranscoderModule;
