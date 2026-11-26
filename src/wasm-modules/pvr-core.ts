// @ts-expect-error Emscripten ES6 wrapper lives in provenance-tracked wasm/ directory without companion .d.ts
import rawFactory from '../../wasm/pvr-core/pvr-core.js';
import type { WasmModuleFactory } from './index.js';

export const wasmUrl: URL = new URL('../../wasm/pvr-core/pvr-core.wasm', import.meta.url);
export const createPVRCoreModule: WasmModuleFactory = rawFactory as WasmModuleFactory;
export default createPVRCoreModule;
