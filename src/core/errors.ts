export type TextureCodecErrorCode =
  | 'UNSUPPORTED_CONTAINER'
  | 'UNSUPPORTED_FORMAT'
  | 'UNSUPPORTED_DIMENSION'
  | 'UNSUPPORTED_ROUTE'
  | 'CAPABILITY_DISABLED'
  | 'INVALID_INPUT'
  | 'WASM_LOAD_FAILED'
  | 'WASM_ALLOCATION_FAILED'
  | 'ENCODE_FAILED'
  | 'DECODE_FAILED'
  | 'TRANSCODE_FAILED'
  | 'CODEC_WORKER_CANCELED'
  | 'CODEC_WORKER_TIMEOUT'
  | 'CODEC_WORKER_FAILED';

export type TextureCodecErrorStage =
  | 'init'
  | 'encode'
  | 'encodeSource'
  | 'encodeAsset'
  | 'decodePreview'
  | 'decodeAsset'
  | 'decodeAuto'
  | 'transcodeViaPixels'
  | 'compress'
  | 'decompress'
  | 'worker';

export interface TextureCodecErrorOptions {
  code: TextureCodecErrorCode;
  container?: string;
  stage?: TextureCodecErrorStage;
  cause?: unknown;
  name?: string;
}

const TEXTURE_CODEC_ERROR_BRAND = Symbol.for('tco.textureCodecError');

export class TextureCodecError extends Error {
  readonly [TEXTURE_CODEC_ERROR_BRAND] = true;
  readonly code: TextureCodecErrorCode;
  readonly container?: string;
  readonly stage?: TextureCodecErrorStage;

  constructor(message: string, options: TextureCodecErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = options.name ?? 'TextureCodecError';
    this.code = options.code;
    this.container = options.container;
    this.stage = options.stage;
  }
}

export function isTextureCodecError(error: unknown): error is TextureCodecError {
  return (
    error instanceof TextureCodecError ||
    (error instanceof Error &&
      (error as Error & { [TEXTURE_CODEC_ERROR_BRAND]?: unknown })[TEXTURE_CODEC_ERROR_BRAND] ===
        true)
  );
}

export function getTextureCodecErrorCode(error: unknown): TextureCodecErrorCode | undefined {
  if (isTextureCodecError(error)) {
    return error.code;
  }
  if (error instanceof Error) {
    const code = (error as Error & { code?: unknown }).code;
    if (typeof code === 'string') {
      return code as TextureCodecErrorCode;
    }
  }
  return undefined;
}
