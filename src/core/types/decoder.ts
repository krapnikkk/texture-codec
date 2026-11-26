/**
 * Decoder interface definitions
 */

import type { DecodeResult } from './texture';
import type { TextureAsset } from './texture-asset';
import { assertTextureFileSize } from '../utils/texture-limits';

// Re-export types for external use
export type { DecodeResult } from './texture';

export interface IDecoder {
  /**
   * Decode compressed texture data
   */
  decode(fileData: Uint8Array): Promise<DecodeResult>;

  /**
   * Decode every addressable subresource without flattening mip, layer, or
   * face topology. Decoders whose containers cannot express extra
   * subresources may rely on the Facade's single-image fallback.
   */
  decodeAsset?(fileData: Uint8Array): Promise<TextureAsset>;

  /**
   * Check if the file is valid for this decoder
   */
  validate(fileData: Uint8Array): boolean;

  /**
   * Get supported format name
   */
  getFormatName(): string;

  /**
   * Get file extension
   */
  getExtension(): string;
}

export abstract class BaseDecoder implements IDecoder {
  abstract decode(fileData: Uint8Array): Promise<DecodeResult>;
  abstract validate(fileData: Uint8Array): boolean;
  abstract getFormatName(): string;
  abstract getExtension(): string;

  protected validateFileSize(fileData: Uint8Array, minSize: number): void {
    assertTextureFileSize(fileData);
    if (!fileData || fileData.length < minSize) {
      throw new Error(`Invalid file size. Expected at least ${minSize} bytes, got ${fileData.length}`);
    }
  }

  protected readUint16BE(data: Uint8Array, offset: number): number {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + 2 > data.length) {
      throw new Error(`Cannot read uint16 at offset ${offset}: data is truncated`);
    }
    return (data[offset] << 8) | data[offset + 1];
  }

  protected readUint32BE(data: Uint8Array, offset: number): number {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + 4 > data.length) {
      throw new Error(`Cannot read uint32 at offset ${offset}: data is truncated`);
    }
    return (
      (data[offset] << 24) |
      (data[offset + 1] << 16) |
      (data[offset + 2] << 8) |
      data[offset + 3]
    ) >>> 0;
  }
}
