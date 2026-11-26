import { readFile } from 'node:fs/promises';
import { enableBundledWasmLoaders } from './wasm/register-bundled-wasm';
import { registerDefaultFileWasmBinaryLoader } from './wasm/wasm-runtime';

export function enableNodeWasmRuntime(): void {
  registerDefaultFileWasmBinaryLoader((fileUrl) => readFile(fileUrl));
  enableBundledWasmLoaders();
}

enableNodeWasmRuntime();

export * from './index';
