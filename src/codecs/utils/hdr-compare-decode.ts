import { decodePVRBC6HUfloatSubresources } from '../codecs/pvr-bc6h-codec';
import { DDSFourCC, DDSProtocol, DXGIFormat } from '../../core/index';
import type { TextureContainer } from '../texture-codec-facade';
import { getKTXModule, type KTXModule } from '../wasm/codec-runtime';
import { unpackFloat16RgbaBytesToFloat32 } from '../../core/index';

export interface DecodedHdrFloatPixels {
  width: number;
  height: number;
  data: Float32Array;
}

function enumValue(value: number | { value: number } | undefined): number {
  if (typeof value === 'number') {
    return value;
  }
  return value?.value ?? -1;
}

function isVkFormat(
  module: KTXModule,
  vkFormat: number | { value: number } | undefined,
  key: keyof KTXModule['VkFormat']
): boolean {
  const expected = module.VkFormat[key];
  return expected !== undefined && enumValue(vkFormat) === enumValue(expected);
}

/**
 * Decodes an HDR container output (DDS BC6H, KTX2 BC6H, KTX2 RGBA16F, or KTX2 RGBA32F)
 * directly to linear RGBA32F floats for faithful HDR quality measurement and tone mapping.
 */
export async function decodeHdrComparePixels(
  container: TextureContainer,
  fileData: Uint8Array
): Promise<DecodedHdrFloatPixels> {
  if (container === 'dds') {
    const header = DDSProtocol.parseHeader(fileData);
    const dx10 = DDSProtocol.parseDX10Header(fileData);
    if (
      header.pixelFormat.fourCC !== DDSFourCC.DX10 ||
      !dx10 ||
      dx10.dxgiFormat !== DXGIFormat.BC6H_UF16
    ) {
      throw new Error('DDS HDR float comparison currently supports only DX10 BC6H_UF16 outputs');
    }
    const baseSize = DDSProtocol.calculateCompressedSize(header.width, header.height, 'BC6H', 1);
    const compressed = DDSProtocol.extractCompressedData(fileData).subarray(0, baseSize);
    const decoded = await decodePVRBC6HUfloatSubresources([compressed], header.width, header.height);
    return {
      width: header.width,
      height: header.height,
      data: decoded.data,
    };
  }

  if (container === 'ktx2') {
    const module = await getKTXModule();
    const texture = new module.texture(fileData);
    try {
      const width = Number(texture.baseWidth ?? 0);
      const height = Number(texture.baseHeight ?? 0);
      if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
        throw new Error('KTX2 HDR compare decode returned invalid texture dimensions');
      }
      const vkFormat = texture.vkFormat as number | { value: number } | undefined;
      const level0 = texture.getImage(0, 0, 0);
      if (!level0 || level0.length === 0) {
        throw new Error('KTX2 HDR compare decode returned empty level 0 payload');
      }
      const bytes = new Uint8Array(level0);

      if (isVkFormat(module, vkFormat, 'BC6H_UFLOAT_BLOCK')) {
        const decoded = await decodePVRBC6HUfloatSubresources([bytes], width, height);
        return { width, height, data: decoded.data };
      }

      if (isVkFormat(module, vkFormat, 'R16G16B16A16_SFLOAT')) {
        return {
          width,
          height,
          data: unpackFloat16RgbaBytesToFloat32(bytes, width, height),
        };
      }

      if (isVkFormat(module, vkFormat, 'R32G32B32A32_SFLOAT')) {
        const expectedBytes = width * height * 4 * Float32Array.BYTES_PER_ELEMENT;
        if (bytes.byteLength !== expectedBytes) {
          throw new Error(
            `KTX2 RGBA32F payload size mismatch: expected ${expectedBytes}, got ${bytes.byteLength}`
          );
        }
        const aligned = bytes.slice();
        return {
          width,
          height,
          data: new Float32Array(aligned.buffer),
        };
      }

      throw new Error(
        `KTX2 HDR float comparison does not support vkFormat=${enumValue(vkFormat)}`
      );
    } finally {
      texture.delete();
    }
  }

  throw new Error(`HDR float comparison is not supported for container: ${container}`);
}
