import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { DDSDecoder } from '../decoders/dds-decoder';

export { DDSDecoder };

export function createDdsDecoder(): ContainerDecoderPlugin<'dds'> {
  return { container: 'dds', decoder: new DDSDecoder() };
}
