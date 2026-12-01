import { assertWasmAllocation, getASTCDecoderModule } from '../wasm/codec-runtime';
import {
  ASTCProtocol,
  assertAllocationByteLength,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

export interface PVRAstcHdrDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'float';
  data: Float32Array;
}

export interface PVRAstcHdrDecodeOptions {
  blockWidth?: number;
  blockHeight?: number;
  blockDepth?: number;
  depth?: number;
}

const DEFAULT_ASTC_BLOCK_WIDTH = 4;
const DEFAULT_ASTC_BLOCK_HEIGHT = 4;
const DEFAULT_ASTC_BLOCK_DEPTH = 1;
const ASTC_BLOCK_BYTES = 16;

function formatBlockLabel(blockWidth: number, blockHeight: number, blockDepth: number): string {
  return blockDepth > 1
    ? `${blockWidth}x${blockHeight}x${blockDepth}`
    : `${blockWidth}x${blockHeight}`;
}

export async function decodePVRAstcHdrSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  options: PVRAstcHdrDecodeOptions = {}
): Promise<PVRAstcHdrDecodedLevel> {
  const blockWidth = options.blockWidth ?? DEFAULT_ASTC_BLOCK_WIDTH;
  const blockHeight = options.blockHeight ?? DEFAULT_ASTC_BLOCK_HEIGHT;
  const blockDepth = options.blockDepth ?? DEFAULT_ASTC_BLOCK_DEPTH;
  if (!ASTCProtocol.isValidBlockSize(blockWidth, blockHeight, blockDepth)) {
    throw new Error(
      `Unsupported ASTC HDR block size: ${formatBlockLabel(blockWidth, blockHeight, blockDepth)}`
    );
  }
  const blockLabel = formatBlockLabel(blockWidth, blockHeight, blockDepth);

  if (payloads.length === 0) {
    throw new Error(`PVR ASTC ${blockLabel} HDR decode requires at least one payload`);
  }
  if (blockDepth > 1 && payloads.length !== 1) {
    throw new Error(
      `PVR ASTC ${blockLabel} HDR decode requires one packed 3D payload, got ${payloads.length}`
    );
  }
  const depth = options.depth ?? (blockDepth === 1 ? payloads.length : 1);
  if (!Number.isSafeInteger(depth) || depth <= 0) {
    throw new Error(`PVR ASTC ${blockLabel} HDR decode requires positive integer depth, got ${depth}`);
  }
  if (blockDepth === 1 && payloads.length !== depth) {
    throw new Error(
      `PVR ASTC ${blockLabel} HDR slice count mismatch: expected ${depth}, got ${payloads.length}`
    );
  }

  const blocksWide = Math.max(
    1,
    checkedCeilDiv(width, blockWidth, 'PVR ASTC HDR block columns')
  );
  const blocksHigh = Math.max(
    1,
    checkedCeilDiv(height, blockHeight, 'PVR ASTC HDR block rows')
  );
  const blocksDeep = Math.max(
    1,
    checkedCeilDiv(depth, blockDepth, 'PVR ASTC HDR block slices')
  );
  const sliceBlockCount = checkedMultiply(
    blocksWide,
    blocksHigh,
    'PVR ASTC HDR slice block count'
  );
  const blockCount = checkedMultiply(
    sliceBlockCount,
    blocksDeep,
    'PVR ASTC HDR block count'
  );
  const expectedSourceBytes = checkedMultiply(
    blockCount,
    ASTC_BLOCK_BYTES,
    'PVR ASTC HDR source byte length'
  );
  const sliceTexelCount = checkedMultiply(width, height, 'PVR ASTC HDR slice texel count');
  const texelCount = checkedMultiply(sliceTexelCount, depth, 'PVR ASTC HDR texel count');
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

  if (payloads.length === 1) {
    if (payloads[0].byteLength !== expectedSourceBytes) {
      throw new Error(
        `PVR ASTC ${blockLabel} HDR payload size mismatch: expected ${expectedSourceBytes} bytes, got ${payloads[0].byteLength}`
      );
    }
  } else {
    const expectedSliceBytes = checkedMultiply(
      sliceBlockCount,
      ASTC_BLOCK_BYTES,
      'PVR ASTC HDR slice source byte length'
    );
    for (let slice = 0; slice < payloads.length; slice += 1) {
      if (payloads[slice].byteLength !== expectedSliceBytes) {
        throw new Error(
          `PVR ASTC ${blockLabel} HDR slice ${slice} size mismatch: expected ${expectedSliceBytes} bytes, got ${payloads[slice].byteLength}`
        );
      }
    }
  }

  const module = await getASTCDecoderModule();
  let sourcePointer = 0;
  let destinationPointer = 0;
  try {
    sourcePointer = module._malloc(expectedSourceBytes);
    assertWasmAllocation(sourcePointer, expectedSourceBytes, 'ASTC HDR source');
    destinationPointer = module._malloc(outputBytes);
    assertWasmAllocation(destinationPointer, outputBytes, 'ASTC HDR output');
    let writeOffset = sourcePointer;
    for (const payload of payloads) {
      module.HEAPU8.set(payload, writeOffset);
      writeOffset += payload.byteLength;
    }

    const status = module._tco_astc_decompress_hdr_rgba32f(
      sourcePointer,
      expectedSourceBytes,
      destinationPointer,
      outputFloatCount,
      width,
      height,
      depth,
      blockWidth,
      blockHeight,
      blockDepth
    );
    if (status !== 0) {
      throw new Error(`Arm astcenc rejected PVR ASTC ${blockLabel} HDR payload (status ${status})`);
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
