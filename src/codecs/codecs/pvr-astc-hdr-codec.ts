import { assertWasmAllocation, getASTCDecoderModule, getASTCModule } from '../wasm/codec-runtime';
import {
  assertAllocationByteLength,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

export interface PVRAstcHdrDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'float';
  data: Float32Array;
}

export type PVRAstcHdrQuality =
  | 'fastest'
  | 'fast'
  | 'medium'
  | 'thorough'
  | 'verythorough'
  | 'exhaustive';

const ASTC_BLOCK_WIDTH = 4;
const ASTC_BLOCK_HEIGHT = 4;
const ASTC_BLOCK_BYTES = 16;

const ASTC_QUALITY_INDEX: Readonly<Record<PVRAstcHdrQuality, number>> = {
  fastest: 0,
  fast: 1,
  medium: 2,
  thorough: 3,
  verythorough: 4,
  exhaustive: 5,
};

export async function encodePVRAstcHdrLevel(
  data: Float32Array,
  width: number,
  height: number,
  quality: PVRAstcHdrQuality = 'medium'
): Promise<Uint8Array> {
  const texelCount = checkedMultiply(width, height, 'PVR ASTC HDR texel count');
  const sourceFloatCount = checkedMultiply(
    texelCount,
    4,
    'PVR ASTC HDR source float count'
  );
  if (data.length !== sourceFloatCount) {
    throw new Error(
      `PVR ASTC 4x4 HDR source size mismatch: expected ${sourceFloatCount} floats, got ${data.length}`
    );
  }
  const blocksWide = Math.max(
    1,
    checkedCeilDiv(width, ASTC_BLOCK_WIDTH, 'PVR ASTC HDR block columns')
  );
  const blocksHigh = Math.max(
    1,
    checkedCeilDiv(height, ASTC_BLOCK_HEIGHT, 'PVR ASTC HDR block rows')
  );
  const outputBytes = assertAllocationByteLength(
    checkedMultiply(
      checkedMultiply(blocksWide, blocksHigh, 'PVR ASTC HDR block count'),
      ASTC_BLOCK_BYTES,
      'PVR ASTC HDR payload byte length'
    ),
    'PVR ASTC HDR payload byte length'
  );
  const sourceBytes = assertAllocationByteLength(
    checkedMultiply(
      sourceFloatCount,
      Float32Array.BYTES_PER_ELEMENT,
      'PVR ASTC HDR source byte length'
    ),
    'PVR ASTC HDR source byte length'
  );
  const qualityIndex = ASTC_QUALITY_INDEX[quality];
  if (qualityIndex === undefined) {
    throw new Error(`Unsupported PVR ASTC HDR quality preset: ${String(quality)}`);
  }

  const module = await getASTCModule();
  let sourcePointer = 0;
  let destinationPointer = 0;
  try {
    sourcePointer = module._malloc(sourceBytes);
    assertWasmAllocation(sourcePointer, sourceBytes, 'ASTC HDR source');
    destinationPointer = module._malloc(outputBytes);
    assertWasmAllocation(destinationPointer, outputBytes, 'ASTC HDR destination');
    module.HEAPF32.set(data, sourcePointer / Float32Array.BYTES_PER_ELEMENT);

    const status = module._tco_astc_compress_hdr_rgba32f(
      sourcePointer,
      sourceFloatCount,
      destinationPointer,
      outputBytes,
      width,
      height,
      ASTC_BLOCK_WIDTH,
      ASTC_BLOCK_HEIGHT,
      qualityIndex
    );
    if (status !== 0) {
      throw new Error(`Arm astcenc rejected PVR ASTC 4x4 HDR source (status ${status})`);
    }
    return module.HEAPU8.slice(destinationPointer, destinationPointer + outputBytes);
  } finally {
    if (sourcePointer !== 0) module._free(sourcePointer);
    if (destinationPointer !== 0) module._free(destinationPointer);
  }
}

export async function decodePVRAstcHdrSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number
): Promise<PVRAstcHdrDecodedLevel> {
  if (payloads.length !== 1) {
    throw new Error(
      `PVR ASTC 4x4 HDR decode currently supports one 2D slice, got ${payloads.length}`
    );
  }

  const blocksWide = Math.max(
    1,
    checkedCeilDiv(width, ASTC_BLOCK_WIDTH, 'PVR ASTC HDR block columns')
  );
  const blocksHigh = Math.max(
    1,
    checkedCeilDiv(height, ASTC_BLOCK_HEIGHT, 'PVR ASTC HDR block rows')
  );
  const blockCount = checkedMultiply(
    blocksWide,
    blocksHigh,
    'PVR ASTC HDR block count'
  );
  const expectedSourceBytes = checkedMultiply(
    blockCount,
    ASTC_BLOCK_BYTES,
    'PVR ASTC HDR source byte length'
  );
  const texelCount = checkedMultiply(width, height, 'PVR ASTC HDR texel count');
  const outputFloatCount = checkedMultiply(
    texelCount,
    4,
    'PVR ASTC HDR output float count'
  );
  const outputBytes = assertAllocationByteLength(
    checkedMultiply(
      outputFloatCount,
      Float32Array.BYTES_PER_ELEMENT,
      'PVR ASTC HDR output byte length'
    ),
    'PVR ASTC HDR output byte length'
  );
  const payload = payloads[0];
  if (payload.byteLength !== expectedSourceBytes) {
    throw new Error(
      `PVR ASTC 4x4 HDR payload size mismatch: expected ${expectedSourceBytes} bytes, got ${payload.byteLength}`
    );
  }

  const module = await getASTCDecoderModule();
  let sourcePointer = 0;
  let destinationPointer = 0;
  try {
    sourcePointer = module._malloc(expectedSourceBytes);
    assertWasmAllocation(sourcePointer, expectedSourceBytes, 'ASTC HDR source');
    destinationPointer = module._malloc(outputBytes);
    assertWasmAllocation(destinationPointer, outputBytes, 'ASTC HDR output');
    module.HEAPU8.set(payload, sourcePointer);

    const status = module._tco_astc_decompress_hdr_rgba32f(
      sourcePointer,
      payload.byteLength,
      destinationPointer,
      outputFloatCount,
      width,
      height,
      1,
      ASTC_BLOCK_WIDTH,
      ASTC_BLOCK_HEIGHT,
      1
    );
    if (status !== 0) {
      throw new Error(`Arm astcenc rejected PVR ASTC 4x4 HDR payload (status ${status})`);
    }

    const destinationOffset = destinationPointer / Float32Array.BYTES_PER_ELEMENT;
    return {
      pixelFormat: 'rgba32f',
      channelType: 'float',
      data: module.HEAPF32.slice(
        destinationOffset,
        destinationOffset + outputFloatCount
      ),
    };
  } finally {
    if (sourcePointer !== 0) module._free(sourcePointer);
    if (destinationPointer !== 0) module._free(destinationPointer);
  }
}

export function convertPVRAstcHdrLevelToRGBA8(
  level: PVRAstcHdrDecodedLevel
): Uint8Array {
  const output = new Uint8Array(level.data.length);
  for (let index = 0; index < level.data.length; index += 1) {
    output[index] = Math.round(Math.max(0, Math.min(1, level.data[index])) * 255);
  }
  return output;
}
