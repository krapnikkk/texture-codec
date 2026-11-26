import { assertWasmAllocation, getBCDECModule } from '../wasm/codec-runtime';
import {
  assertAllocationByteLength,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

export type PVRBC6HFormat = 'BC6H_UFLOAT' | 'BC6H_SFLOAT';

export interface PVRBC6HDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'ufloat' | 'float';
  data: Float32Array;
}

export type PVRBC6HUfloatDecodedLevel = PVRBC6HDecodedLevel & {
  channelType: 'ufloat';
};

export type PVRBC6HSfloatDecodedLevel = PVRBC6HDecodedLevel & {
  channelType: 'float';
};

async function decodePVRBC6HSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  format: PVRBC6HFormat
): Promise<PVRBC6HDecodedLevel> {
  const blocksWide = Math.max(1, checkedCeilDiv(width, 4, 'PVR BC6H block columns'));
  const blocksHigh = Math.max(1, checkedCeilDiv(height, 4, 'PVR BC6H block rows'));
  const physicalWidth = checkedMultiply(blocksWide, 4, 'PVR BC6H physical width');
  const physicalHeight = checkedMultiply(blocksHigh, 4, 'PVR BC6H physical height');
  const blockCount = checkedMultiply(blocksWide, blocksHigh, 'PVR BC6H block count');
  const expectedSliceBytes = checkedMultiply(blockCount, 16, 'PVR BC6H slice byte length');
  const physicalTexels = checkedMultiply(
    physicalWidth,
    physicalHeight,
    'PVR BC6H physical texel count'
  );
  const physicalFloatCount = checkedMultiply(
    physicalTexels,
    4,
    'PVR BC6H physical output float count'
  );
  const physicalOutputBytes = assertAllocationByteLength(
    checkedMultiply(physicalFloatCount, Float32Array.BYTES_PER_ELEMENT, 'PVR BC6H physical output byte length'),
    'PVR BC6H physical output byte length'
  );
  const logicalTexels = checkedMultiply(width, height, 'PVR BC6H logical texel count');
  const logicalSliceFloatCount = checkedMultiply(
    logicalTexels,
    4,
    'PVR BC6H slice output float count'
  );
  const outputFloatCount = checkedMultiply(
    logicalSliceFloatCount,
    payloads.length,
    'PVR BC6H output float count'
  );
  assertAllocationByteLength(
    checkedMultiply(outputFloatCount, Float32Array.BYTES_PER_ELEMENT, 'PVR BC6H output byte length'),
    'PVR BC6H output byte length'
  );
  const output = new Float32Array(outputFloatCount);
  const module = await getBCDECModule();
  let sourcePointer = 0;
  let destinationPointer = 0;

  try {
    sourcePointer = module._malloc(expectedSliceBytes);
    assertWasmAllocation(sourcePointer, expectedSliceBytes, 'BCDEC BC6H source');
    destinationPointer = module._malloc(physicalOutputBytes);
    assertWasmAllocation(destinationPointer, physicalOutputBytes, 'BCDEC BC6H output');

    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      if (payload.byteLength !== expectedSliceBytes) {
        throw new Error(
          `PVR BC6H slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
        );
      }
      module.HEAPU8.set(payload, sourcePointer);
      const success = format === 'BC6H_SFLOAT'
        ? module._tco_bcdec_decode_bc6h_sfloat_rgba32f(
            sourcePointer,
            payload.byteLength,
            destinationPointer,
            physicalFloatCount,
            physicalWidth,
            physicalHeight
          )
        : module._tco_bcdec_decode_bc6h_ufloat_rgba32f(
            sourcePointer,
            payload.byteLength,
            destinationPointer,
            physicalFloatCount,
            physicalWidth,
            physicalHeight
          );
      if (success !== 1) {
        throw new Error(`BCDEC rejected PVR ${format} slice`);
      }

      const physicalFloatOffset = destinationPointer / Float32Array.BYTES_PER_ELEMENT;
      const sliceOffset = slice * logicalSliceFloatCount;
      for (let row = 0; row < height; row += 1) {
        const sourceOffset = physicalFloatOffset + row * physicalWidth * 4;
        output.set(
          module.HEAPF32.subarray(sourceOffset, sourceOffset + width * 4),
          sliceOffset + row * width * 4
        );
      }
    }
  } finally {
    if (sourcePointer !== 0) module._free(sourcePointer);
    if (destinationPointer !== 0) module._free(destinationPointer);
  }

  return {
    pixelFormat: 'rgba32f',
    channelType: format === 'BC6H_SFLOAT' ? 'float' : 'ufloat',
    data: output,
  };
}

export async function decodePVRBC6HUfloatSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number
): Promise<PVRBC6HUfloatDecodedLevel> {
  const level = await decodePVRBC6HSubresources(payloads, width, height, 'BC6H_UFLOAT');
  return { ...level, channelType: 'ufloat' };
}

export async function decodePVRBC6HSfloatSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number
): Promise<PVRBC6HSfloatDecodedLevel> {
  const level = await decodePVRBC6HSubresources(payloads, width, height, 'BC6H_SFLOAT');
  return { ...level, channelType: 'float' };
}

export function convertPVRBC6HLevelToRGBA8(
  level: PVRBC6HDecodedLevel
): Uint8Array {
  const output = new Uint8Array(level.data.length);
  for (let index = 0; index < level.data.length; index += 1) {
    output[index] = Math.round(Math.max(0, Math.min(1, level.data[index])) * 255);
  }
  return output;
}
