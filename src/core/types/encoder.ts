/**
 * Encoder interface definitions
 */

import type { ImageData, SourceImageData, EncodeOptions, EncodeResult } from './texture';
import type { TextureAsset } from './texture-asset';

// Re-export types for external use
export type { EncodeOptions, EncodeResult } from './texture';

export interface IEncoder {
  /**
   * Encode image data to compressed format
   */
  encode(imageData: ImageData, options?: EncodeOptions): Promise<EncodeResult>;

  /**
   * Whether this encoder handles the given typed/HDR SourceImageData directly
   * without falling back to RGBA8 tone-mapping.
   */
  supportsSourceEncode?(
    sourceImageData: SourceImageData,
    options?: Record<string, unknown>
  ): boolean;

  /**
   * Encode typed/HDR source image data directly into the container format.
   */
  encodeSource?(
    sourceImageData: SourceImageData,
    options?: Record<string, unknown>
  ): Promise<EncodeResult>;

  /**
   * Encode a structured multi-subresource TextureAsset into the container format.
   */
  encodeAsset?(
    asset: TextureAsset,
    options?: Record<string, unknown>
  ): Promise<EncodeResult>;

  /**
   * Get supported format name
   */
  getFormatName(): string;

  /**
   * Get file extension
   */
  getExtension(): string;
}

export abstract class BaseEncoder implements IEncoder {
  abstract encode(imageData: ImageData, options?: EncodeOptions): Promise<EncodeResult>;
  abstract getFormatName(): string;
  abstract getExtension(): string;

  protected validateImageData(imageData: ImageData): void {
    if (!imageData || !imageData.data) {
      throw new Error('Invalid image data');
    }
    if (imageData.width <= 0 || imageData.height <= 0) {
      throw new Error('Invalid image dimensions');
    }
    if (imageData.data.length !== imageData.width * imageData.height * 4) {
      throw new Error('Image data size mismatch');
    }
  }
}
