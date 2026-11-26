import { PVRPixelFormat, type PVRTextureLayout } from '../../core/index';
import { getPVRCoreModule, withWasmBuffers } from '../wasm/codec-runtime';
import { assertTextureFileSize } from '../../core/index';

const PVR_CORE_HEADER_FIELD_COUNT = 15;

const PVRCoreHeaderField = Object.freeze({
  SourceVersion: 0,
  Flags: 1,
  PixelFormatLow: 2,
  PixelFormatHigh: 3,
  ColorSpace: 4,
  ChannelType: 5,
  Width: 6,
  Height: 7,
  Depth: 8,
  SurfaceCount: 9,
  FaceCount: 10,
  MipLevelCount: 11,
  PlaneCount: 12,
  MetadataByteLength: 13,
  TextureDataByteLength: 14,
});

export interface OfficialPVRHeader {
  sourceVersion: number;
  flags: number;
  pixelFormat: bigint;
  colorSpace: number;
  channelType: number;
  width: number;
  height: number;
  depth: number;
  surfaceCount: number;
  faceCount: number;
  mipLevelCount: number;
  planeCount: number;
  metadataByteLength: number;
  textureDataByteLength: number;
}

function readOfficialHeader(fields: Uint32Array): OfficialPVRHeader {
  return {
    sourceVersion: fields[PVRCoreHeaderField.SourceVersion],
    flags: fields[PVRCoreHeaderField.Flags],
    pixelFormat:
      BigInt(fields[PVRCoreHeaderField.PixelFormatLow]) |
      (BigInt(fields[PVRCoreHeaderField.PixelFormatHigh]) << 32n),
    colorSpace: fields[PVRCoreHeaderField.ColorSpace],
    channelType: fields[PVRCoreHeaderField.ChannelType],
    width: fields[PVRCoreHeaderField.Width],
    height: fields[PVRCoreHeaderField.Height],
    depth: fields[PVRCoreHeaderField.Depth],
    surfaceCount: fields[PVRCoreHeaderField.SurfaceCount],
    faceCount: fields[PVRCoreHeaderField.FaceCount],
    mipLevelCount: fields[PVRCoreHeaderField.MipLevelCount],
    planeCount: fields[PVRCoreHeaderField.PlaneCount],
    metadataByteLength: fields[PVRCoreHeaderField.MetadataByteLength],
    textureDataByteLength: fields[PVRCoreHeaderField.TextureDataByteLength],
  };
}

export async function inspectPVRHeaderWithOfficialCore(
  fileData: Uint8Array
): Promise<OfficialPVRHeader> {
  assertTextureFileSize(fileData, 'PVR file');
  const module = await getPVRCoreModule();
  const fieldCount = module._tco_pvr_header_field_count();
  if (fieldCount !== PVR_CORE_HEADER_FIELD_COUNT) {
    throw new Error(
      `[PVRCore] header contract mismatch: expected ${PVR_CORE_HEADER_FIELD_COUNT} fields, got ${fieldCount}`
    );
  }

  return withWasmBuffers(
    module,
    [
      { byteLength: fileData.byteLength, label: 'PVRCore input' },
      {
        byteLength: fieldCount * Uint32Array.BYTES_PER_ELEMENT,
        label: 'PVRCore header output',
      },
    ],
    ([inputPointer, outputPointer]) => {
      module.HEAPU8.set(fileData, inputPointer);
      const status = module._tco_pvr_inspect_header(
        inputPointer,
        fileData.byteLength,
        outputPointer,
        fieldCount
      );
      if (status !== 0) {
        const errorPointer = module._tco_pvr_last_error();
        const detail = errorPointer === 0 ? `status ${status}` : module.UTF8ToString(errorPointer);
        throw new Error(`[PVRCore] official header inspection failed: ${detail}`);
      }

      const start = outputPointer / Uint32Array.BYTES_PER_ELEMENT;
      return readOfficialHeader(module.HEAPU32.slice(start, start + fieldCount));
    }
  );
}

const UINT32_RANGE = 2 ** 32;

/**
 * Native_SDK R26.1 `TextureHeader::getDataSize()` pads each block dimension
 * with `size + ((-1 * size) % block)` in uint32 arithmetic. That reaches a
 * block multiple only when 2^32 is divisible by the block size, so 5-, 6-,
 * 10-, and 12-texel ASTC footprints can lose a block row or column, and the
 * official reader can then no longer hold the payload. Returns true when the
 * SDK's block counts match `ceil(size / block)` on every mip level.
 */
export function officialCoreSizesBlockPayloadExactly(
  width: number,
  height: number,
  depth: number,
  mipmapCount: number,
  block: { width: number; height: number; depth: number }
): boolean {
  const sdkBlockCount = (size: number, blockSize: number) =>
    Math.floor((size + ((UINT32_RANGE - size) % blockSize)) / blockSize);
  for (let level = 0; level < mipmapCount; level += 1) {
    for (const [size, blockSize] of [
      [width, block.width],
      [height, block.height],
      [depth, block.depth],
    ]) {
      const levelSize = Math.max(1, Math.floor(size / 2 ** level));
      if (sdkBlockCount(levelSize, blockSize) !== Math.ceil(levelSize / blockSize)) {
        return false;
      }
    }
  }
  return true;
}

export async function rewritePVRWithOfficialCore(fileData: Uint8Array): Promise<Uint8Array> {
  assertTextureFileSize(fileData, 'PVR file');
  const module = await getPVRCoreModule();
  return withWasmBuffers(
    module,
    [
      { byteLength: fileData.byteLength, label: 'PVRCore writer input' },
      { byteLength: fileData.byteLength, label: 'PVRCore writer output' },
    ],
    ([inputPointer, outputPointer]) => {
      module.HEAPU8.set(fileData, inputPointer);
      const status = module._tco_pvr_rewrite(
        inputPointer,
        fileData.byteLength,
        outputPointer,
        fileData.byteLength
      );
      if (status !== 0) {
        const errorPointer = module._tco_pvr_last_error();
        const detail = errorPointer === 0 ? `status ${status}` : module.UTF8ToString(errorPointer);
        throw new Error(`[PVRCore] official writer failed: ${detail}`);
      }
      return module.HEAPU8.slice(outputPointer, outputPointer + fileData.byteLength);
    }
  );
}

export async function assertPVRLayoutMatchesOfficialCore(
  fileData: Uint8Array,
  layout: PVRTextureLayout
): Promise<void> {
  const official = await inspectPVRHeaderWithOfficialCore(fileData);
  const local = layout.header;
  // Native_SDK's legacy converter maps every PVR v2 GL_PVRTC2/4 header to the
  // corresponding RGBA v3 enum. The project parser restores the RGB distinction
  // only after validating that both the legacy alpha flag and alpha mask are absent.
  const certifiedLegacyPvrtc4RgbNormalization =
    layout.containerVersion === 2 &&
    official.sourceVersion === 52 &&
    local.pixelFormat === PVRPixelFormat.PVRTC_4BPP_RGB &&
    official.pixelFormat === PVRPixelFormat.PVRTC_4BPP_RGBA;
  const certifiedLegacyPvrtc2RgbNormalization =
    layout.containerVersion === 2 &&
    official.sourceVersion === 52 &&
    local.pixelFormat === PVRPixelFormat.PVRTC_2BPP_RGB &&
    official.pixelFormat === PVRPixelFormat.PVRTC_2BPP_RGBA;
  const comparisons: Array<readonly [string, number | bigint, number | bigint]> = [
    ['version', local.version, official.sourceVersion],
    ['flags', local.flags, official.flags],
    [
      'pixel format',
      local.pixelFormat,
      certifiedLegacyPvrtc4RgbNormalization || certifiedLegacyPvrtc2RgbNormalization
        ? local.pixelFormat
        : official.pixelFormat,
    ],
    ['color space', local.colorSpace, official.colorSpace],
    ['channel type', local.channelType, official.channelType],
    ['width', local.width, official.width],
    ['height', local.height, official.height],
    ['depth', local.depth, official.depth],
    ['surface count', local.numSurfaces, official.surfaceCount],
    ['face count', local.numFaces, official.faceCount],
    ['mip level count', local.mipmapCount, official.mipLevelCount],
    ['metadata byte length', local.metadataSize, official.metadataByteLength],
    ['texture data byte length', layout.dataByteLength, official.textureDataByteLength],
  ];

  for (const [label, localValue, officialValue] of comparisons) {
    if (localValue !== officialValue) {
      throw new Error(
        `[PVRCore] ${label} mismatch: project=${localValue.toString()}, official=${officialValue.toString()}`
      );
    }
  }

  if (official.planeCount !== 1) {
    throw new Error(
      `[PVRCore] unsupported multi-plane PVR layout: ${official.planeCount} planes`
    );
  }
}
