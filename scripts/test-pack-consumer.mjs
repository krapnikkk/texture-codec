import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'texture-codec-pack-'));
const tarballsDir = path.join(tempRoot, 'tarballs');
const consumerDir = path.join(tempRoot, 'app');
fs.mkdirSync(tarballsDir, { recursive: true });
fs.mkdirSync(consumerDir, { recursive: true });

try {
  run(pnpmCmd, ['pack', '--pack-destination', tarballsDir], root);
  const created = fs.readdirSync(tarballsDir).filter((file) => file.endsWith('.tgz'));
  if (created.length !== 1) {
    throw new Error(`Expected 1 tarball for texture-codec, got ${created.length}`);
  }
  const tgzRef = `file:../tarballs/${created[0]}`;
  console.log(`Packed texture-codec -> ${created[0]}`);

  const consumerPkgJson = {
    name: 'texture-codec-isolated-consumer',
    private: true,
    type: 'module',
    dependencies: {
      'texture-codec': tgzRef,
    },
  };
  fs.writeFileSync(
    path.join(consumerDir, 'package.json'),
    `${JSON.stringify(consumerPkgJson, null, 2)}\n`,
    'utf8'
  );

  const consumerScript = `import assert from 'node:assert/strict';
import { CODEC_REGISTRY, sniffTextureContainer } from 'texture-codec/core';
import { createTextureCodecFacade, textureCodecFacade } from 'texture-codec';
import { createAstcCodec } from 'texture-codec/codecs/astc';
import { textureDecodeFacade } from 'texture-codec/decoders';
import { TextureDecodeFacade } from 'texture-codec/decoders/facade';
import { createAstcDecoder } from 'texture-codec/decoders/astc';
import { decompressEtc } from 'texture-codec/decompressors/etc';
import createASTCDecoderModule, { wasmUrl as astcDecoderWasmUrl } from 'texture-codec/wasm/astc-decoder';
import createBCDECModule, { wasmUrl as bcdecWasmUrl } from 'texture-codec/wasm/bcdec';
import createCrunchDecoderModule, { wasmUrl as crunchDecoderWasmUrl } from 'texture-codec/wasm/crunch-decoder';
import createETCDecoderModule, { wasmUrl as etcDecoderWasmUrl } from 'texture-codec/wasm/etc-decoder';
import { TextureCodecWorkerFacade } from 'texture-codec/worker';
import { TextureCodecWorkerPool } from 'texture-codec/worker/pool';

assert.equal(Object.keys(CODEC_REGISTRY).length, 8);
assert.equal(typeof TextureCodecWorkerFacade, 'function');
assert.equal(typeof TextureCodecWorkerPool, 'function');
assert.equal(typeof createASTCDecoderModule, 'function');
assert.equal(typeof createETCDecoderModule, 'function');
assert.equal(typeof createCrunchDecoderModule, 'function');
assert.equal(typeof createBCDECModule, 'function');
assert.ok(astcDecoderWasmUrl instanceof URL);
assert.ok(etcDecoderWasmUrl instanceof URL);
assert.ok(crunchDecoderWasmUrl instanceof URL);
assert.ok(bcdecWasmUrl instanceof URL);

{
  const fs = await import('node:fs/promises');
  const wasmBinary = await fs.readFile(astcDecoderWasmUrl);
  const astcDec = await createASTCDecoderModule({
    instantiateWasm(imports, receiveInstance) {
      void WebAssembly.instantiate(wasmBinary, imports).then((res) =>
        receiveInstance(res.instance, res.module)
      );
      return {};
    },
  });
  assert.equal(typeof astcDec._tco_astc_has_hdr_blocks, 'function');
  const ptr = astcDec._malloc(16);
  try {
    astcDec.HEAPU8.set(
      new Uint8Array([0xfc, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00, 0x44, 0x00, 0x40, 0x00, 0x38, 0x00, 0x3c]),
      ptr
    );
    assert.equal(astcDec._tco_astc_has_hdr_blocks(ptr, 16, 6, 6, 1), 1);
  } finally {
    astcDec._free(ptr);
  }
}

const data = new Uint8Array(16 * 16 * 4);
for (let i = 0; i < data.length; i += 4) {
  data[i] = (i * 7) & 0xff;
  data[i + 1] = (i * 13) & 0xff;
  data[i + 2] = 96;
  data[i + 3] = 255;
}
const image = { width: 16, height: 16, data };

for (const [container, options] of [
  ['astc', { blockX: 4, blockY: 4 }],
  ['basis', { format: 'UASTC' }],
  ['dds', { format: 'BC7' }],
  ['ktx', { format: 'ETC2_RGBA' }],
  ['ktx2', { format: 'UASTC' }],
  ['pvr', { format: 'PVRTC_4BPP_RGBA' }],
]) {
  const encoded = await textureCodecFacade.encode(container, image, options);
  assert.equal(sniffTextureContainer(encoded.data), container);
  const decoded = await textureCodecFacade.decodePreview(container, encoded.data);
  assert.equal(decoded.width, 16);
  assert.equal(decoded.height, 16);
  console.log('[PACK PASS]', container, encoded.data.byteLength, 'bytes');
}

const minimal = createTextureCodecFacade({ codecs: [createAstcCodec()] });
const astcOnly = await minimal.encode('astc', image, { blockX: 4, blockY: 4 });
assert.equal(sniffTextureContainer(astcOnly.data), 'astc');
const decodeOnly = new TextureDecodeFacade({ decoders: [createAstcDecoder()] });
const decodedAstcOnly = await decodeOnly.decodeAuto(astcOnly.data);
assert.equal(decodedAstcOnly.width, 16);
assert.equal(decodedAstcOnly.height, 16);
assert.equal(typeof decompressEtc, 'function');
assert.equal(textureDecodeFacade.getRegisteredContainers().length, 8);
console.log('[PACK PASS] tree-shakeable texture-codec/codecs/astc + decoders/* + decompressors/*');
`;
  fs.writeFileSync(path.join(consumerDir, 'smoke.mjs'), consumerScript, 'utf8');

  console.log(`Installing packed tarball into isolated dir: ${consumerDir}`);
  run(npmCmd, ['install', '--no-audit', '--no-fund', '--offline'], consumerDir);

  const output = execFileSync(process.execPath, ['smoke.mjs'], {
    cwd: consumerDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  console.log(output.trim());
  console.log('Isolated tarball consumer verification PASSED.');
} catch (error) {
  if (error.stdout) console.error(error.stdout);
  if (error.stderr) console.error(error.stderr);
  throw error;
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
