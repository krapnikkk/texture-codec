import type { ContainerCodecPlugin } from '../container-types';
import { PKMDecoder } from '../decoders/pkm-decoder';
import { PKMEncoder, type PKMEncodeOptions } from '../encoders/pkm-encoder';

export { PKMDecoder, PKMEncoder, type PKMEncodeOptions };

export function createPkmCodec(): ContainerCodecPlugin<'pkm'> {
  return { container: 'pkm', encoder: new PKMEncoder(), decoder: new PKMDecoder() };
}
