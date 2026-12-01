import { assertWasmAllocation, getBCNModule } from '../wasm/codec-runtime';
import { checkedCeilDiv, checkedMultiply } from '../../core/index';
import type { PVRSignedBCNFormat } from './pvr-signed-bcn-decode';
export {
  convertPVRSignedBCNLevelToRGBA8,
  decodePVRSignedBCNSubresources,
  type PVRSignedBCNDecodedLevel,
  type PVRSignedBCNFormat,
} from './pvr-signed-bcn-decode';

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
