import { readFile } from 'node:fs/promises';
import { enableBundledDecodeWasmLoaders } from '../wasm/register-bundled-decode-wasm';
import { registerDefaultFileWasmBinaryLoader } from '../wasm/wasm-runtime';

export function enableNodeDecodeWasmRuntime(): void {
  registerDefaultFileWasmBinaryLoader((fileUrl) => readFile(fileUrl));
  enableBundledDecodeWasmLoaders();
}

enableNodeDecodeWasmRuntime();

export * from './index';
