import { getETCDecoderModule, getETCModule, withWasmBuffers } from '../wasm/codec-runtime';
import { ETC_WASM_FORMAT } from '../wasm/local-wasm-loader';
import {
  assertTextureDimensions,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';

export type PVRSignedEACFormat = 'ETC2_R11_SIGNED' | 'ETC2_RG11_SIGNED';

export interface PVRSignedEACDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'snorm';
  data: Float32Array;
}

const SIGNED_EAC_ENCODE_EFFORT = 0;

function snormToUnorm8(value: number): number {
  return Math.round((Math.max(-1, Math.min(1, value)) * 0.5 + 0.5) * 255);
}

async function encodePVRSignedEACLevel(
  data: Float32Array,
  width: number,
  height: number,
  format: PVRSignedEACFormat
): Promise<Uint8Array> {
  const channelCount = format === 'ETC2_R11_SIGNED' ? 1 : 2;
  const formatId =
    channelCount === 1
      ? ETC_WASM_FORMAT.ETC2_R11_SIGNED
      : ETC_WASM_FORMAT.ETC2_RG11_SIGNED;

  if (!(data instanceof Float32Array)) {
    throw new Error(`PVR ${format} encode requires Float32Array RGBA input`);
  }

  const { texels } = assertTextureDimensions(
    width,
    height,
    1,
    Float32Array.BYTES_PER_ELEMENT * 4,
    `PVR ${format} source`
  );
  const expectedSamples = checkedMultiply(
    texels,
    4,
    `PVR ${format} source sample count`
  );
  if (data.length !== expectedSamples) {
    throw new Error(
      `PVR ${format} source size mismatch: expected ${expectedSamples} samples, got ${data.length}`
    );
  }

  const blocksWide = checkedCeilDiv(width, 4, 'PVR signed EAC block columns');
  const blocksHigh = checkedCeilDiv(height, 4, 'PVR signed EAC block rows');
  const physicalWidth = checkedMultiply(blocksWide, 4, 'PVR signed EAC physical width');
  const physicalHeight = checkedMultiply(blocksHigh, 4, 'PVR signed EAC physical height');
  const physicalTexels = checkedMultiply(
    physicalWidth,
    physicalHeight,
    'PVR signed EAC physical texel count'
  );
  const physicalFloats = checkedMultiply(
    physicalTexels,
    4,
    'PVR signed EAC physical float count'
  );
  const padded = new Float32Array(physicalFloats);

  for (let y = 0; y < physicalHeight; y += 1) {
    const sourceY = Math.min(y, height - 1);
    for (let x = 0; x < physicalWidth; x += 1) {
      const sourceX = Math.min(x, width - 1);
      const texel = sourceY * width + sourceX;
      const physicalTexel = y * physicalWidth + x;
      for (let channel = 0; channel < channelCount; channel += 1) {
        const channelName = channel === 0 ? 'R' : 'G';
        const value = data[texel * 4 + channel];
        if (!Number.isFinite(value)) {
          throw new Error(
            `PVR ${format} source contains a non-finite ${channelName} sample at texel=${texel}`
          );
        }
        if (value < -1 || value > 1) {
          throw new Error(
            `PVR ${format} source ${channelName} sample must be within -1..1 at texel=${texel}: ${value}`
          );
        }
        padded[physicalTexel * 4 + channel] = value;
      }
      padded[physicalTexel * 4 + 3] = 1;
    }
  }

  const expectedBytes = checkedMultiply(
    checkedMultiply(blocksWide, blocksHigh, 'PVR signed EAC block count'),
    channelCount * 8,
    'PVR signed EAC payload bytes'
  );
  const module = await getETCModule();

  return withWasmBuffers(
    module,
    [
      { byteLength: padded.byteLength, label: `PVR ${format} encode source` },
      { byteLength: expectedBytes, label: `PVR ${format} encode payload` },
    ],
    ([srcPtr, dstPtr]) => {
      module.HEAPF32.set(padded, srcPtr / Float32Array.BYTES_PER_ELEMENT);
      const status = module._tco_etc_encode_rgba32f(
        srcPtr,
        padded.length,
        physicalWidth,
        physicalHeight,
        formatId,
        SIGNED_EAC_ENCODE_EFFORT,
        dstPtr,
        expectedBytes
      );
      if (status !== 1) {
        throw new Error(`PVR ${format} WASM encoder failed for ${width}x${height}`);
      }
      return module.HEAPU8.slice(dstPtr, dstPtr + expectedBytes);
    }
  );
}

export function encodePVRSignedEACR11Level(
  data: Float32Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  return encodePVRSignedEACLevel(data, width, height, 'ETC2_R11_SIGNED');
}

export function encodePVRSignedEACRG11Level(
  data: Float32Array,
  width: number,
  height: number
): Promise<Uint8Array> {
  return encodePVRSignedEACLevel(data, width, height, 'ETC2_RG11_SIGNED');
}

export async function decodePVRSignedEACSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  format: PVRSignedEACFormat
): Promise<PVRSignedEACDecodedLevel> {
  const channelCount = format === 'ETC2_R11_SIGNED' ? 1 : 2;
  const blocksWide = checkedCeilDiv(width, 4, 'PVR signed EAC block columns');
  const blocksHigh = checkedCeilDiv(height, 4, 'PVR signed EAC block rows');
  const texelsPerSlice = checkedMultiply(width, height, 'PVR signed EAC slice texel count');
  const floatsPerSlice = checkedMultiply(texelsPerSlice, 4, 'PVR signed EAC slice float count');
  const bytesPerBlock = channelCount * 8;
  const expectedSliceBytes = checkedMultiply(
    checkedMultiply(blocksWide, blocksHigh, 'PVR signed EAC block count'),
    bytesPerBlock,
    'PVR signed EAC slice byte length'
  );
  const output = new Float32Array(
    checkedMultiply(
      checkedMultiply(texelsPerSlice, payloads.length, 'PVR signed EAC texel count'),
      4,
      'PVR signed EAC RGBA sample count'
    )
  );
  const module = await getETCDecoderModule();

  if (payloads.length === 0) {
    return { pixelFormat: 'rgba32f', channelType: 'snorm', data: output };
  }

  withWasmBuffers(
    module,
    [
      { byteLength: expectedSliceBytes, label: `PVR ${format} decode source` },
      {
        byteLength: floatsPerSlice * Float32Array.BYTES_PER_ELEMENT,
        label: `PVR ${format} decode output`,
      },
    ],
    ([srcPtr, dstPtr]) => {
      const dstFloatOffset = dstPtr / Float32Array.BYTES_PER_ELEMENT;
      for (let slice = 0; slice < payloads.length; slice += 1) {
        const payload = payloads[slice];
        if (payload.byteLength !== expectedSliceBytes) {
          throw new Error(
            `PVR ${format} slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
          );
        }
        module.HEAPU8.set(payload, srcPtr);
        const status = module._tco_etc_decode_eac_snorm_rgba32f(
          srcPtr,
          expectedSliceBytes,
          width,
          height,
          channelCount,
          dstPtr,
          floatsPerSlice
        );
        if (status !== 1) {
          throw new Error(
            `PVR ${format} WASM decoder failed for ${width}x${height} slice ${slice}`
          );
        }
        output.set(
          module.HEAPF32.subarray(dstFloatOffset, dstFloatOffset + floatsPerSlice),
          slice * floatsPerSlice
        );
      }
    }
  );

  return { pixelFormat: 'rgba32f', channelType: 'snorm', data: output };
}

export function convertPVRSignedEACLevelToRGBA8(
  level: PVRSignedEACDecodedLevel,
  format: PVRSignedEACFormat
): Uint8Array {
  const output = new Uint8Array(level.data.length);
  for (let offset = 0; offset < level.data.length; offset += 4) {
    const red = snormToUnorm8(level.data[offset]);
    output[offset] = red;
    output[offset + 1] =
      format === 'ETC2_R11_SIGNED' ? red : snormToUnorm8(level.data[offset + 1]);
    output[offset + 2] = 0;
    output[offset + 3] = 255;
  }
  return output;
}
