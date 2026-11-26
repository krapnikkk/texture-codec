// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/bcdec/bcdec.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/bcdec/bcdec.wasm', import.meta.url);
export const createBCDECModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createBCDECModule;
