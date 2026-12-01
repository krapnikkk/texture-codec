import type { DecompressOptions, DecompressionResult } from '../../core/index';
import { decompressWithDecompressor } from '../codecs/decompress-helper';
import { ASTCDecompressor } from '../decompressors/astc-decompressor';

export { ASTCDecompressor };
export {
  convertPVRAstcHdrLevelToRGBA8,
  decodePVRAstcHdrSubresources,
  type PVRAstcHdrDecodeOptions,
  type PVRAstcHdrDecodedLevel,
} from '../codecs/pvr-astc-hdr-decode';

const sharedAstcDecompressor = /*#__PURE__*/ new ASTCDecompressor();

export function decompressAstc(
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  return decompressWithDecompressor(sharedAstcDecompressor, compressedData, options);
}
