import { getETCDecoderModule, withWasmBuffers } from '../wasm/codec-runtime';
import { checkedCeilDiv, checkedMultiply } from '../../core/index';

export type PVRSignedEACFormat = 'ETC2_R11_SIGNED' | 'ETC2_RG11_SIGNED';

export interface PVRSignedEACDecodedLevel {
  pixelFormat: 'rgba32f';
  channelType: 'snorm';
  data: Float32Array;
}

function snormToUnorm8(value: number): number {
  return Math.round((Math.max(-1, Math.min(1, value)) * 0.5 + 0.5) * 255);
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
