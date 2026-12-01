import { DecompressorRegistry, ensureDefaultDecompressorsRegistered } from '../decompressors';
import {
  TextureCodecError,
  type DecompressOptions,
  type DecompressionResult,
} from '../../core/index';
import { decompressWithDecompressor } from './decompress-helper';

export async function decompressByFormat(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  ensureDefaultDecompressorsRegistered();
  const decompressor = DecompressorRegistry.getByFormat(options.format);
  if (!decompressor) {
    throw new TextureCodecError(
      `[CodecService] decompress failed: no decompressor for format=${options.format}`,
      { code: 'UNSUPPORTED_FORMAT', stage: 'decompress' }
    );
  }

  return decompressWithDecompressor(decompressor, compressedData, options);
}
