import type { ContainerCodecPlugin } from '../container-types';
import { DDSDecoder } from '../decoders/dds-decoder';
import { DDSEncoder, type DDSEncodeOptions } from '../encoders/dds-encoder';

export { DDSDecoder, DDSEncoder, type DDSEncodeOptions };

export function createDdsCodec(): ContainerCodecPlugin<'dds'> {
  return { container: 'dds', encoder: new DDSEncoder(), decoder: new DDSDecoder() };
}
