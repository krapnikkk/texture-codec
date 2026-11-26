import { BaseEncoder } from '../../core/index';
import type { EncodeOptions, EncodeResult } from '../../core/index';
import type { ImageData } from '../../core/index';
import { assertWasmAllocation, getCrunchModule, wrapCodecError } from '../wasm/codec-runtime';
import { assertInputByteLength, checkedAdd } from '../../core/index';

export interface CRNEncodeOptions extends EncodeOptions {
  format?: 'BC1' | 'BC3';
  qualityLevel?: number;
}

const CRN_FORMAT_TO_ENUM: Record<'BC1' | 'BC3', number> = {
  BC1: 0,
  BC3: 2,
};

function clampQualityLevel(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 128;
  }
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (rounded > 255) return 255;
  return rounded;
}

function assertMultipleOf4(width: number, height: number): void {
  if (width % 4 !== 0 || height % 4 !== 0) {
    throw new Error(`[CRN] encode failed: dimensions must be multiples of 4, got ${width}x${height}`);
  }
}

export class CRNEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'CRN';
  }

  getExtension(): string {
    return '.crn';
  }

  async encode(imageData: ImageData, options: CRNEncodeOptions = {}): Promise<EncodeResult> {
    this.validateImageData(imageData);

    const format = options.format ?? 'BC1';
    if (!(format in CRN_FORMAT_TO_ENUM)) {
      throw new Error(`[CRN] encode failed: unsupported format=${format}`);
    }

    assertMultipleOf4(imageData.width, imageData.height);

    const module = await getCrunchModule();
    const sourceSize = imageData.data.length;
    let rgbaPtr = 0;
    let outPtrPtr = 0;
    let outSizePtr = 0;
    let encodedPtr = 0;

    try {
      rgbaPtr = module._malloc(sourceSize);
      assertWasmAllocation(rgbaPtr, sourceSize, 'CRN RGBA source');
      outPtrPtr = module._malloc(4);
      assertWasmAllocation(outPtrPtr, 4, 'CRN output pointer');
      outSizePtr = module._malloc(4);
      assertWasmAllocation(outSizePtr, 4, 'CRN output size');

      module.HEAPU8.set(imageData.data, rgbaPtr);

      const success = module._crn_encode_rgba(
        rgbaPtr,
        imageData.width,
        imageData.height,
        CRN_FORMAT_TO_ENUM[format],
        clampQualityLevel(options.qualityLevel),
        outPtrPtr,
        outSizePtr
      );

      if (!success) {
        throw new Error('crn_encode_rgba returned failure');
      }

      const heapU32 = new Uint32Array(module.HEAPU8.buffer);
      encodedPtr = heapU32[outPtrPtr >>> 2] >>> 0;
      const encodedSize = heapU32[outSizePtr >>> 2] >>> 0;

      if (!encodedPtr || !encodedSize) {
        throw new Error(`invalid output pointer/size: ptr=${encodedPtr}, size=${encodedSize}`);
      }
      assertInputByteLength(encodedSize, 'CRN encoded output');
      if (checkedAdd(encodedPtr, encodedSize, 'CRN encoded output range') > module.HEAPU8.length) {
        throw new Error('CRN encoder returned an output range outside WASM memory');
      }

      const encoded = new Uint8Array(encodedSize);
      encoded.set(module.HEAPU8.subarray(encodedPtr, encodedPtr + encodedSize));

      return {
        data: encoded,
        width: imageData.width,
        height: imageData.height,
        format: `CRN (${format})`,
      };
    } catch (error) {
      return wrapCodecError('CRN', 'compress', error);
    } finally {
      if (encodedPtr) {
        module._crn_free_data(encodedPtr);
      }
      if (outSizePtr) module._free(outSizePtr);
      if (outPtrPtr) module._free(outPtrPtr);
      if (rgbaPtr) module._free(rgbaPtr);
    }
  }
}
