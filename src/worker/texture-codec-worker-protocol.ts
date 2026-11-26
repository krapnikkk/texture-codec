import type {
  TextureCodecErrorCode,
  TextureCodecErrorStage,
} from '../core/index';
import type {
  TextureContainer,
  TextureAssetEncodeOptions,
  TextureDecodeOptions,
  TextureSourceEncodeOptions,
  TextureTranscodeOptions,
} from '../codecs/index.browser';
import type { DecodeResult, EncodeResult, ImageData, SourceImageData } from '../core/index';
import type { TextureAsset } from '../core/index';
import type { ImageQualityReport } from '../core/index';
import type { SerializableWasmRuntimeConfig } from '../codecs/index.browser';

export interface TextureCodecCompareResult {
  encoded: EncodeResult;
  decoded: DecodeResult;
  metrics: ImageQualityReport;
  encodeMs: number;
  decodeMs: number;
}

export interface TextureCodecHdrCompareResult {
  encoded: EncodeResult;
  /** Decoded linear HDR RGBA32F pixels (`width * height * 4` floats). */
  hdrPixels: Float32Array;
  width: number;
  height: number;
  metrics: ImageQualityReport;
  encodeMs: number;
  decodeMs: number;
}

export type TextureCodecWorkerOperation =
  | {
      kind: 'configure';
      wasm?: SerializableWasmRuntimeConfig;
    }
  | {
      kind: 'encode';
      container: TextureContainer;
      imageData: ImageData;
      options?: TextureSourceEncodeOptions;
    }
  | {
      kind: 'encodeSource';
      container: TextureContainer;
      sourceImageData: SourceImageData;
      options?: TextureSourceEncodeOptions;
    }
  | {
      kind: 'encodeAsset';
      container: TextureContainer;
      asset: TextureAsset;
      options?: TextureAssetEncodeOptions;
    }
  | {
      kind: 'decodePreview';
      container: TextureContainer;
      fileData: Uint8Array;
      options?: TextureDecodeOptions;
    }
  | {
      kind: 'decodeAsset';
      container: TextureContainer;
      fileData: Uint8Array;
      options?: TextureDecodeOptions;
    }
  | {
      kind: 'transcodeViaPixels';
      sourceContainer: TextureContainer;
      targetContainer: TextureContainer;
      fileData: Uint8Array;
      options?: TextureTranscodeOptions;
    }
  | {
      kind: 'compareFormat';
      container: TextureContainer;
      imageData: ImageData;
      options?: TextureSourceEncodeOptions;
    }
  | {
      kind: 'compareSourceFormat';
      container: TextureContainer;
      sourceImageData: SourceImageData;
      options?: TextureSourceEncodeOptions;
    };

export interface TextureCodecWorkerRequest {
  id: number;
  operation: TextureCodecWorkerOperation;
}

export interface SerializedTextureCodecWorkerError {
  name: string;
  message: string;
  stack?: string;
  code?: TextureCodecErrorCode;
  container?: string;
  stage?: TextureCodecErrorStage;
}

export type TextureCodecWorkerResponse =
  | {
      id: number;
      ok: true;
      result: unknown;
    }
  | {
      id: number;
      ok: false;
      error: SerializedTextureCodecWorkerError;
    };
