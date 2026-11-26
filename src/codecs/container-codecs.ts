import type { CodecContainer } from '../core/index';
import type { ContainerCodecEntry, ContainerCodecPlugin } from './container-types';
import { createAstcCodec } from './containers/astc';
import { createBasisCodec } from './containers/basis';
import { createCrnCodec } from './containers/crn';
import { createDdsCodec } from './containers/dds';
import { createKtxCodec } from './containers/ktx';
import { createKtx2Codec } from './containers/ktx2';
import { createPkmCodec } from './containers/pkm';
import { createPvrCodec } from './containers/pvr';

export type { ContainerCodecEntry, ContainerCodecPlugin };
export {
  createAstcCodec,
  createBasisCodec,
  createCrnCodec,
  createDdsCodec,
  createKtx2Codec,
  createKtxCodec,
  createPkmCodec,
  createPvrCodec,
};

export function createDefaultContainerCodecs(): Record<CodecContainer, ContainerCodecEntry> {
  return {
    astc: createAstcCodec(),
    basis: createBasisCodec(),
    crn: createCrnCodec(),
    dds: createDdsCodec(),
    ktx: createKtxCodec(),
    ktx2: createKtx2Codec(),
    pkm: createPkmCodec(),
    pvr: createPvrCodec(),
  };
}
