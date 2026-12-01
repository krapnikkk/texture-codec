import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { KTXDecoder } from '../decoders/ktx-decoder';

export { KTXDecoder };

export function createKtxDecoder(): ContainerDecoderPlugin<'ktx'> {
  return { container: 'ktx', decoder: new KTXDecoder() };
}
