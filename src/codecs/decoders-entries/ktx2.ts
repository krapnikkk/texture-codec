import type { ContainerDecoderPlugin } from '../texture-decode-facade';
import {
  KTX2Decoder,
  getExpectedKtx2BlockPayloadSize,
  resolveKtx2BlockFormat,
  resolveKtx2BlockFormatInfo,
  type Ktx2BlockFormatInfo,
} from '../decoders/ktx2-decoder';

export {
  KTX2Decoder,
  getExpectedKtx2BlockPayloadSize,
  resolveKtx2BlockFormat,
  resolveKtx2BlockFormatInfo,
  type Ktx2BlockFormatInfo,
};

export function createKtx2Decoder(): ContainerDecoderPlugin<'ktx2'> {
  return { container: 'ktx2', decoder: new KTX2Decoder() };
}
