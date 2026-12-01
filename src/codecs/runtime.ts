export {
  configureWasmRuntime,
  getWasmRuntimeConfig,
  registerBundledWasmLoaders,
  registerDefaultFileWasmBinaryLoader,
  resetWasmRuntime,
  toSerializableWasmRuntimeConfig,
  type BundledWasmModuleEntry,
  type BundledWasmModuleLoader,
  type SerializableWasmRuntimeConfig,
  type WasmModuleId,
  type WasmRuntimeConfig,
} from './wasm/wasm-runtime';

export { getRetryablePromise } from './wasm/retryable-promise';

export {
  getASTCModule,
  getASTCDecoderModule,
  getBCDECModule,
  getBCNModule,
  getBasisEncoderModule,
  getBasisTranscoderModule,
  getCrunchModule,
  getCrunchDecoderModule,
  getETCModule,
  getETCDecoderModule,
  getKTXModule,
  getPVRCoreModule,
  getPVRTC1TwoBppModule,
  getPVRTCModule,
  withWasmBuffers,
} from './wasm/codec-runtime';

export {
  getWasmAssetUrl,
  loadASTCModule,
  loadASTCDecoderModule,
  loadBCDECModule,
  loadBCNModule,
  loadBasisEncoderModule,
  loadBasisTranscoderModule,
  loadCrunchModule,
  loadCrunchDecoderModule,
  loadETCModule,
  loadETCDecoderModule,
  loadKTXModule,
  loadPVRCoreModule,
  loadPVRTC1TwoBppModule,
  loadPVRTCModule,
} from './wasm/local-wasm-loader';
