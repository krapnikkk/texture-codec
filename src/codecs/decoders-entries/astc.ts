import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { ASTCDecoder } from '../decoders/astc-decoder';

export { ASTCDecoder };

export function createAstcDecoder(): ContainerDecoderPlugin<'astc'> {
  return { container: 'astc', decoder: new ASTCDecoder() };
}
