import { checkedAdd } from './texture-limits';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  lastModified?: Date;
}

export interface BuildZipOptions {
  signal?: AbortSignal;
  /** Optional cooperative yield hook invoked between chunks/entries. */
  onYield?: () => Promise<void>;
}

const ZIP32_MAX_VALUE = 0xffffffff;
const ZIP32_MAX_ENTRIES = 0xffff;
const ZIP32_MAX_NAME_BYTES = 0xffff;
const CRC_YIELD_BYTES = 1024 * 1024;

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let j = 0; j < 8; j += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function defaultYield(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new DOMException('ZIP export canceled', 'AbortError');
}

async function crc32(
  data: Uint8Array,
  signal: AbortSignal | undefined,
  yieldControl: () => Promise<void>
): Promise<number> {
  let crc = 0xffffffff;
  for (let offset = 0; offset < data.length; offset += CRC_YIELD_BYTES) {
    throwIfAborted(signal);
    const end = Math.min(offset + CRC_YIELD_BYTES, data.length);
    for (let index = offset; index < end; index += 1) {
      crc = CRC32_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
    }
    if (end < data.length) await yieldControl();
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTime(date: Date): { time: number; date: number } {
  if (!Number.isFinite(date.getTime())) {
    throw new Error('ZIP entry lastModified date is invalid');
  }
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

export function sanitizeZipEntryName(name: string): string {
  const normalized = name.normalize('NFC').replace(/\\/g, '/');
  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    normalized.endsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    /[\u0000-\u001f\u007f]/.test(normalized)
  ) {
    throw new Error(`Unsafe ZIP entry name: ${JSON.stringify(name)}`);
  }
  const segments = normalized.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`Unsafe ZIP entry path: ${JSON.stringify(name)}`);
  }
  return segments.join('/');
}

interface PreparedZipEntry extends ZipEntry {
  name: string;
  nameBytes: Uint8Array;
  checksum: number;
  stamp: { time: number; date: number };
  localOffset: number;
}

export async function buildZip(
  entries: ZipEntry[],
  { signal, onYield = defaultYield }: BuildZipOptions = {}
): Promise<Uint8Array<ArrayBuffer>> {
  if (entries.length === 0) {
    throw new Error('No files available for ZIP export');
  }
  if (entries.length > ZIP32_MAX_ENTRIES) {
    throw new Error(`ZIP32 entry count exceeds ${ZIP32_MAX_ENTRIES}: ${entries.length}`);
  }

  const encoder = new TextEncoder();
  const names = new Set<string>();
  const prepared: PreparedZipEntry[] = [];
  let localByteLength = 0;
  let centralByteLength = 0;

  for (const entry of entries) {
    throwIfAborted(signal);
    const name = sanitizeZipEntryName(entry.name);
    if (names.has(name)) {
      throw new Error(`Duplicate ZIP entry name: ${name}`);
    }
    names.add(name);
    const nameBytes = encoder.encode(name);
    if (nameBytes.byteLength === 0 || nameBytes.byteLength > ZIP32_MAX_NAME_BYTES) {
      throw new Error(
        `ZIP32 entry name exceeds ${ZIP32_MAX_NAME_BYTES} UTF-8 bytes: ${nameBytes.byteLength}`
      );
    }
    if (entry.data.byteLength > ZIP32_MAX_VALUE) {
      throw new Error(`ZIP32 entry data exceeds 4 GiB: ${name}`);
    }
    const localOffset = localByteLength;
    if (localOffset > ZIP32_MAX_VALUE) {
      throw new Error(`ZIP32 local header offset exceeds 4 GiB: ${name}`);
    }
    localByteLength = checkedAdd(
      localByteLength,
      checkedAdd(30 + nameBytes.byteLength, entry.data.byteLength, 'ZIP local record byte length'),
      'ZIP local data byte length'
    );
    centralByteLength = checkedAdd(
      centralByteLength,
      46 + nameBytes.byteLength,
      'ZIP central directory byte length'
    );
    if (localByteLength > ZIP32_MAX_VALUE || centralByteLength > ZIP32_MAX_VALUE) {
      throw new Error('ZIP32 offset or central directory exceeds 4 GiB');
    }
    prepared.push({
      ...entry,
      name,
      nameBytes,
      checksum: await crc32(entry.data, signal, onYield),
      stamp: toDosTime(entry.lastModified ?? new Date()),
      localOffset,
    });
    await onYield();
  }

  const endRecordByteLength = 22;
  const totalByteLength = checkedAdd(
    checkedAdd(localByteLength, centralByteLength, 'ZIP body byte length'),
    endRecordByteLength,
    'ZIP file byte length'
  );
  if (totalByteLength > ZIP32_MAX_VALUE) {
    throw new Error(`ZIP32 file size exceeds 4 GiB: ${totalByteLength}`);
  }

  throwIfAborted(signal);
  const output = new Uint8Array(totalByteLength) as Uint8Array<ArrayBuffer>;
  const view = new DataView(output.buffer);
  let offset = 0;
  for (const entry of prepared) {
    throwIfAborted(signal);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, entry.stamp.time, true);
    view.setUint16(offset + 12, entry.stamp.date, true);
    view.setUint32(offset + 14, entry.checksum, true);
    view.setUint32(offset + 18, entry.data.byteLength, true);
    view.setUint32(offset + 22, entry.data.byteLength, true);
    view.setUint16(offset + 26, entry.nameBytes.byteLength, true);
    view.setUint16(offset + 28, 0, true);
    output.set(entry.nameBytes, offset + 30);
    output.set(entry.data, offset + 30 + entry.nameBytes.byteLength);
    offset += 30 + entry.nameBytes.byteLength + entry.data.byteLength;
    await onYield();
  }

  const centralDirectoryOffset = offset;
  for (const entry of prepared) {
    throwIfAborted(signal);
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, entry.stamp.time, true);
    view.setUint16(offset + 14, entry.stamp.date, true);
    view.setUint32(offset + 16, entry.checksum, true);
    view.setUint32(offset + 20, entry.data.byteLength, true);
    view.setUint32(offset + 24, entry.data.byteLength, true);
    view.setUint16(offset + 28, entry.nameBytes.byteLength, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, entry.localOffset, true);
    output.set(entry.nameBytes, offset + 46);
    offset += 46 + entry.nameBytes.byteLength;
  }

  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralByteLength, true);
  view.setUint32(offset + 16, centralDirectoryOffset, true);
  view.setUint16(offset + 20, 0, true);
  return output;
}

export function ensureUniqueFileName(fileName: string, usedNames: Set<string>): string {
  const safeName = sanitizeZipEntryName(fileName);
  if (!usedNames.has(safeName)) {
    usedNames.add(safeName);
    return safeName;
  }

  const dotIndex = safeName.lastIndexOf('.');
  const baseName = dotIndex > 0 ? safeName.slice(0, dotIndex) : safeName;
  const extension = dotIndex > 0 ? safeName.slice(dotIndex) : '';

  for (let suffix = 1; suffix <= ZIP32_MAX_ENTRIES; suffix += 1) {
    const nextName = `${baseName}(${suffix})${extension}`;
    if (!usedNames.has(nextName)) {
      usedNames.add(nextName);
      return nextName;
    }
  }
  throw new Error(`Unable to create a unique ZIP entry name for: ${safeName}`);
}
