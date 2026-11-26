import { TextureCodecError } from '../core/index';
import type {
  ContainerEncodeOptions,
  ContainerSourceEncodeOptions,
  TextureContainer,
  TextureAssetEncodeOptions,
  TextureDecodeOptions,
  TextureSourceEncodeOptions,
  TextureTranscodeOptions,
  TextureTranscodeResult,
} from '../codecs/index.cdn';
import type { DecodeResult, EncodeResult, ImageData, SourceImageData } from '../core/index';
import type { TextureAsset } from '../core/index';
import type {
  SerializedTextureCodecWorkerError,
  TextureCodecCompareResult,
  TextureCodecHdrCompareResult,
  TextureCodecWorkerOperation,
  TextureCodecWorkerRequest,
  TextureCodecWorkerResponse,
} from './texture-codec-worker-protocol';
import {
  OPERATION_MEMORY_BUDGET,
  assertBrowserCompressedInputByteLength,
  assertBrowserEncodeOperationBudget,
  assertBrowserWorkerSourceByteLength,
  checkedAdd,
  type OperationMemoryBudget,
} from '../core/index';
import {
  toSerializableWasmRuntimeConfig,
  type SerializableWasmRuntimeConfig,
} from '../codecs/index.cdn';

const DEFAULT_CODEC_WORKER_TIMEOUT_MS = 120_000;
const MAX_CODEC_WORKERS = 8;

interface QueuedRequest<TResult> {
  request: TextureCodecWorkerRequest;
  transfer: Transferable[];
  resolve: (result: TResult) => void;
  reject: (error: Error) => void;
  cleanupAbort?: () => void;
}

interface WorkerSlot {
  worker: Worker;
  activeRequest: QueuedRequest<unknown> | null;
  timeoutId: ReturnType<typeof setTimeout> | null;
}

export interface TextureCodecWorkerCallOptions {
  /** Abort this individual request without canceling unrelated pool tasks. */
  signal?: AbortSignal;
  /**
   * When true, transfer caller-owned ArrayBuffers directly without cloning.
   * Caller views become detached after dispatch. Defaults to false (safe clone).
   */
  transfer?: boolean;
}

export interface TextureCodecWorkerFacadeOptions {
  workerFactory?: () => Worker;
  timeoutMs?: number;
  /** Maximum concurrent Workers in this facade's pool (defaults to 1). */
  maxWorkers?: number;
  /** Optional WASM asset URL/cache configuration forwarded to each Worker on startup. */
  wasm?: SerializableWasmRuntimeConfig;
  /** Optional browser memory budget overrides (defaults to OPERATION_MEMORY_BUDGET). */
  limits?: Partial<OperationMemoryBudget>;
}

export class TextureCodecWorkerCanceledError extends TextureCodecError {
  constructor(message = 'Texture codec operation canceled', cause?: unknown) {
    super(message, {
      code: 'CODEC_WORKER_CANCELED',
      stage: 'worker',
      name: 'AbortError',
      cause,
    });
  }
}

export function isTextureCodecWorkerCanceledError(error: unknown): boolean {
  return (
    error instanceof TextureCodecWorkerCanceledError ||
    (error instanceof Error &&
      (error as Error & { code?: string }).code === 'CODEC_WORKER_CANCELED')
  );
}

function createAbortError(signal: AbortSignal): TextureCodecWorkerCanceledError {
  const reason = signal.reason;
  if (reason instanceof TextureCodecWorkerCanceledError) {
    return reason;
  }
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string' && reason.length > 0
        ? reason
        : 'Texture codec operation canceled';
  return new TextureCodecWorkerCanceledError(message, reason);
}

function reconstructWorkerError(serialized: SerializedTextureCodecWorkerError): Error {
  const error = serialized.code
    ? new TextureCodecError(serialized.message, {
        code: serialized.code,
        container: serialized.container,
        stage: serialized.stage,
        name: serialized.name,
      })
    : Object.assign(new Error(serialized.message), { name: serialized.name });
  if (serialized.stack) {
    error.stack = serialized.stack;
  }
  return error;
}

function prepareUint8Array(data: Uint8Array, transfer: boolean): Uint8Array {
  return transfer ? data : data.slice();
}

function prepareSourceImageData(source: SourceImageData, transfer: boolean): SourceImageData {
  return transfer
    ? source
    : {
        ...source,
        data: source.data.slice(),
      };
}

function prepareTextureAsset(asset: TextureAsset, transfer: boolean): TextureAsset {
  if (transfer) {
    return asset;
  }
  return {
    ...asset,
    layers: asset.layers.map((layer) => ({
      ...layer,
      faces: layer.faces.map((face) => ({
        ...face,
        levels: face.levels.map((level) => ({
          ...level,
          data: level.data.slice(),
        })),
      })),
    })),
    rawMetadata: new Map(
      Array.from(asset.rawMetadata, ([key, data]) => [key, data.slice()] as const)
    ),
  };
}

function getTextureAssetByteLength(asset: TextureAsset): number {
  let byteLength = 0;
  for (const layer of asset.layers) {
    for (const face of layer.faces) {
      for (const level of face.levels) {
        byteLength = checkedAdd(byteLength, level.data.byteLength, 'Texture asset byte length');
      }
    }
  }
  for (const data of asset.rawMetadata.values()) {
    byteLength = checkedAdd(byteLength, data.byteLength, 'Texture asset byte length');
  }
  return byteLength;
}

function toTransferList(
  data: Uint8Array | Uint16Array | Uint32Array | Float32Array
): Transferable[] {
  return data.buffer instanceof ArrayBuffer ? [data.buffer] : [];
}

function getTextureAssetTransferList(asset: TextureAsset): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  for (const layer of asset.layers) {
    for (const face of layer.faces) {
      for (const level of face.levels) {
        if (level.data.buffer instanceof ArrayBuffer) {
          buffers.add(level.data.buffer);
        }
      }
    }
  }
  for (const data of asset.rawMetadata.values()) {
    if (data.buffer instanceof ArrayBuffer) {
      buffers.add(data.buffer);
    }
  }
  return Array.from(buffers);
}

function normalizeMaxWorkers(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 1;
  }
  return Math.max(1, Math.min(MAX_CODEC_WORKERS, Math.floor(value)));
}

export class TextureCodecWorkerPool {
  private readonly workerFactory: () => Worker;
  private readonly timeoutMs: number;
  private readonly maxWorkers: number;
  private readonly wasmConfig?: SerializableWasmRuntimeConfig;
  private readonly limits: OperationMemoryBudget;
  private readonly slots: WorkerSlot[] = [];
  private readonly queue: Array<QueuedRequest<unknown>> = [];
  private nextRequestId = 1;

  constructor({
    workerFactory,
    timeoutMs = DEFAULT_CODEC_WORKER_TIMEOUT_MS,
    maxWorkers = 1,
    wasm,
    limits,
  }: TextureCodecWorkerFacadeOptions = {}) {
    if (!workerFactory) {
      throw new TextureCodecError(
        'TextureCodecWorkerPool requires a workerFactory option; import TextureCodecWorkerFacade from "texture-codec/worker" for the default Module Worker.',
        { code: 'INVALID_INPUT', stage: 'worker' }
      );
    }
    this.workerFactory = workerFactory;
    this.timeoutMs = timeoutMs;
    this.maxWorkers = normalizeMaxWorkers(maxWorkers);
    this.wasmConfig = toSerializableWasmRuntimeConfig(wasm);
    this.limits = { ...OPERATION_MEMORY_BUDGET, ...limits };
  }

  get poolSize(): number {
    return this.maxWorkers;
  }

  encode<C extends TextureContainer>(
    container: C,
    imageData: ImageData,
    options?: ContainerEncodeOptions<C>,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<EncodeResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserEncodeOperationBudget(
      imageData.data.byteLength,
      imageData.width,
      imageData.height,
      'Browser encode',
      this.limits
    );
    const payloadData = prepareUint8Array(imageData.data, callOptions?.transfer === true);
    return this.enqueue<EncodeResult>(
      {
        kind: 'encode',
        container,
        imageData: { ...imageData, data: payloadData },
        options: options as TextureSourceEncodeOptions | undefined,
      },
      toTransferList(payloadData),
      callOptions?.signal
    );
  }

  encodeSource<C extends TextureContainer>(
    container: C,
    sourceImageData: SourceImageData,
    options?: ContainerSourceEncodeOptions<C>,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<EncodeResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserEncodeOperationBudget(
      sourceImageData.data.byteLength,
      sourceImageData.width,
      sourceImageData.height,
      'Browser encode',
      this.limits
    );
    const payloadSource = prepareSourceImageData(sourceImageData, callOptions?.transfer === true);
    return this.enqueue<EncodeResult>(
      {
        kind: 'encodeSource',
        container,
        sourceImageData: payloadSource,
        options: options as TextureSourceEncodeOptions | undefined,
      },
      toTransferList(payloadSource.data),
      callOptions?.signal
    );
  }

  encodeAsset(
    container: TextureContainer,
    asset: TextureAsset,
    options?: TextureAssetEncodeOptions,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<EncodeResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserWorkerSourceByteLength(
      getTextureAssetByteLength(asset),
      'Texture asset',
      this.limits
    );
    const payloadAsset = prepareTextureAsset(asset, callOptions?.transfer === true);
    return this.enqueue<EncodeResult>(
      { kind: 'encodeAsset', container, asset: payloadAsset, options },
      getTextureAssetTransferList(payloadAsset),
      callOptions?.signal
    );
  }

  decodePreview(
    container: TextureContainer,
    fileData: Uint8Array,
    options?: TextureDecodeOptions,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<DecodeResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserCompressedInputByteLength(
      fileData.byteLength,
      'Texture decode input',
      this.limits
    );
    const payloadData = prepareUint8Array(fileData, callOptions?.transfer === true);
    return this.enqueue<DecodeResult>(
      { kind: 'decodePreview', container, fileData: payloadData, options },
      toTransferList(payloadData),
      callOptions?.signal
    );
  }

  /** @deprecated Use decodePreview when requesting display-ready RGBA pixels. */
  decode(
    container: TextureContainer,
    fileData: Uint8Array,
    options?: TextureDecodeOptions,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<DecodeResult> {
    return this.decodePreview(container, fileData, options, callOptions);
  }

  decodeAsset(
    container: TextureContainer,
    fileData: Uint8Array,
    options?: TextureDecodeOptions,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<TextureAsset> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserCompressedInputByteLength(
      fileData.byteLength,
      'Texture asset decode input',
      this.limits
    );
    const payloadData = prepareUint8Array(fileData, callOptions?.transfer === true);
    return this.enqueue<TextureAsset>(
      { kind: 'decodeAsset', container, fileData: payloadData, options },
      toTransferList(payloadData),
      callOptions?.signal
    );
  }

  transcodeViaPixels(
    sourceContainer: TextureContainer,
    targetContainer: TextureContainer,
    fileData: Uint8Array,
    options?: TextureTranscodeOptions,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<TextureTranscodeResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserCompressedInputByteLength(
      fileData.byteLength,
      'Texture transcode input',
      this.limits
    );
    const payloadData = prepareUint8Array(fileData, callOptions?.transfer === true);
    return this.enqueue<TextureTranscodeResult>(
      {
        kind: 'transcodeViaPixels',
        sourceContainer,
        targetContainer,
        fileData: payloadData,
        options,
      },
      toTransferList(payloadData),
      callOptions?.signal
    );
  }

  compareFormat<C extends TextureContainer>(
    container: C,
    imageData: ImageData,
    options?: ContainerEncodeOptions<C>,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<TextureCodecCompareResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserEncodeOperationBudget(
      imageData.data.byteLength,
      imageData.width,
      imageData.height,
      'Browser encode',
      this.limits
    );
    const payloadData = prepareUint8Array(imageData.data, callOptions?.transfer === true);
    return this.enqueue<TextureCodecCompareResult>(
      {
        kind: 'compareFormat',
        container,
        imageData: { ...imageData, data: payloadData },
        options: options as TextureSourceEncodeOptions | undefined,
      },
      toTransferList(payloadData),
      callOptions?.signal
    );
  }

  compareSourceFormat<C extends TextureContainer>(
    container: C,
    sourceImageData: SourceImageData,
    options?: ContainerSourceEncodeOptions<C>,
    callOptions?: TextureCodecWorkerCallOptions
  ): Promise<TextureCodecHdrCompareResult> {
    if (callOptions?.signal?.aborted) {
      return Promise.reject(createAbortError(callOptions.signal));
    }
    assertBrowserEncodeOperationBudget(
      sourceImageData.data.byteLength,
      sourceImageData.width,
      sourceImageData.height,
      'Browser encode',
      this.limits
    );
    const payloadSource = prepareSourceImageData(sourceImageData, callOptions?.transfer === true);
    return this.enqueue<TextureCodecHdrCompareResult>(
      {
        kind: 'compareSourceFormat',
        container,
        sourceImageData: payloadSource,
        options: options as TextureSourceEncodeOptions | undefined,
      },
      toTransferList(payloadSource.data),
      callOptions?.signal
    );
  }

  cancelAll(message?: string): void {
    const error = new TextureCodecWorkerCanceledError(message);
    this.rejectAll(error);
    this.terminateAllSlots();
  }

  dispose(): void {
    this.cancelAll('Texture codec worker disposed');
  }

  private enqueue<TResult>(
    operation: TextureCodecWorkerOperation,
    transfer: Transferable[],
    signal?: AbortSignal
  ): Promise<TResult> {
    return new Promise<TResult>((resolve, reject) => {
      const entry: QueuedRequest<unknown> = {
        request: { id: this.nextRequestId, operation },
        transfer,
        resolve: resolve as (result: unknown) => void,
        reject,
      };
      this.nextRequestId += 1;

      if (signal) {
        const onAbort = () => {
          this.abortRequest(entry, createAbortError(signal));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.cleanupAbort = () => {
          signal.removeEventListener('abort', onAbort);
        };
      }

      this.queue.push(entry);
      this.pump();
    });
  }

  private abortRequest(target: QueuedRequest<unknown>, error: TextureCodecWorkerCanceledError): void {
    target.cleanupAbort?.();
    target.cleanupAbort = undefined;

    const queuedIndex = this.queue.indexOf(target);
    if (queuedIndex >= 0) {
      this.queue.splice(queuedIndex, 1);
      target.reject(error);
      return;
    }

    const activeSlot = this.slots.find((slot) => slot.activeRequest === target);
    if (activeSlot) {
      this.clearSlotTimeout(activeSlot);
      activeSlot.activeRequest = null;
      this.removeAndTerminateSlot(activeSlot);
      target.reject(error);
      this.pump();
    }
  }

  private acquireIdleSlot(): WorkerSlot | null {
    const idleSlot = this.slots.find((slot) => slot.activeRequest === null);
    if (idleSlot) {
      return idleSlot;
    }
    if (this.slots.length >= this.maxWorkers) {
      return null;
    }

    const worker = this.workerFactory();
    const slot: WorkerSlot = {
      worker,
      activeRequest: null,
      timeoutId: null,
    };
    worker.onmessage = (event: MessageEvent<TextureCodecWorkerResponse>) => {
      this.handleResponse(slot, event.data);
    };
    worker.onerror = (event) => {
      const error = new TextureCodecError(event.message || 'Texture codec worker failed', {
        code: 'CODEC_WORKER_FAILED',
        stage: 'worker',
      });
      this.failSlot(slot, error);
    };
    if (this.wasmConfig) {
      worker.postMessage({
        id: 0,
        operation: { kind: 'configure', wasm: this.wasmConfig },
      } satisfies TextureCodecWorkerRequest);
    }
    this.slots.push(slot);
    return slot;
  }

  private pump(): void {
    while (this.queue.length > 0) {
      const slot = this.acquireIdleSlot();
      if (!slot) {
        return;
      }

      const request = this.queue.shift();
      if (!request) {
        return;
      }
      slot.activeRequest = request;

      try {
        slot.worker.postMessage(request.request, request.transfer);
        slot.timeoutId = setTimeout(() => {
          const error = new TextureCodecError(
            `Texture codec worker timed out after ${this.timeoutMs} ms`,
            { code: 'CODEC_WORKER_TIMEOUT', stage: 'worker' }
          );
          this.failSlot(slot, error);
        }, this.timeoutMs);
      } catch (error) {
        this.clearSlotTimeout(slot);
        slot.activeRequest = null;
        request.cleanupAbort?.();
        request.cleanupAbort = undefined;
        request.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private handleResponse(slot: WorkerSlot, response: TextureCodecWorkerResponse): void {
    const request = slot.activeRequest;
    if (!request || request.request.id !== response.id) {
      return;
    }

    this.clearSlotTimeout(slot);
    slot.activeRequest = null;
    request.cleanupAbort?.();
    request.cleanupAbort = undefined;
    if (response.ok) {
      request.resolve(response.result);
    } else {
      request.reject(reconstructWorkerError(response.error));
    }
    this.pump();
  }

  private failSlot(slot: WorkerSlot, error: Error): void {
    const request = slot.activeRequest;
    this.clearSlotTimeout(slot);
    slot.activeRequest = null;
    this.removeAndTerminateSlot(slot);
    request?.cleanupAbort?.();
    if (request) {
      request.cleanupAbort = undefined;
      request.reject(error);
    }
    if (this.maxWorkers === 1) {
      this.rejectQueued(error);
    } else {
      this.pump();
    }
  }

  private removeAndTerminateSlot(slot: WorkerSlot): void {
    const index = this.slots.indexOf(slot);
    if (index >= 0) {
      this.slots.splice(index, 1);
    }
    slot.worker.terminate();
  }

  private terminateAllSlots(): void {
    for (const slot of this.slots.splice(0)) {
      this.clearSlotTimeout(slot);
      slot.activeRequest = null;
      slot.worker.terminate();
    }
  }

  private rejectQueued(error: Error): void {
    for (const request of this.queue.splice(0)) {
      request.cleanupAbort?.();
      request.cleanupAbort = undefined;
      request.reject(error);
    }
  }

  private rejectAll(error: Error): void {
    for (const slot of this.slots) {
      this.clearSlotTimeout(slot);
      const request = slot.activeRequest;
      slot.activeRequest = null;
      if (request) {
        request.cleanupAbort?.();
        request.cleanupAbort = undefined;
        request.reject(error);
      }
    }
    this.rejectQueued(error);
  }

  private clearSlotTimeout(slot: WorkerSlot): void {
    if (slot.timeoutId !== null) {
      clearTimeout(slot.timeoutId);
      slot.timeoutId = null;
    }
  }
}
