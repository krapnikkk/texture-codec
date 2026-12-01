import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { CRNDecoder, resolveCrnFormat, type CrnFormatMapping } from '../decoders/crn-decoder';

export { CRNDecoder, resolveCrnFormat, type CrnFormatMapping };

export function createCrnDecoder(): ContainerDecoderPlugin<'crn'> {
  return { container: 'crn', decoder: new CRNDecoder() };
}
