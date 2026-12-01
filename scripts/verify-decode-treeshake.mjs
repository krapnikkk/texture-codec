import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

async function collectReachable(entryRel) {
  const seen = new Set();
  const wasmImports = new Set();
  const queue = [path.resolve(distDir, entryRel)];

  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    let code;
    try {
      code = await fs.readFile(file, 'utf8');
    } catch {
      continue;
    }
    seen.add(file);

    const importPattern = /(?:from\s+|import\s*\(\s*)(['"])(\.[^'"]+)\1/g;
    let match;
    while ((match = importPattern.exec(code)) !== null) {
      const target = path.resolve(path.dirname(file), match[2]);
      const relFromDist = path.relative(distDir, target).split(path.sep).join('/');
      if (relFromDist.startsWith('wasm/')) {
        wasmImports.add(relFromDist);
      } else {
        queue.push(target);
      }
    }
  }

  let totalBytes = 0;
  let allCode = '';
  for (const file of seen) {
    const text = await fs.readFile(file, 'utf8');
    totalBytes += Buffer.byteLength(text, 'utf8');
    allCode += `${text}\n`;
  }

  return {
    files: [...seen].map((file) => path.relative(distDir, file).split(path.sep).join('/')),
    wasmImports: [...wasmImports].sort(),
    totalBytes,
    allCode,
  };
}

const FORBIDDEN_ENCODER_SYMBOLS = [
  'CompressorRegistry',
  'ASTCEncoder',
  'BasisEncoder',
  'CRNEncoder',
  'DDSEncoder',
  'KTXEncoder',
  'KTX2Encoder',
  'PKMEncoder',
  'PVREncoder',
  'ASTCCompressor',
  'BCNCompressor',
  'ETCCompressor',
  'PVRTCCompressor',
  'RAWCompressor',
  'preloadWasmModules',
  'encodePVRAstcHdrLevel',
  'encodePVRSignedEACLevel',
  'encodePVRSignedBCNLevel',
];

const FORBIDDEN_ENCODER_WASMS = [
  'wasm/astc.js',
  'wasm/etc.js',
  'wasm/bcn.js',
  'wasm/crunch.js',
  'wasm/pvrtc.js',
  'wasm/pvrtc1-2bpp.js',
  'wasm/basis-encoder.js',
];

const EXPECTED_DECODE_WASMS = [
  'wasm/astc-decoder.js',
  'wasm/basis-transcoder.js',
  'wasm/bcdec.js',
  'wasm/crunch-decoder.js',
  'wasm/etc-decoder.js',
  'wasm/ktx2.js',
  'wasm/pvr-core.js',
];

const SINGLE_TARGET_ISOLATION = new Map([
  ['decoders/astc.js', ['DecompressorRegistry', 'BCNDecompressor', 'ETCDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decoders/pkm.js', ['DecompressorRegistry', 'ASTCDecompressor', 'BCNDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decoders/dds.js', ['DecompressorRegistry', 'ASTCDecompressor', 'ETCDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decoders/crn.js', ['DecompressorRegistry', 'ASTCDecompressor', 'ETCDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decompressors/astc.js', ['DecompressorRegistry', 'BCNDecompressor', 'ETCDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decompressors/bcn.js', ['DecompressorRegistry', 'ASTCDecompressor', 'ETCDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decompressors/etc.js', ['DecompressorRegistry', 'ASTCDecompressor', 'BCNDecompressor', 'PVRTCDecompressor', 'RAWDecompressor']],
  ['decompressors/pvrtc.js', ['DecompressorRegistry', 'ASTCDecompressor', 'BCNDecompressor', 'ETCDecompressor', 'RAWDecompressor']],
  ['decompressors/raw.js', ['DecompressorRegistry', 'ASTCDecompressor', 'BCNDecompressor', 'ETCDecompressor', 'PVRTCDecompressor']],
]);

function hasIdentifier(code, symbol) {
  return new RegExp(`\\b${symbol}\\b`).test(code);
}

async function verifyDistGraph() {
  const entries = [
    'decoders.browser.js',
    'decoders.node.js',
    'decoders.cdn.js',
    'decoders/facade.js',
    'decoders/astc.js',
    'decoders/basis.js',
    'decoders/crn.js',
    'decoders/dds.js',
    'decoders/ktx.js',
    'decoders/ktx2.js',
    'decoders/pkm.js',
    'decoders/pvr.js',
    'decompressors.js',
    'decompressors/astc.js',
    'decompressors/bcn.js',
    'decompressors/etc.js',
    'decompressors/pvrtc.js',
    'decompressors/raw.js',
  ];

  for (const entry of entries) {
    const result = await collectReachable(entry);
    const leakedSymbols = FORBIDDEN_ENCODER_SYMBOLS.filter((symbol) =>
      hasIdentifier(result.allCode, symbol)
    );
    const leakedWasms = FORBIDDEN_ENCODER_WASMS.filter((wasm) =>
      result.wasmImports.includes(wasm)
    );
    assert.deepEqual(leakedSymbols, [], `${entry}: leaked encoder/compressor symbols: ${leakedSymbols.join(', ')}`);
    assert.deepEqual(leakedWasms, [], `${entry}: leaked encoder WASMs: ${leakedWasms.join(', ')}`);

    if (entry === 'decoders.browser.js' || entry === 'decoders.node.js') {
      assert.deepEqual(result.wasmImports, EXPECTED_DECODE_WASMS, `${entry}: unexpected bundled WASM set`);
    } else {
      assert.deepEqual(result.wasmImports, [], `${entry}: expected 0 eager bundled WASM imports`);
    }

    const forbiddenSiblings = SINGLE_TARGET_ISOLATION.get(entry);
    if (forbiddenSiblings) {
      const leakedSiblings = forbiddenSiblings.filter((symbol) =>
        hasIdentifier(result.allCode, symbol)
      );
      assert.deepEqual(
        leakedSiblings,
        [],
        `${entry}: leaked unrelated decompressors: ${leakedSiblings.join(', ')}`
      );
    }

    console.log(
      `[GRAPH PASS] ${entry.padEnd(24)} js=${(result.totalBytes / 1024).toFixed(1).padStart(6)} KB  wasms=${result.wasmImports.length}`
    );
  }
}

async function runViteBundleScenario(name, entrySource, expectedWasmPrefixes) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), `tco-treeshake-${name}-`));
  try {
    const entryPath = path.join(tempDir, 'entry.js');
    const outDir = path.join(tempDir, 'dist');
    await fs.writeFile(entryPath, entrySource, 'utf8');

    await viteBuild({
      root: tempDir,
      logLevel: 'silent',
      resolve: {
        alias: [
          { find: /^texture-codec$/, replacement: path.join(root, 'dist/index.browser.js') },
          { find: /^texture-codec\/core$/, replacement: path.join(root, 'dist/core.js') },
          { find: /^texture-codec\/codecs\/runtime$/, replacement: path.join(root, 'dist/codecs.runtime.js') },
          { find: /^texture-codec\/decoders$/, replacement: path.join(root, 'dist/decoders.browser.js') },
          { find: /^texture-codec\/decoders\/cdn$/, replacement: path.join(root, 'dist/decoders.cdn.js') },
          { find: /^texture-codec\/decoders\/facade$/, replacement: path.join(root, 'dist/decoders/facade.js') },
          { find: /^texture-codec\/decoders\/([a-z0-9-]+)$/, replacement: path.join(root, 'dist/decoders/$1.js') },
          { find: /^texture-codec\/decompressors$/, replacement: path.join(root, 'dist/decompressors.js') },
          { find: /^texture-codec\/decompressors\/([a-z0-9-]+)$/, replacement: path.join(root, 'dist/decompressors/$1.js') },
          { find: /^texture-codec\/wasm\/([a-z0-9-]+)$/, replacement: path.join(root, 'dist/wasm/$1.js') },
        ],
      },
      build: {
        outDir,
        emptyOutDir: true,
        target: 'es2022',
        minify: false,
        lib: false,
        rollupOptions: {
          input: entryPath,
        },
      },
    });

    const assetsDir = path.join(outDir, 'assets');
    const assets = await fs.readdir(assetsDir);
    const wasmFiles = assets.filter((file) => file.endsWith('.wasm')).sort();
    const jsFiles = assets.filter((file) => file.endsWith('.js')).sort();

    assert.equal(
      wasmFiles.length,
      expectedWasmPrefixes.length,
      `[${name}] expected ${expectedWasmPrefixes.length} .wasm files (${expectedWasmPrefixes.join(', ')}), got ${wasmFiles.length}: ${wasmFiles.join(', ')}`
    );
    for (const prefix of expectedWasmPrefixes) {
      assert.ok(
        wasmFiles.some((file) => file.startsWith(prefix)),
        `[${name}] missing expected .wasm starting with '${prefix}', emitted: ${wasmFiles.join(', ')}`
      );
    }

    let jsCode = '';
    let jsBytes = 0;
    for (const file of jsFiles) {
      const content = await fs.readFile(path.join(assetsDir, file), 'utf8');
      jsBytes += Buffer.byteLength(content, 'utf8');
      jsCode += `${content}\n`;
    }
    const leakedSymbols = [
      ...FORBIDDEN_ENCODER_SYMBOLS,
      'loadBasisEncoderModule',
      'loadASTCModule',
      'loadETCModule',
      'loadBCNModule',
      'loadCrunchModule',
    ].filter((symbol) => hasIdentifier(jsCode, symbol));
    assert.deepEqual(
      leakedSymbols,
      [],
      `[${name}] Vite bundle leaked encoder symbols: ${leakedSymbols.join(', ')}`
    );

    console.log(
      `[VITE PASS]  ${name.padEnd(24)} js=${(jsBytes / 1024).toFixed(1).padStart(6)} KB  wasms=[${wasmFiles.join(', ')}]`
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function main() {
  await verifyDistGraph();

  await runViteBundleScenario(
    'single-astc-decoder',
    `
import { registerBundledWasmLoaders } from 'texture-codec/codecs/runtime';
import { TextureDecodeFacade } from 'texture-codec/decoders/facade';
import { createAstcDecoder } from 'texture-codec/decoders/astc';

registerBundledWasmLoaders({
  'astc-decoder': () => import('texture-codec/wasm/astc-decoder'),
});

const facade = new TextureDecodeFacade({ decoders: [createAstcDecoder()] });
globalThis.__run = (bytes) => facade.decodePreview('astc', bytes);
`,
    ['astc-decoder-']
  );

  await runViteBundleScenario(
    'single-etc-decompressor',
    `
import { registerBundledWasmLoaders } from 'texture-codec/codecs/runtime';
import { decompressEtc } from 'texture-codec/decompressors/etc';

registerBundledWasmLoaders({
  'etc-decoder': () => import('texture-codec/wasm/etc-decoder'),
});

globalThis.__run = (bytes) => decompressEtc(bytes, { format: 'ETC2_RGBA', width: 16, height: 16 });
`,
    ['etc-decoder-']
  );

  await runViteBundleScenario(
    'decoders-cdn-zero-wasm',
    `
import { createTextureDecodeFacade } from 'texture-codec/decoders/cdn';

const facade = createTextureDecodeFacade({ wasm: { baseUrl: '/assets/wasm' } });
globalThis.__run = (bytes) => facade.decodeAuto(bytes);
`,
    []
  );

  await runViteBundleScenario(
    'all-decoders-zero-enc',
    `
import { textureDecodeFacade } from 'texture-codec/decoders';

globalThis.__run = (bytes) => textureDecodeFacade.decodeAuto(bytes);
`,
    ['astc-decoder-', 'basis_transcoder-', 'bcdec-', 'crunch-decoder-', 'etc-decoder-', 'libktx-', 'pvr-core-']
  );

  console.log('\nDecode-only tree-shaking & zero-encoder-leakage verification PASSED.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
