/**
 * Binary data reader utility
 */

export class BinaryReader {
  private data: Uint8Array;
  private offset: number = 0;
  private littleEndian: boolean;

  constructor(data: Uint8Array, littleEndian = true) {
    this.data = data;
    this.littleEndian = littleEndian;
  }

  getOffset(): number {
    return this.offset;
  }

  ensureAvailable(byteLength: number, fieldName = 'binary data'): void {
    if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
      throw new Error(`Invalid ${fieldName} byte length: ${byteLength}`);
    }
    if (byteLength > this.data.length - this.offset) {
      throw new Error(
        `Truncated ${fieldName}: need ${byteLength} bytes at offset ${this.offset}, ` +
          `but only ${this.data.length - this.offset} remain`
      );
    }
  }

  setOffset(offset: number, fieldName = 'binary data'): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > this.data.length) {
      throw new Error(
        `Invalid ${fieldName} offset: ${offset} is outside 0..${this.data.length}`
      );
    }
    this.offset = offset;
  }

  skip(bytes: number, fieldName = 'binary data'): void {
    this.ensureAvailable(bytes, fieldName);
    this.offset += bytes;
  }

  readUint8(fieldName = 'uint8'): number {
    this.ensureAvailable(1, fieldName);
    return this.data[this.offset++];
  }

  readUint16(fieldName = 'uint16'): number {
    this.ensureAvailable(2, fieldName);
    const value = this.littleEndian
      ? this.data[this.offset] | (this.data[this.offset + 1] << 8)
      : (this.data[this.offset] << 8) | this.data[this.offset + 1];
    this.offset += 2;
    return value;
  }

  readUint32(fieldName = 'uint32'): number {
    this.ensureAvailable(4, fieldName);
    const value = this.littleEndian
      ? this.data[this.offset] |
        (this.data[this.offset + 1] << 8) |
        (this.data[this.offset + 2] << 16) |
        (this.data[this.offset + 3] << 24)
      : (this.data[this.offset] << 24) |
        (this.data[this.offset + 1] << 16) |
        (this.data[this.offset + 2] << 8) |
        this.data[this.offset + 3];
    this.offset += 4;
    return value >>> 0; // Convert to unsigned
  }

  readBytes(length: number, fieldName = 'byte sequence'): Uint8Array {
    this.ensureAvailable(length, fieldName);
    const bytes = this.data.slice(this.offset, this.offset + length);
    this.offset += length;
    return bytes;
  }

  readUint64(fieldName = 'uint64'): bigint {
    this.ensureAvailable(8, fieldName);
    let value: bigint;
    if (this.littleEndian) {
      value =
        BigInt(this.data[this.offset]) |
        (BigInt(this.data[this.offset + 1]) << 8n) |
        (BigInt(this.data[this.offset + 2]) << 16n) |
        (BigInt(this.data[this.offset + 3]) << 24n) |
        (BigInt(this.data[this.offset + 4]) << 32n) |
        (BigInt(this.data[this.offset + 5]) << 40n) |
        (BigInt(this.data[this.offset + 6]) << 48n) |
        (BigInt(this.data[this.offset + 7]) << 56n);
    } else {
      value =
        (BigInt(this.data[this.offset]) << 56n) |
        (BigInt(this.data[this.offset + 1]) << 48n) |
        (BigInt(this.data[this.offset + 2]) << 40n) |
        (BigInt(this.data[this.offset + 3]) << 32n) |
        (BigInt(this.data[this.offset + 4]) << 24n) |
        (BigInt(this.data[this.offset + 5]) << 16n) |
        (BigInt(this.data[this.offset + 6]) << 8n) |
        BigInt(this.data[this.offset + 7]);
    }
    this.offset += 8;
    return value;
  }

  readString(length: number, fieldName = 'string'): string {
    this.ensureAvailable(length, fieldName);
    let str = '';
    for (let i = 0; i < length; i++) {
      str += String.fromCharCode(this.data[this.offset++]);
    }
    return str;
  }

  hasMore(): boolean {
    return this.offset < this.data.length;
  }

  remaining(): number {
    return this.data.length - this.offset;
  }
}
