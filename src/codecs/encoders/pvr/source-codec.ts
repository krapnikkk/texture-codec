import type { CertifiedPVRFormat } from './policy';
import type { CompressOptions } from '../../../core/index';
import type { ImageData } from '../../../core/index';
import { PVRColorSpace, PVRProtocol } from '../../../core/index';
import { checkedAdd } from '../../../core/index';
import { compressByFormat } from '../../codecs/codec-service';
import { getTextureFormatDescriptor } from '../../../core/index';
import { getChannelType, getEtcCodecFormat, getPixelFormat, isBcnFormat, isEtcFormat, isPvrtcFormat, isRawFormat } from './policy';
import { padImageData } from '../../../core/index';

export async function encodeLevel(
  imageData: ImageData,
  format: CertifiedPVRFormat,
  colorSpace: PVRColorSpace,
  quality: CompressOptions['quality'] | undefined
): Promise<Uint8Array> {
  const pixelFormat = getPixelFormat(format);
  const channelType = getChannelType(format);
  const expectedPayloadBytes = PVRProtocol.calculateSurfaceByteLength(
    imageData.width,
    imageData.height,
    pixelFormat,
    channelType
  );
  if (isRawFormat(format)) {
    const payload = new Uint8Array(expectedPayloadBytes);
    const payloadView = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    for (let pixel = 0; pixel < imageData.width * imageData.height; pixel += 1) {
      const sourceOffset = pixel * 4;
      if (format === 'A8') {
        payload[pixel] = imageData.data[sourceOffset + 3];
      } else if (format === 'R8') {
        const red = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        const alpha = imageData.data[sourceOffset + 3];
        if (green !== 0 || blue !== 0 || alpha !== 255) {
          throw new Error(
            `PVR R8 encode requires logical G=0, B=0, and opaque alpha at pixel=${pixel}, got ${red}/${green}/${blue}/${alpha}`
          );
        }
        payload[pixel] = red;
      } else if (format === 'RG8') {
        const red = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        const alpha = imageData.data[sourceOffset + 3];
        if (blue !== 0 || alpha !== 255) {
          throw new Error(
            `PVR RG8 encode requires logical B=0 and opaque alpha at pixel=${pixel}, got ${red}/${green}/${blue}/${alpha}`
          );
        }
        payload[pixel * 2] = red;
        payload[pixel * 2 + 1] = green;
      } else if (format === 'L8') {
        const luminance = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        const alpha = imageData.data[sourceOffset + 3];
        if (luminance !== green || luminance !== blue || alpha !== 255) {
          throw new Error(
            `PVR L8 encode requires equal RGB luminance channels and opaque alpha at pixel=${pixel}, got ${luminance}/${green}/${blue}/${alpha}`
          );
        }
        payload[pixel] = luminance;
      } else if (format === 'LA8') {
        const luminance = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        if (luminance !== green || luminance !== blue) {
          throw new Error(
            `PVR LA8 encode requires equal RGB luminance channels at pixel=${pixel}, got ${luminance}/${green}/${blue}`
          );
        }
        const targetOffset = pixel * 2;
        payload[targetOffset] = luminance;
        payload[targetOffset + 1] = imageData.data[sourceOffset + 3];
      } else if (format === 'AL8') {
        const luminance = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        if (luminance !== green || luminance !== blue) {
          throw new Error(
            `PVR AL8 encode requires equal RGB luminance channels at pixel=${pixel}, got ${luminance}/${green}/${blue}`
          );
        }
        const targetOffset = pixel * 2;
        payload[targetOffset] = imageData.data[sourceOffset + 3];
        payload[targetOffset + 1] = luminance;
      } else if (format === 'AL4') {
        const luminance = imageData.data[sourceOffset];
        const green = imageData.data[sourceOffset + 1];
        const blue = imageData.data[sourceOffset + 2];
        if (luminance !== green || luminance !== blue) {
          throw new Error(
            `PVR AL4 encode requires equal RGB luminance channels at pixel=${pixel}, got ${luminance}/${green}/${blue}`
          );
        }
        const alpha4 = Math.round((imageData.data[sourceOffset + 3] * 15) / 255);
        const luminance4 = Math.round((luminance * 15) / 255);
        payload[pixel] = (alpha4 << 4) | luminance4;
      } else if (format === 'RGB8') {
        const targetOffset = pixel * 3;
        payload[targetOffset] = imageData.data[sourceOffset];
        payload[targetOffset + 1] = imageData.data[sourceOffset + 1];
        payload[targetOffset + 2] = imageData.data[sourceOffset + 2];
      } else if (format === 'RGBA8') {
        payload.set(imageData.data.subarray(sourceOffset, sourceOffset + 4), sourceOffset);
      } else if (format === 'BGRA8') {
        payload[sourceOffset] = imageData.data[sourceOffset + 2];
        payload[sourceOffset + 1] = imageData.data[sourceOffset + 1];
        payload[sourceOffset + 2] = imageData.data[sourceOffset];
        payload[sourceOffset + 3] = imageData.data[sourceOffset + 3];
      } else if (format === 'R5G6B5') {
        const red = Math.round((imageData.data[sourceOffset] * 31) / 255);
        const green = Math.round((imageData.data[sourceOffset + 1] * 63) / 255);
        const blue = Math.round((imageData.data[sourceOffset + 2] * 31) / 255);
        payloadView.setUint16(pixel * 2, (red << 11) | (green << 5) | blue, true);
      } else if (format === 'RGBA4') {
        const red = Math.round((imageData.data[sourceOffset] * 15) / 255);
        const green = Math.round((imageData.data[sourceOffset + 1] * 15) / 255);
        const blue = Math.round((imageData.data[sourceOffset + 2] * 15) / 255);
        const alpha = Math.round((imageData.data[sourceOffset + 3] * 15) / 255);
        payloadView.setUint16(
          pixel * 2,
          (red << 12) | (green << 8) | (blue << 4) | alpha,
          true
        );
      } else if (format === 'ARGB4') {
        const alpha = Math.round((imageData.data[sourceOffset + 3] * 15) / 255);
        const red = Math.round((imageData.data[sourceOffset] * 15) / 255);
        const green = Math.round((imageData.data[sourceOffset + 1] * 15) / 255);
        const blue = Math.round((imageData.data[sourceOffset + 2] * 15) / 255);
        payloadView.setUint16(
          pixel * 2,
          (alpha << 12) | (red << 8) | (green << 4) | blue,
          true
        );
      } else if (format === 'R5G5B5A1') {
        const red = Math.round((imageData.data[sourceOffset] * 31) / 255);
        const green = Math.round((imageData.data[sourceOffset + 1] * 31) / 255);
        const blue = Math.round((imageData.data[sourceOffset + 2] * 31) / 255);
        const alpha = Math.round(imageData.data[sourceOffset + 3] / 255);
        payloadView.setUint16(
          pixel * 2,
          (red << 11) | (green << 6) | (blue << 1) | alpha,
          true
        );
      } else {
        const alpha = Math.round(imageData.data[sourceOffset + 3] / 255);
        const red = Math.round((imageData.data[sourceOffset] * 31) / 255);
        const green = Math.round((imageData.data[sourceOffset + 1] * 31) / 255);
        const blue = Math.round((imageData.data[sourceOffset + 2] * 31) / 255);
        payloadView.setUint16(
          pixel * 2,
          (alpha << 15) | (red << 10) | (green << 5) | blue,
          true
        );
      }
    }
    return payload;
  }

  const formatDescriptor = getTextureFormatDescriptor(format);
  const codecFormat = isEtcFormat(format)
    ? getEtcCodecFormat(format, colorSpace)
    : formatDescriptor?.pvr?.codecFormat ?? format;
  const usesFourByFourBlocks = isEtcFormat(format) || isBcnFormat(format);
  const isPvrtcTwoBpp = format === 'PVRTC_2BPP_RGB' || format === 'PVRTC_2BPP_RGBA';
  const expectedPayloadWidth = isPvrtcFormat(format)
    ? Math.max(isPvrtcTwoBpp ? 16 : 8, imageData.width)
    : usesFourByFourBlocks
      ? Math.ceil(imageData.width / 4) * 4
      : imageData.width;
  const expectedPayloadHeight = isPvrtcFormat(format)
    ? Math.max(8, imageData.height)
    : usesFourByFourBlocks
      ? Math.ceil(imageData.height / 4) * 4
      : imageData.height;
  const needsProjectPadding =
    isBcnFormat(format) ||
    (isPvrtcFormat(format) &&
      (imageData.width !== expectedPayloadWidth || imageData.height !== expectedPayloadHeight));
  const codecInput: ImageData = needsProjectPadding
    ? {
      width: expectedPayloadWidth,
      height: expectedPayloadHeight,
      data: padImageData(
        new Uint8Array(imageData.data),
        imageData.width,
        imageData.height,
        expectedPayloadWidth,
        expectedPayloadHeight
      ),
    }
    : imageData;
  const compressionResult = await compressByFormat(codecInput, {
    format: codecFormat,
    quality,
    allow3Color: format === 'BC1' ? false : undefined,
  });
  if (
    compressionResult.width !== expectedPayloadWidth ||
    compressionResult.height !== expectedPayloadHeight
  ) {
    throw new Error(
      `PVR ${format} encoder returned unexpected payload dimensions: expected=${expectedPayloadWidth}x${expectedPayloadHeight}, payload=${compressionResult.width}x${compressionResult.height}`
    );
  }

  if (compressionResult.data.byteLength !== expectedPayloadBytes) {
    throw new Error(
      `PVR ${format} payload size mismatch: expected ${expectedPayloadBytes} bytes, got ${compressionResult.data.byteLength}`
    );
  }
  return compressionResult.data;
}

export function concatenateLevels(levels: readonly Uint8Array[]): Uint8Array {
  let totalByteLength = 0;
  for (const level of levels) {
    totalByteLength = checkedAdd(totalByteLength, level.byteLength, 'PVR mip payload length');
  }
  const output = new Uint8Array(totalByteLength);
  let offset = 0;
  for (const level of levels) {
    output.set(level, offset);
    offset += level.byteLength;
  }
  return output;
}
