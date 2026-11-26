import type { ContainerCodecPlugin } from '../container-types';
import { ASTCDecoder } from '../decoders/astc-decoder';
import { ASTCEncoder, type ASTCEncodeOptions } from '../encoders/astc-encoder';

export { ASTCDecoder, ASTCEncoder, type ASTCEncodeOptions };

export function createAstcCodec(): ContainerCodecPlugin<'astc'> {
  return { container: 'astc', encoder: new ASTCEncoder(), decoder: new ASTCDecoder() };
}
