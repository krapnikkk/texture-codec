export type WasmModuleId =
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

export interface SerializableWasmRuntimeConfig {
  /** Base URL or path prefix for externally hosted WASM artifacts (e.g. '/assets/wasm'). */
  baseUrl?: string;
  /** Optional cache-busting query token appended as `?v=<cacheKey>`. */
  cacheKey?: string;
}

export interface WasmRuntimeConfig extends SerializableWasmRuntimeConfig {
  /** Custom asset locator overriding baseUrl and bundled assets for any module JS/WASM file. */
  locateFile?: (moduleId: WasmModuleId, fileName: string) => string | URL;
  /** Custom binary loader (ideal for Node.js fs.readFile, offline caches, or custom fetch). */
  loadWasmBinary?: (moduleId: WasmModuleId, fileName: string) => Promise<BufferSource>;
  /** Full WebAssembly instantiation hook for custom environments. */
  instantiateWasm?: (
    moduleId: WasmModuleId,
    fileName: string,
    imports: WebAssembly.Imports
  ) => Promise<WebAssembly.Instance | WebAssembly.WebAssemblyInstantiatedSource>;
  /** Complete per-module loader override (ideal for static bundler imports or tests). */
  loaders?: Partial<Record<WasmModuleId, () => Promise<unknown>>>;
}

type WasmCacheResetter = () => void;
type FileWasmBinaryLoader = (fileUrl: URL) => Promise<BufferSource>;
export interface BundledWasmModuleEntry {
  default: (moduleArg?: Record<string, unknown>) => Promise<unknown>;
  wasmUrl: URL;
}
export type BundledWasmModuleLoader = () => Promise<BundledWasmModuleEntry>;

interface WasmRuntimeStore {
  config: WasmRuntimeConfig;
  cacheResetters: Set<WasmCacheResetter>;
  defaultFileBinaryLoader: FileWasmBinaryLoader | null;
  bundledLoaders: Partial<Record<WasmModuleId, BundledWasmModuleLoader>>;
}

const WASM_RUNTIME_STORE_KEY = Symbol.for('tco.wasmRuntimeStore');

function getRuntimeStore(): WasmRuntimeStore {
  const host = globalThis as typeof globalThis & {
    [WASM_RUNTIME_STORE_KEY]?: WasmRuntimeStore;
  };
  if (!host[WASM_RUNTIME_STORE_KEY]) {
    host[WASM_RUNTIME_STORE_KEY] = {
      config: {},
      cacheResetters: new Set<WasmCacheResetter>(),
      defaultFileBinaryLoader: null,
      bundledLoaders: {},
    };
  }
  return host[WASM_RUNTIME_STORE_KEY];
}

export function registerDefaultFileWasmBinaryLoader(loader: FileWasmBinaryLoader): void {
  getRuntimeStore().defaultFileBinaryLoader = loader;
}

export function registerBundledWasmLoaders(
  loaders: Partial<Record<WasmModuleId, BundledWasmModuleLoader>>
): void {
  Object.assign(getRuntimeStore().bundledLoaders, loaders);
}

export function getBundledWasmLoader(moduleId: WasmModuleId): BundledWasmModuleLoader | undefined {
  return getRuntimeStore().bundledLoaders[moduleId];
}

export function registerWasmCacheResetter(resetter: WasmCacheResetter): void {
  getRuntimeStore().cacheResetters.add(resetter);
}

export function clearWasmModuleCaches(): void {
  for (const resetter of getRuntimeStore().cacheResetters) {
    resetter();
  }
}

export function configureWasmRuntime(config: WasmRuntimeConfig): void {
  const store = getRuntimeStore();
  store.config = {
    ...store.config,
    ...config,
    loaders:
      config.loaders !== undefined
        ? { ...(store.config.loaders ?? {}), ...config.loaders }
        : store.config.loaders,
  };
  clearWasmModuleCaches();
}

export function getWasmRuntimeConfig(): Readonly<WasmRuntimeConfig> {
  return getRuntimeStore().config;
}

export function resetWasmRuntime(): void {
  getRuntimeStore().config = {};
  clearWasmModuleCaches();
}

export function toSerializableWasmRuntimeConfig(
  config: WasmRuntimeConfig | undefined
): SerializableWasmRuntimeConfig | undefined {
  if (!config) {
    return undefined;
  }
  const serializable: SerializableWasmRuntimeConfig = {};
  if (config.baseUrl !== undefined) {
    serializable.baseUrl = config.baseUrl;
  }
  if (config.cacheKey !== undefined) {
    serializable.cacheKey = config.cacheKey;
  }
  return Object.keys(serializable).length > 0 ? serializable : undefined;
}

export function resolveWasmModuleFile(
  moduleId: WasmModuleId,
  defaultDir: string,
  fileName: string,
  defaultUrlResolver: (relativePath: string) => string
): string {
  const custom = getRuntimeStore().config.locateFile?.(moduleId, fileName);
  if (custom !== undefined) {
    return custom instanceof URL ? custom.href : custom;
  }
  return defaultUrlResolver(`${defaultDir}/${fileName}`);
}

export async function instantiateEmscriptenFactory<T>(
  moduleId: WasmModuleId,
  defaultDir: string,
  wasmFileName: string,
  factory: (overrides?: Record<string, unknown>) => Promise<T>,
  defaultUrlResolver: (relativePath: string) => string
): Promise<T> {
  const store = getRuntimeStore();
  const config = store.config;
  const resolveFile = (fileName: string) =>
    resolveWasmModuleFile(moduleId, defaultDir, fileName, defaultUrlResolver);
  const overrides: Record<string, unknown> = {
    locateFile: resolveFile,
  };

  const customInstantiate = config.instantiateWasm;
  const customBinaryLoader = config.loadWasmBinary;
  const resolvedWasmUrl = resolveFile(wasmFileName);
  const fileBinaryLoader =
    !customInstantiate &&
    !customBinaryLoader &&
    resolvedWasmUrl.startsWith('file:') &&
    store.defaultFileBinaryLoader
      ? store.defaultFileBinaryLoader
      : null;

  if (!customInstantiate && !customBinaryLoader && !fileBinaryLoader) {
    return factory(overrides);
  }

  const preloadedBinary =
    !customInstantiate && customBinaryLoader
      ? await customBinaryLoader(moduleId, wasmFileName)
      : fileBinaryLoader
        ? await fileBinaryLoader(new URL(resolvedWasmUrl))
        : undefined;

  let rejectHook: ((error: unknown) => void) | null = null;
  const hookFailure = new Promise<never>((_, reject) => {
    rejectHook = reject;
  });

  overrides.instantiateWasm = (
    imports: WebAssembly.Imports,
    receiveInstance: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void
  ) => {
    void (async () => {
      try {
        if (customInstantiate) {
          const result = await customInstantiate(moduleId, wasmFileName, imports);
          if (result instanceof WebAssembly.Instance) {
            receiveInstance(result);
          } else {
            receiveInstance(result.instance, result.module);
          }
          return;
        }
        const instantiated = await WebAssembly.instantiate(preloadedBinary!, imports);
        receiveInstance(instantiated.instance, instantiated.module);
      } catch (error) {
        rejectHook?.(error);
      }
    })();
    return {};
  };

  return Promise.race([factory(overrides), hookFailure]);
}
