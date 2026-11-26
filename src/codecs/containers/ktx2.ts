import type { ContainerCodecPlugin } from '../container-types';
import {
  KTX2Decoder,
  getExpectedKtx2BlockPayloadSize,
  parseKtx2Topology,
  resolveKtx2BlockFormat,
  resolveKtx2BlockFormatInfo,
} from '../decoders/ktx2-decoder';
import { KTX2Encoder, type KTX2EncodeOptions } from '../encoders/ktx2-encoder';

export {
  KTX2Decoder,
  KTX2Encoder,
  getExpectedKtx2BlockPayloadSize,
  parseKtx2Topology,
  resolveKtx2BlockFormat,
  resolveKtx2BlockFormatInfo,
  type KTX2EncodeOptions,
};

export function createKtx2Codec(): ContainerCodecPlugin<'ktx2'> {
  return { container: 'ktx2', encoder: new KTX2Encoder(), decoder: new KTX2Decoder() };
}
