import type { ContainerCodecPlugin } from '../container-types';
import { CRNDecoder, resolveCrnFormat } from '../decoders/crn-decoder';
import { CRNEncoder, type CRNEncodeOptions } from '../encoders/crn-encoder';

export { CRNDecoder, CRNEncoder, resolveCrnFormat, type CRNEncodeOptions };

export function createCrnCodec(): ContainerCodecPlugin<'crn'> {
  return { container: 'crn', encoder: new CRNEncoder(), decoder: new CRNDecoder() };
}
