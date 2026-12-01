import { registerBundledWasmLoaders, type BundledWasmModuleEntry } from './wasm-runtime';

export function enableBundledWasmLoaders(): void {
  registerBundledWasmLoaders({
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    astc: () => import('./wasm/astc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'astc-decoder': () => import('./wasm/astc-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    etc: () => import('./wasm/etc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'etc-decoder': () => import('./wasm/etc-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    bcn: () => import('./wasm/bcn.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    bcdec: () => import('./wasm/bcdec.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    pvrtc: () => import('./wasm/pvrtc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'pvrtc1-2bpp': () => import('./wasm/pvrtc1-2bpp.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'pvr-core': () => import('./wasm/pvr-core.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    crunch: () => import('./wasm/crunch.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'crunch-decoder': () => import('./wasm/crunch-decoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    ktx2: () => import('./wasm/ktx2.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'basis-encoder': () => import('./wasm/basis-encoder.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'basis-transcoder': () => import('./wasm/basis-transcoder.js') as Promise<BundledWasmModuleEntry>,
  });
}
