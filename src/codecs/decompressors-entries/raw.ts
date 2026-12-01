import type { DecompressOptions, DecompressionResult } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { RAWDecompressor } from '../decompressors/raw-decompressor';

export { RAWDecompressor };

const sharedRawDecompressor = /*#__PURE__*/ new RAWDecompressor();

export function decompressRaw(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  return decompressWithDecompressor(sharedRawDecompressor, compressedData, options);
}
