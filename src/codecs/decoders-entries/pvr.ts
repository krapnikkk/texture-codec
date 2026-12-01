import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import { PVRDecoder } from '../decoders/pvr-decoder';

export { PVRDecoder };

export function createPvrDecoder(): ContainerDecoderPlugin<'pvr'> {
  return { container: 'pvr', decoder: new PVRDecoder() };
}
