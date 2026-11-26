// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/ktx2/libktx.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/ktx2/libktx.wasm', import.meta.url);
export const createKtxModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createKtxModule;
