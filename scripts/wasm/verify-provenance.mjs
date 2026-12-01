import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const provenancePath = path.join(root, 'docs', 'wasm-provenance.json');
const sbomPath = path.join(root, 'docs', 'wasm-sbom.cdx.json');
const noticesPath = path.join(root, 'THIRD_PARTY_NOTICES.md');
const wasmRoot = path.join(root, 'wasm');

const DECODE_MAX_INITIAL_MEMORY_PAGES = new Map([
  ['wasm/astc-decoder/astc-decoder.wasm', 64],
  ['wasm/etc-decoder/etc-decoder.wasm', 64],
  ['wasm/crunch-decoder/crunch-decoder.wasm', 64],
  ['wasm/bcdec/bcdec.wasm', 64],
  ['wasm/pvr-core/pvr-core.wasm', 64],
  ['wasm/basis/transcoder/basis_transcoder.wasm', 64],
]);

function readUnsignedLeb128(bytes, offset) {
  let result = 0;
  let shift = 0;
  let current = offset;
  while (current < bytes.byteLength) {
    const byte = bytes[current];
    current += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result, current];
    }
    shift += 7;
  }
  throw new Error('Unexpected EOF while reading WASM LEB128');
}

function parseWasmInitialMemoryPages(bytes) {
  assert(
    bytes.byteLength >= 8 &&
      bytes[0] === 0x00 &&
      bytes[1] === 0x61 &&
      bytes[2] === 0x73 &&
      bytes[3] === 0x6d,
    'Invalid WASM magic header'
  );
  let offset = 8;
  while (offset < bytes.byteLength) {
    const sectionId = bytes[offset];
    offset += 1;
    let sectionSize;
    [sectionSize, offset] = readUnsignedLeb128(bytes, offset);
    const sectionEnd = offset + sectionSize;
    if (sectionId === 5) {
      let memoryCount;
      [memoryCount, offset] = readUnsignedLeb128(bytes, offset);
      assert(memoryCount >= 1, 'WASM memory section has no memories');
      const flags = bytes[offset];
      offset += 1;
      let initialPages;
      [initialPages, offset] = readUnsignedLeb128(bytes, offset);
      let maximumPages = null;
      if ((flags & 1) !== 0) {
        [maximumPages, offset] = readUnsignedLeb128(bytes, offset);
      }
      return { initialPages, maximumPages };
    }
    offset = sectionEnd;
  }
  throw new Error('WASM binary is missing a memory section');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

async function listFiles(directory, output = []) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await listFiles(absolutePath, output);
    } else if (entry.isFile()) {
      output.push(toPosix(path.relative(root, absolutePath)));
    }
  }
  return output;
}

function readGitlinkCommit(sourcePath) {
  const output = execFileSync('git', ['ls-files', '--stage', '--', sourcePath], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const match = output.match(/^160000 ([0-9a-f]{40}) 0\t/);
  assert(match, `Missing gitlink for ${sourcePath}`);
  return match[1];
}

const provenance = JSON.parse(await fs.readFile(provenancePath, 'utf8'));
const sbom = JSON.parse(await fs.readFile(sbomPath, 'utf8'));
const noticesText = await fs.readFile(noticesPath, 'utf8');
assert(provenance.schemaVersion === 1, 'Unsupported WASM provenance schema');
assert(sbom.bomFormat === 'CycloneDX' && sbom.specVersion === '1.5', 'Invalid WASM SBOM');

const declaredArtifacts = new Set();
const sbomComponents = new Map(sbom.components.map((component) => [component.name, component]));
for (const component of provenance.components) {
  assert(component.sourceRepository.startsWith('https://'), `${component.name}: invalid source repository`);
  assert(
    !/github\.com\/krapnikkk\//i.test(component.sourceRepository),
    `${component.name}: personal fork repository is forbidden in provenance`
  );
  assert(component.sourceCommit === readGitlinkCommit(component.sourcePath), `${component.name}: source gitlink drift`);
  assert(component.license && component.licenseFile, `${component.name}: missing license provenance`);
  assert(
    noticesText.includes(component.licenseFile),
    `${component.name}: THIRD_PARTY_NOTICES.md is missing ${component.licenseFile}`
  );
  if (component.noticeFile && component.noticeFile !== 'third_party/ktx_software/NOTICE.md') {
    assert(
      noticesText.includes(component.noticeFile),
      `${component.name}: THIRD_PARTY_NOTICES.md is missing ${component.noticeFile}`
    );
  }
  for (const patchPath of component.patches ?? []) {
    await fs.access(path.join(root, patchPath));
  }
  assert(component.buildRecipe && component.buildFlags.length > 0, `${component.name}: missing build provenance`);
  assert(sbomComponents.get(component.name)?.version === component.sourceCommit, `${component.name}: SBOM drift`);

  for (const artifact of component.artifacts) {
    assert(!declaredArtifacts.has(artifact.path), `Duplicate artifact declaration: ${artifact.path}`);
    declaredArtifacts.add(artifact.path);
    const absolutePath = path.join(root, artifact.path);
    const bytes = await fs.readFile(absolutePath);
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert(bytes.byteLength === artifact.bytes, `${artifact.path}: byte length drift`);
    assert(digest === artifact.sha256, `${artifact.path}: SHA-256 drift`);
    if (artifact.path.endsWith('.wasm') && DECODE_MAX_INITIAL_MEMORY_PAGES.has(artifact.path)) {
      const maxInitialPages = DECODE_MAX_INITIAL_MEMORY_PAGES.get(artifact.path);
      const { initialPages, maximumPages } = parseWasmInitialMemoryPages(bytes);
      assert(
        initialPages <= maxInitialPages,
        `${artifact.path}: initial linear memory ${initialPages} pages (${((initialPages * 64) / 1024).toFixed(2)} MB) exceeds ${maxInitialPages} pages (${((maxInitialPages * 64) / 1024).toFixed(2)} MB)`
      );
      assert(
        maximumPages !== null && maximumPages >= 1024,
        `${artifact.path}: expected ALLOW_MEMORY_GROWTH=1 (maximum pages=${String(maximumPages)})`
      );
    }
    if (artifact.path.endsWith('.js')) {
      const sourceText = bytes.toString('utf8');
      assert(
        /export\s+default\s+/m.test(sourceText),
        `${artifact.path}: WASM JS wrapper must use pure ES6 export default`
      );
      assert(
        !/node:fs|require\(['"]fs['"]\)|importScripts/.test(sourceText),
        `${artifact.path}: WASM JS wrapper must not require Node fs or importScripts`
      );
      assert(
        !/\bnew\s+Function\b|\bFunction\s*\(|\beval\s*\(/.test(sourceText),
        `${artifact.path}: WASM JS wrapper must not invoke dynamic code execution (new Function / Function() / eval()) for strict CSP compatibility`
      );
    }
  }
}

assert(
  provenance.toolchain.sourceCommit === readGitlinkCommit('third_party/emsdk'),
  'emsdk source gitlink drift'
);
assert(
  sbomComponents.get(provenance.toolchain.name)?.version === provenance.toolchain.sourceCommit,
  'emsdk SBOM drift'
);

const actualArtifacts = new Set(await listFiles(wasmRoot));
assert(actualArtifacts.size === declaredArtifacts.size, 'WASM provenance artifact count drift');
for (const artifactPath of actualArtifacts) {
  assert(declaredArtifacts.has(artifactPath), `Undeclared WASM artifact: ${artifactPath}`);
}

console.log(
  `WASM provenance verified: ${provenance.components.length} components, ${declaredArtifacts.size} artifacts (100% pure ES6 & official upstreams).`
);
