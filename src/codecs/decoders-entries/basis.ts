import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { BasisDecoder } from '../decoders/basis-decoder';

export { BasisDecoder };

export function createBasisDecoder(): ContainerDecoderPlugin<'basis'> {
  return { container: 'basis', decoder: new BasisDecoder() };
}
