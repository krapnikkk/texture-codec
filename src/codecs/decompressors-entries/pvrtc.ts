import type { DecompressOptions, DecompressionResult } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { PVRTCDecompressor } from '../decompressors/pvrtc-decompressor';

export { PVRTCDecompressor };

const sharedPvrtcDecompressor = /*#__PURE__*/ new PVRTCDecompressor();

export function decompressPvrtc(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  return decompressWithDecompressor(sharedPvrtcDecompressor, compressedData, options);
}
