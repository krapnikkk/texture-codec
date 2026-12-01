import { getETCModule, withWasmBuffers } from '../wasm/codec-runtime';
import { ETC_WASM_FORMAT } from '../wasm/local-wasm-loader';
import {
  assertTextureDimensions,
  checkedCeilDiv,
  checkedMultiply,
} from '../../core/index';
import type { PVRSignedEACFormat } from './pvr-signed-eac-decode';
export {
  convertPVRSignedEACLevelToRGBA8,
  decodePVRSignedEACSubresources,
  type PVRSignedEACDecodedLevel,
  type PVRSignedEACFormat,
} from './pvr-signed-eac-decode';

const SIGNED_EAC_ENCODE_EFFORT = 0;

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
