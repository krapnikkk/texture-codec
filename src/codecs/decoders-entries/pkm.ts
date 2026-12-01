import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { PKMDecoder } from '../decoders/pkm-decoder';

export { PKMDecoder };

export function createPkmDecoder(): ContainerDecoderPlugin<'pkm'> {
  return { container: 'pkm', decoder: new PKMDecoder() };
}
