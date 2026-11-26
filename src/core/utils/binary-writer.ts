/** Exact-size binary data writer for container headers and payloads. */
export class BinaryWriter {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly littleEndian: boolean;
  private offset = 0;

  constructor(byteLength: number, littleEndian = true) {
    if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
      throw new Error(`BinaryWriter byte length must be a non-negative safe integer, got ${byteLength}`);
    }
    const buffer = new ArrayBuffer(byteLength);
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    this.littleEndian = littleEndian;
  }

  private claim(byteLength: number): number {
    const start = this.offset;
    const end = start + byteLength;
    if (!Number.isSafeInteger(end) || end > this.bytes.byteLength) {
      throw new Error(
        `BinaryWriter overflow: need ${byteLength} bytes at offset ${start}, capacity ${this.bytes.byteLength}`
      );
    }
    this.offset = end;
    return start;
  }

  writeUint8(value: number): void {
    this.view.setUint8(this.claim(1), value);
  }

  writeUint16(value: number): void {
    this.view.setUint16(this.claim(2), value, this.littleEndian);
  }

  writeUint32(value: number): void {
    this.view.setUint32(this.claim(4), value, this.littleEndian);
  }

  writeUint64(value: bigint): void {
    this.view.setBigUint64(this.claim(8), value, this.littleEndian);
  }

  writeBytes(data: Uint8Array): void {
    this.bytes.set(data, this.claim(data.byteLength));
  }

  writeString(str: string): void {
    const start = this.claim(str.length);
    for (let i = 0; i < str.length; i++) {
      this.bytes[start + i] = str.charCodeAt(i) & 0xff;
    }
  }

  toUint8Array(): Uint8Array {
    if (this.offset !== this.bytes.byteLength) {
      throw new Error(
        `BinaryWriter underflow: wrote ${this.offset} of ${this.bytes.byteLength} allocated bytes`
      );
    }
    return this.bytes;
  }

  getLength(): number {
    return this.offset;
  }
}
