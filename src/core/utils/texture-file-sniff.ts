import type { CodecContainer as TextureContainer } from '../codecs/capability-matrix';

export type SniffedTextureFile =
  | { kind: 'container'; container: TextureContainer }
  | { kind: 'image' }
  | null;

const SNIFF_BYTES = 64;

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return bytes.length >= offset + signature.length
    && signature.every((value, index) => bytes[offset + index] === value);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return bytes.length >= offset + 4
    ? (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
    : -1;
}

const KTX1 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x31, 0x31, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const KTX2 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Identifies a texture container from its first bytes only. This is a cheap
 * routing hint for the UI (which tool should open the file); the codecs still
 * validate the full file.
 */
export function sniffTextureContainer(bytes: Uint8Array): TextureContainer | null {
  if (startsWith(bytes, KTX2)) return 'ktx2';
  if (startsWith(bytes, KTX1)) return 'ktx';
  if (startsWith(bytes, [0x44, 0x44, 0x53, 0x20])) return 'dds'; // "DDS "
  if (startsWith(bytes, [0x13, 0xab, 0xa1, 0x5c])) return 'astc'; // 0x5CA1AB13 LE
  if (startsWith(bytes, [0x50, 0x4b, 0x4d, 0x20])) return 'pkm'; // "PKM "
  if (startsWith(bytes, [0x50, 0x56, 0x52, 0x03])) return 'pvr'; // PVR v3
  if (readUint32LE(bytes, 0) === 52 && startsWith(bytes, [0x50, 0x56, 0x52, 0x21], 44)) return 'pvr'; // PVR v2
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x73 &&
    bytes[1] === 0x42 &&
    (bytes[2] | (bytes[3] << 8)) >= 0x10 &&
    (bytes[4] | (bytes[5] << 8)) >= 77
  ) {
    return 'basis';
  }
  if (startsWith(bytes, [0x48, 0x78])) return 'crn';
  return null;
}

const IMAGE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'tga', 'tif', 'tiff', 'hdr', 'exr',
]);

function isImage(file: File, bytes: Uint8Array): boolean {
  if (file.type.startsWith('image/')) return true;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (IMAGE_EXTENSIONS.has(extension)) return true;
  return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) // PNG
    || startsWith(bytes, [0xff, 0xd8, 0xff]) // JPEG
    || startsWith(bytes, [0x76, 0x2f, 0x31, 0x01]) // OpenEXR
    || startsWith(bytes, [0x23, 0x3f]); // Radiance HDR "#?"
}

/** Whether a file is a texture container (and which), an image, or neither. */
export async function sniffTextureFile(file: File): Promise<SniffedTextureFile> {
  const bytes = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  const container = sniffTextureContainer(bytes);
  if (container) return { kind: 'container', container };
  return isImage(file, bytes) ? { kind: 'image' } : null;
}
