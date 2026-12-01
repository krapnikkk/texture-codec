import type { DecompressOptions, DecompressionResult } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { BCNDecompressor } from '../decompressors/bcn-decompressor';

export { BCNDecompressor };
export {
  convertPVRBC6HLevelToRGBA8,
  decodePVRBC6HSfloatSubresources,
  decodePVRBC6HUfloatSubresources,
  type PVRBC6HDecodedLevel,
  type PVRBC6HFormat,
  type PVRBC6HSfloatDecodedLevel,
  type PVRBC6HUfloatDecodedLevel,
} from '../codecs/pvr-bc6h-codec';
export { decodePVRBC7Subresources, type PVRBC7DecodedLevel } from '../codecs/pvr-bc7-codec';
export {
  convertPVRSignedBCNLevelToRGBA8,
  decodePVRSignedBCNSubresources,
  type PVRSignedBCNDecodedLevel,
  type PVRSignedBCNFormat,
} from '../codecs/pvr-signed-bcn-decode';

const sharedBcnDecompressor = /*#__PURE__*/ new BCNDecompressor();

export function decompressBcn(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  return decompressWithDecompressor(sharedBcnDecompressor, compressedData, options);
}
