import type { CodecContainer, IDecoder } from '../../core/index';
import {
  TextureDecodeFacade,
  type ContainerDecoderEntry,
  type ContainerDecoderPlugin,
  type TextureContainer,
  type TextureDecodeFacadeOptions,
  type TextureDecodeOptions,
} from '../texture-decode-facade';
import type { WasmRuntimeConfig } from '../wasm/wasm-runtime';
import { createAstcDecoder } from './astc';
import { createBasisDecoder } from './basis';
import { createCrnDecoder } from './crn';
import { createDdsDecoder } from './dds';
import { createKtxDecoder } from './ktx';
import { createKtx2Decoder } from './ktx2';
import { createPkmDecoder } from './pkm';
import { createPvrDecoder } from './pvr';

export {
  TextureDecodeFacade,
  type ContainerDecoderEntry,
  type ContainerDecoderPlugin,
  type TextureContainer,
  type TextureDecodeFacadeOptions,
  type TextureDecodeOptions,
};

export {
  createAstcDecoder,
  createBasisDecoder,
  createCrnDecoder,
  createDdsDecoder,
  createKtx2Decoder,
  createKtxDecoder,
  createPkmDecoder,
  createPvrDecoder,
};

export { decompressByFormat } from '../codecs/decompress-service';
export { decompressWithDecompressor } from '../codecs/decompress-helper';

export {
  configureWasmRuntime,
  getWasmRuntimeConfig,
  registerBundledWasmLoaders,
  registerDefaultFileWasmBinaryLoader,
  resetWasmRuntime,
  toSerializableWasmRuntimeConfig,
  type BundledWasmModuleEntry,
  type BundledWasmModuleLoader,
  type SerializableWasmRuntimeConfig,
  type WasmModuleId,
  type WasmRuntimeConfig,
} from '../wasm/wasm-runtime';

export function createDefaultContainerDecoders(): Record<CodecContainer, ContainerDecoderPlugin> {
  return {
    astc: createAstcDecoder(),
    basis: createBasisDecoder(),
    crn: createCrnDecoder(),
    dds: createDdsDecoder(),
    ktx: createKtxDecoder(),
    ktx2: createKtx2Decoder(),
    pkm: createPkmDecoder(),
    pvr: createPvrDecoder(),
  };
}

export interface CreateTextureDecodeFacadeOptions {
  /**
   * Explicit subset or custom container decoders for tree-shakeable instantiation.
   * When omitted, all 8 built-in container decoders are registered (zero encoders).
   */
  decoders?:
    | Partial<Record<TextureContainer, IDecoder | ContainerDecoderEntry>>
    | readonly ContainerDecoderPlugin[];
  /** Optional WASM runtime configuration applied before decoding. */
  wasm?: WasmRuntimeConfig;
}

export function createTextureDecodeFacade(
  options: CreateTextureDecodeFacadeOptions = {}
): TextureDecodeFacade {
  return new TextureDecodeFacade({
    decoders: options.decoders ?? createDefaultContainerDecoders(),
    wasm: options.wasm,
  });
}

export const textureDecodeFacade: TextureDecodeFacade = /*#__PURE__*/ createTextureDecodeFacade();
