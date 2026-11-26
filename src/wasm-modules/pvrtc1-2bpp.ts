// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/pvrtc1-2bpp/pvrtc1-2bpp.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/pvrtc1-2bpp/pvrtc1-2bpp.wasm', import.meta.url);
export const createPVRTC1TwoBppModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createPVRTC1TwoBppModule;
