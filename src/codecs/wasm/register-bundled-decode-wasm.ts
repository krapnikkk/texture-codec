import { registerBundledWasmLoaders, type BundledWasmModuleEntry } from './wasm-runtime';

/**
 * Registers only the 7 decode-side bundled WASM modules so decode-only bundles
 * never emit or reference encoder WASMs (astcenc, etc, bcn, crunch, pvrtc,
 * pvrtc1-2bpp, basis_encoder).
 */
export function enableBundledDecodeWasmLoaders(): void {
  registerBundledWasmLoaders({
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'astc-decoder': () => import('./wasm/astc-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'etc-decoder': () => import('./wasm/etc-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    bcdec: () => import('./wasm/bcdec.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'pvr-core': () => import('./wasm/pvr-core.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'crunch-decoder': () => import('./wasm/crunch-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    ktx2: () => import('./wasm/ktx2.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'basis-transcoder': () => import('./wasm/basis-transcoder.js') as Promise<BundledWasmModuleEntry>,
  });
}
