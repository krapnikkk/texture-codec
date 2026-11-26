import type { ContainerCodecPlugin } from '../container-types';
import { BasisDecoder } from '../decoders/basis-decoder';
import { BasisEncoder, type BasisEncodeOptions } from '../encoders/basis-encoder';

export { BasisDecoder, BasisEncoder, type BasisEncodeOptions };

export function createBasisCodec(): ContainerCodecPlugin<'basis'> {
  return { container: 'basis', encoder: new BasisEncoder(), decoder: new BasisDecoder() };
}
