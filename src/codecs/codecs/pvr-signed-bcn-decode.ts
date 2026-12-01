import { assertWasmAllocation, getBCDECModule } from '../wasm/codec-runtime';
import { checkedCeilDiv, checkedMultiply } from '../../core/index';

export type PVRSignedBCNFormat = 'BC4_SIGNED' | 'BC5_SIGNED';

export interface PVRSignedBCNDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'snorm';
  data: Float32Array;
}

function snormToUnorm8(value: number): number {
  return Math.round((Math.max(-1, Math.min(1, value)) * 0.5 + 0.5) * 255);
}

export async function decodePVRSignedBCNSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  format: PVRSignedBCNFormat
): Promise<PVRSignedBCNDecodedLevel> {
  const channelCount = format === 'BC4_SIGNED' ? 1 : 2;
  const blocksWide = checkedCeilDiv(width, 4, 'PVR signed BCn block columns');
  const blocksHigh = checkedCeilDiv(height, 4, 'PVR signed BCn block rows');
  const physicalWidth = checkedMultiply(blocksWide, 4, 'PVR signed BCn physical width');
  const physicalHeight = checkedMultiply(blocksHigh, 4, 'PVR signed BCn physical height');
  const texelsPerSlice = checkedMultiply(width, height, 'PVR signed BCn slice texel count');
  const blocksPerSlice = checkedMultiply(
    blocksWide,
    blocksHigh,
    'PVR signed BCn block count'
  );
  const expectedSliceBytes = checkedMultiply(
    blocksPerSlice,
    channelCount * 8,
    'PVR signed BCn slice byte length'
  );
  const floatsPerSlice = checkedMultiply(
    texelsPerSlice,
    4,
    'PVR signed BCn RGBA sample count'
  );
  const physicalTexelsPerSlice = checkedMultiply(
    physicalWidth,
    physicalHeight,
    'PVR signed BCn physical texel count'
  );
  const physicalFloatsPerSlice = checkedMultiply(
    physicalTexelsPerSlice,
    4,
    'PVR signed BCn physical RGBA sample count'
  );
  const output = new Float32Array(
    checkedMultiply(floatsPerSlice, payloads.length, 'PVR signed BCn output sample count')
  );
  const outputBytes = checkedMultiply(
    physicalFloatsPerSlice,
    Float32Array.BYTES_PER_ELEMENT,
    'PVR signed BCn output byte length'
  );
  const module = await getBCDECModule();
  let sourcePointer = 0;
  let destinationPointer = 0;

  try {
    sourcePointer = module._malloc(expectedSliceBytes);
    assertWasmAllocation(sourcePointer, expectedSliceBytes, 'BCDEC signed BCn source');
    destinationPointer = module._malloc(outputBytes);
    assertWasmAllocation(destinationPointer, outputBytes, 'BCDEC signed BCn output');

    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      if (payload.byteLength !== expectedSliceBytes) {
        throw new Error(
          `PVR ${format} slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
        );
      }
      module.HEAPU8.set(payload, sourcePointer);
      const success = module._tco_bcdec_decode_snorm_rgba32f(
        sourcePointer,
        payload.byteLength,
        destinationPointer,
        physicalFloatsPerSlice,
        physicalWidth,
        physicalHeight,
        channelCount
      );
      if (success !== 1) {
        throw new Error(`BCDEC rejected PVR ${format} slice`);
      }
      const sourceFloatOffset = destinationPointer / Float32Array.BYTES_PER_ELEMENT;
      const sliceOffset = slice * floatsPerSlice;
      for (let row = 0; row < height; row += 1) {
        const sourceOffset = sourceFloatOffset + row * physicalWidth * 4;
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

  return { pixelFormat: 'rgba32f', channelType: 'snorm', data: output };
}

export function convertPVRSignedBCNLevelToRGBA8(
  level: PVRSignedBCNDecodedLevel,
  format: PVRSignedBCNFormat
): Uint8Array {
  const output = new Uint8Array(level.data.length);
  for (let offset = 0; offset < level.data.length; offset += 4) {
    const red = snormToUnorm8(level.data[offset]);
    output[offset] = red;
    output[offset + 1] =
      format === 'BC4_SIGNED' ? red : snormToUnorm8(level.data[offset + 1]);
    output[offset + 2] = format === 'BC4_SIGNED' ? red : 0;
    output[offset + 3] = 255;
  }
  return output;
}
