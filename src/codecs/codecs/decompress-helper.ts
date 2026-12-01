import {
  TextureCodecError,
  assertTextureDimensions,
  assertTextureFileSize,
  getTextureCodecErrorCode,
  type DecompressOptions,
  type DecompressionResult,
  type IDecompressor,
} from '../../core/index';

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export async function decompressWithDecompressor(
  decompressor: IDecompressor,
  compressedData: Uint8Array,
  options: DecompressOptions
): Promise<DecompressionResult> {
  try {
    assertTextureFileSize(compressedData, 'Compressed texture payload');
    assertTextureDimensions(options.width, options.height, 1, 4, 'Decompression output');
    return await decompressor.decompress(compressedData, options);
  } catch (error) {
    throw new TextureCodecError(
      `[CodecService] decompress failed (${options.format}): ${toErrorMessage(error)}`,
      {
        code: getTextureCodecErrorCode(error) ?? 'DECODE_FAILED',
        stage: 'decompress',
        cause: error,
      }
    );
  }
}
