/**
 * KTX 1.0 Encoder
 *
 * Encodes images into KTX container format with various compression algorithms
 */

import { BaseEncoder } from '../../core/index';
import type { EncodeResult } from '../../core/index';
import type { ImageData } from '../../core/index';
import { compressByFormat } from '../codecs/codec-service';
import { getKTXFormatHeaderDescriptor } from '../../core/index';
import { getTextureFormatDescriptor } from '../../core/index';
import { KTXProtocol } from '../../core/index';

export interface KTXEncodeOptions {
  /**
   * Compression format (e.g., 'ETC1_RGB', '4x4', 'BC1', 'PVRTC_4BPP_RGB')
   */
  format?: string;

  /**
   * Compression quality
   */
  quality?: 'low' | 'medium' | 'high' | 'best';
}

export class KTXEncoder extends BaseEncoder {
  getFormatName(): string {
    return 'KTX';
  }

  getExtension(): string {
    return '.ktx';
  }

  async encode(imageData: ImageData, options: KTXEncodeOptions = {}): Promise<EncodeResult> {
    const format = options.format || 'ETC1_RGB';

    // Validate format
    const formatDescriptor = getTextureFormatDescriptor(format);
    const descriptor = getKTXFormatHeaderDescriptor(format);
    if (!descriptor || formatDescriptor?.capabilities.ktx?.encode !== true) {
      throw new Error(`Unsupported format: ${format}`);
    }

    const compressed = await compressByFormat(imageData, {
      format,
      quality: options.quality,
    });

    // Get GL internal format
    // Build KTX file
    const ktxFile = KTXProtocol.buildFile(
      imageData.width,
      imageData.height,
      descriptor.glInternalFormat,
      compressed.data,
      {
        glBaseInternalFormat: descriptor.glBaseInternalFormat,
        numberOfMipmapLevels: 1,
      }
    );

    return {
      data: ktxFile,
      width: imageData.width,
      height: imageData.height,
      format: `KTX (${format})`,
    };
  }
}
