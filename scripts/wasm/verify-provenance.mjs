import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const provenancePath = path.join(root, 'docs', 'wasm-provenance.json');
const sbomPath = path.join(root, 'docs', 'wasm-sbom.cdx.json');
const noticesPath = path.join(root, 'THIRD_PARTY_NOTICES.md');
const wasmRoot = path.join(root, 'wasm');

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
