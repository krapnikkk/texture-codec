import { readFile } from 'node:fs/promises';
import { enableBundledWasmLoaders } from './codecs/wasm/register-bundled-wasm';
import { registerDefaultFileWasmBinaryLoader } from './codecs/wasm/wasm-runtime';

export function enableNodeWasmRuntime(): void {
  registerDefaultFileWasmBinaryLoader((fileUrl) => readFile(fileUrl));
  enableBundledWasmLoaders();
}

enableNodeWasmRuntime();

export * from './core/index';
export * from './codecs/index';
