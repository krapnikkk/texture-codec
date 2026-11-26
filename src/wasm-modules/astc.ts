// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/astc/astcenc.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/astc/astcenc.wasm', import.meta.url);
export const createASTCModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createASTCModule;
