import {
  assertWasmAllocation,
  getBCDECModule,
  getBCNModule,
} from '../wasm/codec-runtime';
import { checkedCeilDiv, checkedMultiply } from '../../core/index';

export type PVRSignedBCNFormat = 'BC4_SIGNED' | 'BC5_SIGNED';

export interface PVRSignedBCNDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'snorm';
  data: Float32Array;
}

/**
 * rgbcx exposes unsigned BC4/BC5 encoders. UNORM and SNORM use the same
 * selector layout; biasing signed samples by 128 preserves their ordering and
 * interpolation domain. After rgbcx selects endpoints and indices, converting
 * each channel's two endpoint bytes back to signed two's-complement produces
 * standard BC4/BC5 SNORM blocks while retaining rgbcx's endpoint search.
 */
async function encodePVRSignedBCNLevel(
  data: Float32Array,
  width: number,
  height: number,
  format: PVRSignedBCNFormat
): Promise<Uint8Array> {
  const texelCount = checkedMultiply(width, height, `PVR ${format} texel count`);
  const expectedFloatCount = checkedMultiply(
    texelCount,
    4,
    `PVR ${format} RGBA sample count`
  );
  if (data.length !== expectedFloatCount) {
    throw new Error(
      `PVR ${format} encode expected ${expectedFloatCount} rgba32f samples, got ${data.length}`
    );
  }

  const blocksWide = checkedCeilDiv(width, 4, `PVR ${format} block columns`);
  const blocksHigh = checkedCeilDiv(height, 4, `PVR ${format} block rows`);
  const physicalWidth = checkedMultiply(blocksWide, 4, `PVR ${format} physical width`);
  const physicalHeight = checkedMultiply(blocksHigh, 4, `PVR ${format} physical height`);
  const physicalTexelCount = checkedMultiply(
    physicalWidth,
    physicalHeight,
    `PVR ${format} physical texel count`
  );
  const biasedRgba = new Uint8Array(
    checkedMultiply(physicalTexelCount, 4, `PVR ${format} physical RGBA byte count`)
  );
  for (let y = 0; y < physicalHeight; y += 1) {
    const sourceY = Math.min(y, height - 1);
    for (let x = 0; x < physicalWidth; x += 1) {
      const sourceX = Math.min(x, width - 1);
      const texel = sourceY * width + sourceX;
      const sourceOffset = texel * 4;
      const targetOffset = (y * physicalWidth + x) * 4;
      const red = data[sourceOffset];
      if (!Number.isFinite(red) || red < -1 || red > 1) {
        throw new Error(
          `PVR ${format} encode requires finite R samples in [-1, 1], got ${red} at texel ${texel}`
        );
      }
      const biasedRed = Math.round(red * 127) + 128;
      // The frozen batch wrapper converts RGB to grayscale before calling
      // rgbcx::encode_bc4, so replicate R exactly across all color channels.
      biasedRgba[targetOffset] = biasedRed;
      biasedRgba[targetOffset + 1] = biasedRed;
      biasedRgba[targetOffset + 2] = biasedRed;
      biasedRgba[targetOffset + 3] = 255;

      if (format !== 'BC5_SIGNED') continue;
      const green = data[sourceOffset + 1];
      if (!Number.isFinite(green) || green < -1 || green > 1) {
        throw new Error(
          `PVR ${format} encode requires finite G samples in [-1, 1], got ${green} at texel ${texel}`
        );
      }
      biasedRgba[targetOffset + 1] = Math.round(green * 127) + 128;
    }
  }

  const blockCount = checkedMultiply(
    blocksWide,
    blocksHigh,
    `PVR ${format} block count`
  );
  const bytesPerBlock = format === 'BC4_SIGNED' ? 8 : 16;
  const outputByteLength = checkedMultiply(
    blockCount,
    bytesPerBlock,
    `PVR ${format} payload byte length`
  );
  const module = await getBCNModule();
  // rgbcx requires init() before every encoder family, including BC4/BC5. This
  // keeps signed BCn valid even when it is the first operation in a Worker.
  module._init(module._get_bc1_ideal_mode());
  let sourcePointer = 0;
  let destinationPointer = 0;

  try {
    sourcePointer = module._malloc(biasedRgba.byteLength);
    assertWasmAllocation(sourcePointer, biasedRgba.byteLength, `${format} source`);
    destinationPointer = module._malloc(outputByteLength);
    assertWasmAllocation(destinationPointer, outputByteLength, `${format} output`);
    module.HEAPU8.set(biasedRgba, sourcePointer);
    if (format === 'BC4_SIGNED') {
      module._encode_bc4_image(
        destinationPointer,
        sourcePointer,
        physicalWidth,
        physicalHeight,
        0
      );
    } else {
      module._encode_bc5_image(
        destinationPointer,
        sourcePointer,
        physicalWidth,
        physicalHeight,
        0,
        1
      );
    }

    const output = new Uint8Array(outputByteLength);
    output.set(
      module.HEAPU8.subarray(destinationPointer, destinationPointer + outputByteLength)
    );
    for (let blockOffset = 0; blockOffset < output.length; blockOffset += bytesPerBlock) {
      output[blockOffset] = (output[blockOffset] - 128) & 0xff;
      output[blockOffset + 1] = (output[blockOffset + 1] - 128) & 0xff;
      if (format === 'BC5_SIGNED') {
        output[blockOffset + 8] = (output[blockOffset + 8] - 128) & 0xff;
        output[blockOffset + 9] = (output[blockOffset + 9] - 128) & 0xff;
      }
    }
    return output;
  } finally {
    if (sourcePointer !== 0) module._free(sourcePointer);
    if (destinationPointer !== 0) module._free(destinationPointer);
  }
}

export function encodePVRSignedBC4Level(
  data: Float32Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  return encodePVRSignedBCNLevel(data, width, height, 'BC4_SIGNED');
}

export function encodePVRSignedBC5Level(
  data: Float32Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  return encodePVRSignedBCNLevel(data, width, height, 'BC5_SIGNED');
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
