import {
  TextureCodecWorkerPool,
  type TextureCodecWorkerFacadeOptions,
} from './texture-codec-worker-facade';

export {
  TextureCodecWorkerCanceledError,
  TextureCodecWorkerPool,
  isTextureCodecWorkerCanceledError,
  type TextureCodecWorkerCallOptions,
  type TextureCodecWorkerFacadeOptions,
} from './texture-codec-worker-facade';

export {
  attachTextureCodecWorker,
  type TextureCodecWorkerRuntimeDeps,
} from './worker-runtime';

export type {
  SerializedTextureCodecWorkerError,
  TextureCodecCompareResult,
  TextureCodecHdrCompareResult,
  TextureCodecWorkerOperation,
  TextureCodecWorkerRequest,
  TextureCodecWorkerResponse,
} from './texture-codec-worker-protocol';

export class TextureCodecWorkerFacade extends TextureCodecWorkerPool {
  constructor(options: TextureCodecWorkerFacadeOptions = {}) {
    super({
      ...options,
      workerFactory:
        options.workerFactory ??
        (() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })),
    });
  }
}
