// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/pvrtc/pvrtc.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/pvrtc/pvrtc.wasm', import.meta.url);
export const createPVRTCModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createPVRTCModule;
