import {
  TextureCodecFacade,
  configureWasmRuntime,
  decodeHdrComparePixels,
} from '../codecs/index';
import { enableBundledWasmLoaders } from '../codecs/wasm/register-bundled-wasm';
import { attachTextureCodecWorker } from './worker-runtime';

enableBundledWasmLoaders();
attachTextureCodecWorker({
  facade: new TextureCodecFacade(),
  configureWasmRuntime,
  decodeHdrComparePixels,
});
