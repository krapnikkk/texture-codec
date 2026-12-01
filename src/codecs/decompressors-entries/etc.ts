import type { DecompressOptions, DecompressionResult } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { ETCDecompressor } from '../decompressors/etc-decompressor';

export { ETCDecompressor };
export {
  convertPVRSignedEACLevelToRGBA8,
  decodePVRSignedEACSubresources,
  type PVRSignedEACDecodedLevel,
  type PVRSignedEACFormat,
} from '../codecs/pvr-signed-eac-decode';

const sharedEtcDecompressor = /*#__PURE__*/ new ETCDecompressor();

export function decompressEtc(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  return decompressWithDecompressor(sharedEtcDecompressor, compressedData, options);
}
