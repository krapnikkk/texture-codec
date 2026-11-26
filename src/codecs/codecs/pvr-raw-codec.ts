import {
  PVRChannelType,
  type PVRFormatInfo,
} from '../../core/index';
import type {
  DecodedPixelFormat,
  TextureChannelType,
} from '../../core/index';
import { float16BitsToFloat32 } from '../../core/index';
import { checkedMultiply } from '../../core/index';

interface PVRRawFormatContract {
  channelOrder: string;
  channelTargets: ReadonlyArray<readonly number[]>;
  channelCount: number;
  channelBits: readonly number[];
  channelType: TextureChannelType;
  pixelFormat: DecodedPixelFormat;
  packedUnormBits: 8 | 16 | null;
}

export interface PVRRawDecodedLevel {
  pixelFormat: DecodedPixelFormat;
  channelType: TextureChannelType;
  data: Uint8Array | Uint16Array | Uint32Array | Float32Array;
}

function resolveRawFormatContract(
  formatInfo: PVRFormatInfo,
  channelType: number
): PVRRawFormatContract {
  if (formatInfo.isCompressed || formatInfo.algorithm !== 'RAW') {
    throw new Error(`PVR raw codec cannot process compressed format: ${formatInfo.name}`);
  }

  const channelOrder = formatInfo.channelOrder ?? '';
  const channelTargets = Array.from(channelOrder, (channel) =>
    channel === 'l' ? [0, 1, 2] : ['rgba'.indexOf(channel)]
  );
  if (
    channelOrder.length < 1 ||
    channelOrder.length > 4 ||
    channelTargets.some((targets) => targets.some((target) => target < 0)) ||
    new Set(channelOrder).size !== channelOrder.length ||
    (channelOrder.includes('l') && /[rgb]/.test(channelOrder))
  ) {
    throw new Error(`Unsupported PVR raw channel order: ${channelOrder || 'empty'}`);
  }
  const channelBits = formatInfo.channelBits ?? [];
  if (channelBits.length !== channelOrder.length) {
    throw new Error(`Invalid PVR raw channel bit layout: ${formatInfo.name}`);
  }

  const uniformBits = channelBits.every((value) => value === channelBits[0])
    ? channelBits[0]
    : null;
  if (channelType === PVRChannelType.UBYTE_NORM && uniformBits === 8) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'unorm',
      pixelFormat: 'rgba8',
      packedUnormBits: null,
    };
  }
  const bitsPerPixel = channelBits.reduce((total, value) => total + value, 0);
  if (
    channelType === PVRChannelType.UBYTE_NORM &&
    (bitsPerPixel === 8 || bitsPerPixel === 16) &&
    channelBits.every((value) => value >= 1 && value <= 8)
  ) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'unorm',
      pixelFormat: 'rgba8',
      packedUnormBits: bitsPerPixel,
    };
  }
  if (channelType === PVRChannelType.USHORT_NORM && uniformBits === 16) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'unorm',
      pixelFormat: 'rgba16',
      packedUnormBits: null,
    };
  }
  if (channelType === PVRChannelType.USHORT && uniformBits === 16) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'uint',
      pixelFormat: 'rgba16',
      packedUnormBits: null,
    };
  }
  if (channelType === PVRChannelType.UINT && uniformBits === 32) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'uint',
      pixelFormat: 'rgba32u',
      packedUnormBits: null,
    };
  }
  if (channelType === PVRChannelType.UINT_NORM && uniformBits === 32) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'unorm',
      pixelFormat: 'rgba32u',
      packedUnormBits: null,
    };
  }
  if (channelType === PVRChannelType.FLOAT && (uniformBits === 16 || uniformBits === 32)) {
    return {
      channelOrder,
      channelTargets,
      channelCount: channelOrder.length,
      channelBits,
      channelType: 'float',
      pixelFormat: 'rgba32f',
      packedUnormBits: null,
    };
  }

  throw new Error(
    `Unsupported PVR raw channel semantics: format=${formatInfo.name}, channelType=${channelType}`
  );
}

export function assertPVRRawFormatSupported(
  formatInfo: PVRFormatInfo,
  channelType: number
): void {
  resolveRawFormatContract(formatInfo, channelType);
}

export function decodePVRRawSubresources(
  payloads: readonly Uint8Array[],
  width: number,
  height: number,
  formatInfo: PVRFormatInfo,
  channelType: number
): PVRRawDecodedLevel {
  const contract = resolveRawFormatContract(formatInfo, channelType);
  const texelsPerSlice = checkedMultiply(width, height, 'PVR raw slice texel count');
  const texelCount = checkedMultiply(
    texelsPerSlice,
    payloads.length,
    'PVR raw level texel count'
  );
  const sourceBytesPerTexel = formatInfo.bytesPerBlock;
  const expectedSliceBytes = checkedMultiply(
    texelsPerSlice,
    sourceBytesPerTexel,
    'PVR raw slice byte length'
  );
  for (const payload of payloads) {
    if (payload.byteLength !== expectedSliceBytes) {
      throw new Error(
        `PVR raw slice size mismatch: expected ${expectedSliceBytes} bytes, got ${payload.byteLength}`
      );
    }
  }

  if (contract.pixelFormat === 'rgba8') {
    const output = new Uint8Array(checkedMultiply(texelCount, 4, 'PVR RGBA8 sample count'));
    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      const view = contract.packedUnormBits
        ? new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
        : null;
      for (let texel = 0; texel < texelsPerSlice; texel += 1) {
        const outputOffset = (slice * texelsPerSlice + texel) * 4;
        output[outputOffset + 3] = 255;
        if (view) {
          const packedUnormBits = contract.packedUnormBits;
          if (packedUnormBits === null) {
            throw new Error(`Invalid PVR packed UNORM contract: ${formatInfo.name}`);
          }
          const packed =
            packedUnormBits === 8
              ? view.getUint8(texel)
              : view.getUint16(texel * Uint16Array.BYTES_PER_ELEMENT, true);
          let remainingBits = packedUnormBits;
          for (let channel = 0; channel < contract.channelCount; channel += 1) {
            const bits = contract.channelBits[channel];
            remainingBits -= bits;
            const maxValue = (1 << bits) - 1;
            const sample = (packed >> remainingBits) & maxValue;
            const outputSample = Math.min(255, Math.floor((sample * 256) / maxValue));
            for (const target of contract.channelTargets[channel]) {
              output[outputOffset + target] = outputSample;
            }
          }
        } else {
          const inputOffset = texel * contract.channelCount;
          for (let channel = 0; channel < contract.channelCount; channel += 1) {
            for (const target of contract.channelTargets[channel]) {
              output[outputOffset + target] = payload[inputOffset + channel];
            }
          }
        }
      }
    }
    return { pixelFormat: contract.pixelFormat, channelType: contract.channelType, data: output };
  }

  if (contract.pixelFormat === 'rgba16') {
    const output = new Uint16Array(checkedMultiply(texelCount, 4, 'PVR RGBA16 sample count'));
    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
      for (let texel = 0; texel < texelsPerSlice; texel += 1) {
        const outputOffset = (slice * texelsPerSlice + texel) * 4;
        const inputOffset = texel * contract.channelCount * Uint16Array.BYTES_PER_ELEMENT;
        output[outputOffset + 3] = 0xffff;
        for (let channel = 0; channel < contract.channelCount; channel += 1) {
          const outputSample = view.getUint16(
            inputOffset + channel * Uint16Array.BYTES_PER_ELEMENT,
            true
          );
          for (const target of contract.channelTargets[channel]) {
            output[outputOffset + target] = outputSample;
          }
        }
      }
    }
    return { pixelFormat: contract.pixelFormat, channelType: contract.channelType, data: output };
  }

  if (contract.pixelFormat === 'rgba32u') {
    const output = new Uint32Array(checkedMultiply(texelCount, 4, 'PVR RGBA32U sample count'));
    for (let slice = 0; slice < payloads.length; slice += 1) {
      const payload = payloads[slice];
      const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
      for (let texel = 0; texel < texelsPerSlice; texel += 1) {
        const outputOffset = (slice * texelsPerSlice + texel) * 4;
        const inputOffset = texel * contract.channelCount * Uint32Array.BYTES_PER_ELEMENT;
        output[outputOffset + 3] = 0xffffffff;
        for (let channel = 0; channel < contract.channelCount; channel += 1) {
          const outputSample = view.getUint32(
            inputOffset + channel * Uint32Array.BYTES_PER_ELEMENT,
            true
          );
          for (const target of contract.channelTargets[channel]) {
            output[outputOffset + target] = outputSample;
          }
        }
      }
    }
    return { pixelFormat: contract.pixelFormat, channelType: contract.channelType, data: output };
  }

  const output = new Float32Array(checkedMultiply(texelCount, 4, 'PVR RGBA32F sample count'));
  const sourceBytesPerChannel = contract.channelBits[0] / 8;
  for (let slice = 0; slice < payloads.length; slice += 1) {
    const payload = payloads[slice];
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    for (let texel = 0; texel < texelsPerSlice; texel += 1) {
      const outputOffset = (slice * texelsPerSlice + texel) * 4;
      const inputOffset = texel * contract.channelCount * sourceBytesPerChannel;
      output[outputOffset + 3] = 1;
      for (let channel = 0; channel < contract.channelCount; channel += 1) {
        const sampleOffset = inputOffset + channel * sourceBytesPerChannel;
        const value =
          contract.channelBits[0] === 16
            ? float16BitsToFloat32(view.getUint16(sampleOffset, true))
            : view.getFloat32(sampleOffset, true);
        if (!Number.isFinite(value)) {
          throw new Error(
            `PVR float payload contains a non-finite sample at slice=${slice}, texel=${texel}, channel=${channel}`
          );
        }
        for (const target of contract.channelTargets[channel]) {
          output[outputOffset + target] = value;
        }
      }
    }
  }
  return { pixelFormat: contract.pixelFormat, channelType: contract.channelType, data: output };
}

export function convertPVRRawLevelToRGBA8(level: PVRRawDecodedLevel): Uint8Array {
  if (level.data instanceof Uint8Array) {
    return level.data;
  }

  const output = new Uint8Array(level.data.length);
  if (level.data instanceof Uint16Array) {
    for (let index = 0; index < level.data.length; index += 1) {
      output[index] =
        level.channelType === 'uint'
          ? level.data[index] >>> 8
          : Math.round(level.data[index] / 257);
    }
    return output;
  }

  if (level.data instanceof Uint32Array) {
    for (let index = 0; index < level.data.length; index += 1) {
      output[index] =
        level.channelType === 'uint'
          ? level.data[index] >>> 24
          : Number(
              (BigInt(level.data[index]) * 255n + 0x7fffffffn) /
                0xffffffffn
            );
    }
    return output;
  }

  for (let index = 0; index < level.data.length; index += 1) {
    output[index] = Math.round(Math.max(0, Math.min(1, level.data[index])) * 255);
  }
  return output;
}
