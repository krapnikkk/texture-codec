import { assertWasmAllocation, getBCDECModule } from '../wasm/codec-runtime';
import {
  assertAllocationByteLength,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

export interface PVRBC7DecodedLevel {
  pixelFormat: 'rgba8';
  channelType: 'unorm';
  data: Uint8Array;
}

export async function decodePVRBC7Subresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number
): Promise<PVRBC7DecodedLevel> {
  const blocksWide = Math.max(1, checkedCeilDiv(width, 4, 'PVR BC7 block columns'));
  const blocksHigh = Math.max(1, checkedCeilDiv(height, 4, 'PVR BC7 block rows'));
  const physicalWidth = checkedMultiply(blocksWide, 4, 'PVR BC7 physical width');
  const physicalHeight = checkedMultiply(blocksHigh, 4, 'PVR BC7 physical height');
  const blockCount = checkedMultiply(blocksWide, blocksHigh, 'PVR BC7 block count');
  const expectedSliceBytes = checkedMultiply(blockCount, 16, 'PVR BC7 slice byte length');
  const physicalTexels = checkedMultiply(
    physicalWidth,
    physicalHeight,
    'PVR BC7 physical texel count'
  );
  const physicalOutputBytes = assertAllocationByteLength(
    checkedMultiply(physicalTexels, 4, 'PVR BC7 physical output byte length'),
    'PVR BC7 physical output byte length'
  );
  const logicalTexels = checkedMultiply(width, height, 'PVR BC7 logical texel count');
  const logicalSliceBytes = checkedMultiply(logicalTexels, 4, 'PVR BC7 slice output byte length');
  const outputBytes = assertAllocationByteLength(
    checkedMultiply(logicalSliceBytes, payloads.length, 'PVR BC7 output byte length'),
    'PVR BC7 output byte length'
  );
  const output = new Uint8Array(outputBytes);
  const module = await getBCDECModule();
  let sourcePointer = 0;
  let destinationPointer = 0;

  try {
    sourcePointer = module._malloc(expectedSliceBytes);
    assertWasmAllocation(sourcePointer, expectedSliceBytes, 'BCDEC BC7 source');
    destinationPointer = module._malloc(physicalOutputBytes);
    assertWasmAllocation(destinationPointer, physicalOutputBytes, 'BCDEC BC7 output');

    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      if (payload.byteLength !== expectedSliceBytes) {
        throw new Error(
          `PVR BC7 slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
        );
      }
      module.HEAPU8.set(payload, sourcePointer);
      const success = module._tco_bcdec_decode_bc7_rgba8(
        sourcePointer,
        payload.byteLength,
        destinationPointer,
        physicalOutputBytes,
        physicalWidth,
        physicalHeight
      );
      if (success !== 1) {
        throw new Error('BCDEC rejected PVR BC7 slice');
      }

      const sliceOffset = slice * logicalSliceBytes;
      for (let row = 0; row < height; row += 1) {
        const sourceOffset = destinationPointer + row * physicalWidth * 4;
        output.set(
          module.HEAPU8.subarray(sourceOffset, sourceOffset + width * 4),
          sliceOffset + row * width * 4
        );
      }
    }
  } finally {
    if (sourcePointer !== 0) module._free(sourcePointer);
    if (destinationPointer !== 0) module._free(destinationPointer);
  }

  return { pixelFormat: 'rgba8', channelType: 'unorm', data: output };
}
