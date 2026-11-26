import type { ContainerCodecPlugin } from '../container-types';
import { PVRDecoder } from '../decoders/pvr-decoder';
import { PVREncoder } from '../encoders/pvr-encoder';
import type { PVREncodeOptions } from '../encoders/pvr/model';

export { PVRDecoder, PVREncoder, type PVREncodeOptions };

export function createPvrCodec(): ContainerCodecPlugin<'pvr'> {
  return { container: 'pvr', encoder: new PVREncoder(), decoder: new PVRDecoder() };
}
