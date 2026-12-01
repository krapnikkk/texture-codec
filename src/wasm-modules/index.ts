export type WasmModuleFactory<T = unknown> = (overrides?: Record<string, unknown>) => Promise<T>;

export type WasmAssetModuleId =
  | 'astc'
  | 'astc-decoder'
  | 'basis-encoder'
  | 'basis-transcoder'
  | 'bcdec'
  | 'bcn'
  | 'crunch'
  | 'crunch-decoder'
  | 'etc'
  | 'etc-decoder'
  | 'ktx2'
  | 'pvr-core'
  | 'pvrtc'
  | 'pvrtc1-2bpp';

export interface WasmModuleAssetDescriptor {
  readonly id: WasmAssetModuleId;
  readonly directory: string;
  readonly jsFile: string;
  readonly wasmFile: string;
  readonly jsUrl: URL;
  readonly wasmUrl: URL;
}

export const WASM_MODULE_MANIFEST: Readonly<Record<WasmAssetModuleId, WasmModuleAssetDescriptor>> = {
  astc: {
    id: 'astc',
    directory: 'astc',
    jsFile: 'astcenc.js',
    wasmFile: 'astcenc.wasm',
    jsUrl: new URL('../../wasm/astc/astcenc.js', import.meta.url),
    wasmUrl: new URL('../../wasm/astc/astcenc.wasm', import.meta.url),
  },
  'astc-decoder': {
    id: 'astc-decoder',
    directory: 'astc-decoder',
    jsFile: 'astc-decoder.js',
    wasmFile: 'astc-decoder.wasm',
    jsUrl: new URL('../../wasm/astc-decoder/astc-decoder.js', import.meta.url),
    wasmUrl: new URL('../../wasm/astc-decoder/astc-decoder.wasm', import.meta.url),
  },
  'basis-encoder': {
    id: 'basis-encoder',
    directory: 'basis/encoder',
    jsFile: 'basis_encoder.js',
    wasmFile: 'basis_encoder.wasm',
    jsUrl: new URL('../../wasm/basis/encoder/basis_encoder.js', import.meta.url),
    wasmUrl: new URL('../../wasm/basis/encoder/basis_encoder.wasm', import.meta.url),
  },
  'basis-transcoder': {
    id: 'basis-transcoder',
    directory: 'basis/transcoder',
    jsFile: 'basis_transcoder.js',
    wasmFile: 'basis_transcoder.wasm',
    jsUrl: new URL('../../wasm/basis/transcoder/basis_transcoder.js', import.meta.url),
    wasmUrl: new URL('../../wasm/basis/transcoder/basis_transcoder.wasm', import.meta.url),
  },
  bcdec: {
    id: 'bcdec',
    directory: 'bcdec',
    jsFile: 'bcdec.js',
    wasmFile: 'bcdec.wasm',
    jsUrl: new URL('../../wasm/bcdec/bcdec.js', import.meta.url),
    wasmUrl: new URL('../../wasm/bcdec/bcdec.wasm', import.meta.url),
  },
  bcn: {
    id: 'bcn',
    directory: 'bcnenc',
    jsFile: 'bcn.js',
    wasmFile: 'bcn.wasm',
    jsUrl: new URL('../../wasm/bcnenc/bcn.js', import.meta.url),
    wasmUrl: new URL('../../wasm/bcnenc/bcn.wasm', import.meta.url),
  },
  crunch: {
    id: 'crunch',
    directory: 'crunch',
    jsFile: 'crunch.js',
    wasmFile: 'crunch.wasm',
    jsUrl: new URL('../../wasm/crunch/crunch.js', import.meta.url),
    wasmUrl: new URL('../../wasm/crunch/crunch.wasm', import.meta.url),
  },
  'crunch-decoder': {
    id: 'crunch-decoder',
    directory: 'crunch-decoder',
    jsFile: 'crunch-decoder.js',
    wasmFile: 'crunch-decoder.wasm',
    jsUrl: new URL('../../wasm/crunch-decoder/crunch-decoder.js', import.meta.url),
    wasmUrl: new URL('../../wasm/crunch-decoder/crunch-decoder.wasm', import.meta.url),
  },
  etc: {
    id: 'etc',
    directory: 'etc',
    jsFile: 'etc.js',
    wasmFile: 'etc.wasm',
    jsUrl: new URL('../../wasm/etc/etc.js', import.meta.url),
    wasmUrl: new URL('../../wasm/etc/etc.wasm', import.meta.url),
  },
  'etc-decoder': {
    id: 'etc-decoder',
    directory: 'etc-decoder',
    jsFile: 'etc-decoder.js',
    wasmFile: 'etc-decoder.wasm',
    jsUrl: new URL('../../wasm/etc-decoder/etc-decoder.js', import.meta.url),
    wasmUrl: new URL('../../wasm/etc-decoder/etc-decoder.wasm', import.meta.url),
  },
  ktx2: {
    id: 'ktx2',
    directory: 'ktx2',
    jsFile: 'libktx.js',
    wasmFile: 'libktx.wasm',
    jsUrl: new URL('../../wasm/ktx2/libktx.js', import.meta.url),
    wasmUrl: new URL('../../wasm/ktx2/libktx.wasm', import.meta.url),
  },
  'pvr-core': {
    id: 'pvr-core',
    directory: 'pvr-core',
    jsFile: 'pvr-core.js',
    wasmFile: 'pvr-core.wasm',
    jsUrl: new URL('../../wasm/pvr-core/pvr-core.js', import.meta.url),
    wasmUrl: new URL('../../wasm/pvr-core/pvr-core.wasm', import.meta.url),
  },
  pvrtc: {
    id: 'pvrtc',
    directory: 'pvrtc',
    jsFile: 'pvrtc.js',
    wasmFile: 'pvrtc.wasm',
    jsUrl: new URL('../../wasm/pvrtc/pvrtc.js', import.meta.url),
    wasmUrl: new URL('../../wasm/pvrtc/pvrtc.wasm', import.meta.url),
  },
  'pvrtc1-2bpp': {
    id: 'pvrtc1-2bpp',
    directory: 'pvrtc1-2bpp',
    jsFile: 'pvrtc1-2bpp.js',
    wasmFile: 'pvrtc1-2bpp.wasm',
    jsUrl: new URL('../../wasm/pvrtc1-2bpp/pvrtc1-2bpp.js', import.meta.url),
    wasmUrl: new URL('../../wasm/pvrtc1-2bpp/pvrtc1-2bpp.wasm', import.meta.url),
  },
};
