import {
  TextureCodecError,
  compareHdrRgbaImages,
  compareRgbaImages,
  getTextureCodecErrorCode,
} from '../core/index';
import type {
  DecodedHdrFloatPixels,
  SerializableWasmRuntimeConfig,
  TextureCodecFacade,
  TextureContainer,
} from '../codecs/index.cdn';
import type {
  SerializedTextureCodecWorkerError,
  TextureCodecCompareResult,
  TextureCodecHdrCompareResult,
  TextureCodecWorkerOperation,
  TextureCodecWorkerRequest,
  TextureCodecWorkerResponse,
} from './texture-codec-worker-protocol';

export interface TextureCodecWorkerRuntimeDeps {
  facade: TextureCodecFacade;
  configureWasmRuntime: (config: SerializableWasmRuntimeConfig) => void;
  decodeHdrComparePixels: (
    container: TextureContainer,
    fileData: Uint8Array
  ) => Promise<DecodedHdrFloatPixels>;
}

function collectTransferables(result: unknown): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  const visit = (value: unknown) => {
    if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
      buffers.add(value.buffer);
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    if (value instanceof Map) {
      value.forEach(visit);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    Object.values(value as Record<string, unknown>).forEach(visit);
  };

  visit(result);
  return Array.from(buffers);
}

function serializeWorkerError(error: unknown): SerializedTextureCodecWorkerError {
  const normalizedError = error instanceof Error ? error : new Error(String(error));
  const serialized: SerializedTextureCodecWorkerError = {
    name: normalizedError.name,
    message: normalizedError.message,
    stack: normalizedError.stack,
  };
  const code = getTextureCodecErrorCode(normalizedError);
  if (code) {
    serialized.code = code;
  }
  if (normalizedError instanceof TextureCodecError) {
    if (normalizedError.container) {
      serialized.container = normalizedError.container;
    }
    if (normalizedError.stage) {
      serialized.stage = normalizedError.stage;
    }
  }
  return serialized;
}

export function attachTextureCodecWorker({
  facade,
  configureWasmRuntime,
  decodeHdrComparePixels,
}: TextureCodecWorkerRuntimeDeps): void {
  const workerScope = self as unknown as {
    postMessage: (message: TextureCodecWorkerResponse, transfer: Transferable[]) => void;
    onmessage: ((event: MessageEvent<TextureCodecWorkerRequest>) => void) | null;
    __TCO_CODEC_WORKER__?: string;
  };
  workerScope.__TCO_CODEC_WORKER__ = 'tco-codec-worker-v1';

  async function executeOperation(operation: TextureCodecWorkerOperation): Promise<unknown> {
    switch (operation.kind) {
      case 'configure':
        if (operation.wasm) {
          configureWasmRuntime(operation.wasm);
        }
        return undefined;
      case 'encode':
        return facade.encode(operation.container, operation.imageData, operation.options);
      case 'encodeSource':
        return facade.encodeSource(
          operation.container,
          operation.sourceImageData,
          operation.options
        );
      case 'encodeAsset':
        return facade.encodeAsset(operation.container, operation.asset, operation.options);
      case 'decodePreview':
        return facade.decodePreview(operation.container, operation.fileData, operation.options);
      case 'decodeAsset':
        return facade.decodeAsset(operation.container, operation.fileData, operation.options);
      case 'transcodeViaPixels':
        return facade.transcodeViaPixels(
          operation.sourceContainer,
          operation.targetContainer,
          operation.fileData,
          operation.options
        );
      case 'compareFormat': {
        const encodeStart = performance.now();
        const encoded = await facade.encode(
          operation.container,
          operation.imageData,
          operation.options
        );
        const encodeMs = performance.now() - encodeStart;
        const decodeStart = performance.now();
        const decoded = await facade.decodePreview(operation.container, encoded.data, {
          flipY: false,
        });
        const decodeMs = performance.now() - decodeStart;
        if (
          decoded.width !== operation.imageData.width ||
          decoded.height !== operation.imageData.height
        ) {
          throw new TextureCodecError(
            `Decoded size ${decoded.width}×${decoded.height} does not match the source ${operation.imageData.width}×${operation.imageData.height}`,
            { code: 'DECODE_FAILED', container: operation.container, stage: 'decodePreview' }
          );
        }
        const metrics = compareRgbaImages(operation.imageData, decoded);
        const result: TextureCodecCompareResult = {
          encoded,
          decoded,
          metrics,
          encodeMs,
          decodeMs,
        };
        return result;
      }
      case 'compareSourceFormat': {
        const source = operation.sourceImageData;
        if (source.pixelFormat !== 'rgba32f' || !(source.data instanceof Float32Array)) {
          throw new TextureCodecError(
            'HDR source comparison requires an rgba32f Float32Array source',
            { code: 'INVALID_INPUT', container: operation.container, stage: 'encodeSource' }
          );
        }
        const encodeStart = performance.now();
        const encoded = await facade.encodeSource(operation.container, source, operation.options);
        const encodeMs = performance.now() - encodeStart;
        const decodeStart = performance.now();
        const decoded = await decodeHdrComparePixels(operation.container, encoded.data);
        const decodeMs = performance.now() - decodeStart;
        if (decoded.width !== source.width || decoded.height !== source.height) {
          throw new TextureCodecError(
            `Decoded HDR size ${decoded.width}×${decoded.height} does not match the source ${source.width}×${source.height}`,
            { code: 'DECODE_FAILED', container: operation.container, stage: 'decodePreview' }
          );
        }
        const metrics = compareHdrRgbaImages(
          { width: source.width, height: source.height, data: source.data },
          decoded
        );
        const result: TextureCodecHdrCompareResult = {
          encoded,
          hdrPixels: decoded.data,
          width: decoded.width,
          height: decoded.height,
          metrics,
          encodeMs,
          decodeMs,
        };
        return result;
      }
    }
  }

  async function handleRequest(request: TextureCodecWorkerRequest): Promise<void> {
    try {
      const result = await executeOperation(request.operation);
      workerScope.postMessage(
        { id: request.id, ok: true, result },
        collectTransferables(result)
      );
    } catch (error) {
      workerScope.postMessage(
        {
          id: request.id,
          ok: false,
          error: serializeWorkerError(error),
        },
        []
      );
    }
  }

  let requestQueue = Promise.resolve();
  workerScope.onmessage = (event) => {
    requestQueue = requestQueue.then(
      () => handleRequest(event.data),
      () => handleRequest(event.data)
    );
  };
}
