import {
  TextureCodecFacade,
  configureWasmRuntime,
  decodeHdrComparePixels,
} from '../codecs/index.cdn';
import { attachTextureCodecWorker } from './worker-runtime';

attachTextureCodecWorker({
  facade: new TextureCodecFacade(),
  configureWasmRuntime,
  decodeHdrComparePixels,
});
