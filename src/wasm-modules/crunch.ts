// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/crunch/crunch.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/crunch/crunch.wasm', import.meta.url);
export const createCrunchModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createCrunchModule;
