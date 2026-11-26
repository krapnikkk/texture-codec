import type { TextureAsset, TextureLevel } from '../types/texture-asset';
import type { ZipEntry } from './zip-archive';

interface TextureAssetArchiveSubresource {
  layer: number;
  face: number;
  mip: number;
  width: number;
  height: number;
  depth: number;
  pixelFormat: TextureLevel['pixelFormat'];
  dataType: 'uint8' | 'uint16' | 'uint32' | 'float32';
  byteOrder: 'not-applicable' | 'little-endian';
  sliceStrideBytes: number;
  file: string;
  byteLength: number;
}

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'metadata';
}

function getDataType(data: TextureLevel['data']): TextureAssetArchiveSubresource['dataType'] {
  if (data instanceof Uint8Array) return 'uint8';
  if (data instanceof Uint16Array) return 'uint16';
  if (data instanceof Uint32Array) return 'uint32';
  return 'float32';
}

function toLittleEndianBytes(data: TextureLevel['data']): Uint8Array {
  if (data instanceof Uint8Array) {
    return data.slice();
  }
  const bytes = new Uint8Array(data.length * data.BYTES_PER_ELEMENT);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < data.length; index += 1) {
    const offset = index * data.BYTES_PER_ELEMENT;
    if (data instanceof Uint16Array) {
      view.setUint16(offset, data[index], true);
    } else if (data instanceof Uint32Array) {
      view.setUint32(offset, data[index], true);
    } else {
      view.setFloat32(offset, data[index], true);
    }
  }
  return bytes;
}

function toJsonSafe(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(toJsonSafe);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, toJsonSafe(entry)])
    );
  }
  return String(value);
}

export function buildTextureAssetArchiveEntries(asset: TextureAsset): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const subresources: TextureAssetArchiveSubresource[] = [];

  for (const layer of asset.layers) {
    for (const face of layer.faces) {
      for (const level of face.levels) {
        const dataType = getDataType(level.data);
        const extension = dataType === 'uint8'
          ? 'u8'
          : dataType === 'uint16'
            ? 'u16le'
            : dataType === 'uint32'
              ? 'u32le'
              : 'f32le';
        const file = `pixels/layer-${layer.layer}/face-${face.face}/mip-${level.level}.${extension}.rgba`;
        const data = toLittleEndianBytes(level.data);
        const sliceStrideBytes = level.width * level.height * 4 * level.data.BYTES_PER_ELEMENT;
        entries.push({ name: file, data });
        subresources.push({
          layer: layer.layer,
          face: face.face,
          mip: level.level,
          width: level.width,
          height: level.height,
          depth: level.depth,
          pixelFormat: level.pixelFormat,
          dataType,
          byteOrder: dataType === 'uint8' ? 'not-applicable' : 'little-endian',
          sliceStrideBytes,
          file,
          byteLength: data.byteLength,
        });
      }
    }
  }

  const rawMetadata: Array<{ key: string; file: string; byteLength: number }> = [];
  let metadataIndex = 0;
  for (const [key, data] of asset.rawMetadata) {
    const file = `metadata/${String(metadataIndex).padStart(3, '0')}-${sanitizePathSegment(key)}.bin`;
    entries.push({ name: file, data: data.slice() });
    rawMetadata.push({ key, file, byteLength: data.byteLength });
    metadataIndex += 1;
  }

  const manifest = {
    schemaVersion: 1,
    representation: 'decoded-logical-rgba',
    payloadPreserved: false,
    container: asset.container,
    dimension: asset.dimension,
    sourceFormat: asset.sourceFormat,
    pixelFormat: asset.pixelFormat,
    colorSpace: asset.colorSpace,
    channelType: asset.channelType,
    alphaMode: asset.alphaMode,
    orientation: asset.orientation ?? null,
    swizzle: asset.swizzle ?? null,
    semantic: asset.semantic,
    sourceMipLevelCount: asset.sourceMipLevelCount,
    completeness: asset.completeness,
    metadata: toJsonSafe(asset.metadata),
    rawMetadata,
    subresources,
  };
  entries.unshift({
    name: 'manifest.json',
    data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  });
  return entries;
}
