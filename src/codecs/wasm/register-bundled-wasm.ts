import { registerBundledWasmLoaders, type BundledWasmModuleEntry } from './wasm-runtime';
import { enableBundledDecodeWasmLoaders } from './register-bundled-decode-wasm';

export function enableBundledWasmLoaders(): void {
  enableBundledDecodeWasmLoaders();
  registerBundledWasmLoaders({
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    astc: () => import('./wasm/astc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    etc: () => import('./wasm/etc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    bcn: () => import('./wasm/bcn.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    pvrtc: () => import('./wasm/pvrtc.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'pvrtc1-2bpp': () => import('./wasm/pvrtc1-2bpp.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    crunch: () => import('./wasm/crunch.js') as Promise<BundledWasmModuleEntry>,
    // @ts-expect-error Emitted sibling ./wasm/*.js compiled by tsc -p tsconfig.wasm.json
    'basis-encoder': () => import('./wasm/basis-encoder.js') as Promise<BundledWasmModuleEntry>,
  });
}
