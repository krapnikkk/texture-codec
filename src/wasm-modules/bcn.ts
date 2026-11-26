// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/bcnenc/bcn.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/bcnenc/bcn.wasm', import.meta.url);
export const BCNModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default BCNModule;
