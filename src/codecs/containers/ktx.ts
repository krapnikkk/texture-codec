import type { ContainerCodecPlugin } from '../container-types';
import { KTXDecoder } from '../decoders/ktx-decoder';
import { KTXEncoder, type KTXEncodeOptions } from '../encoders/ktx-encoder';

export { KTXDecoder, KTXEncoder, type KTXEncodeOptions };

export function createKtxCodec(): ContainerCodecPlugin<'ktx'> {
  return { container: 'ktx', encoder: new KTXEncoder(), decoder: new KTXDecoder() };
}
