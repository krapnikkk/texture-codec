import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const policyPath = path.join(root, 'docs', 'wasm-frozen-codecs.json');
const provenancePath = path.join(root, 'docs', 'wasm-provenance.json');
const sbomPath = path.join(root, 'docs', 'wasm-sbom.cdx.json');
const gitmodulesPath = path.join(root, '.gitmodules');
const expectedFrozenCodecs = new Set(['bcnenc', 'crunch', 'pvrtc_compressor']);
const expectedTriggers = new Set([
  'critical-security-fix',
  'emsdk-build-breakage',
  'certified-correctness-fix',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertCommit(value, label) {
  assert(/^[0-9a-f]{40}$/.test(value), `${label}: expected a full Git commit`);
}

function normalizeGitUrl(url) {
  return String(url ?? '').trim().replace(/\.git$/i, '');
}

function readGitlinkCommit(sourcePath) {
  const output = execFileSync('git', ['ls-files', '--stage', '--', sourcePath], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const match = output.match(/^160000 ([0-9a-f]{40}) 0\t/);
  assert(match, `${sourcePath}: missing gitlink`);
  return match[1];
}

function parseGitmodules(text) {
  const modules = new Map();
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const section = line.match(/^\[submodule "(.+)"\]$/);
    if (section) {
      current = {};
      modules.set(section[1], current);
      continue;
    }
    const property = line.match(/^\s*([a-z]+)\s*=\s*(.+)$/);
    if (current && property) current[property[1]] = property[2];
  }
  return modules;
}

const [policy, provenance, sbom, gitmodulesText] = await Promise.all([
  fs.readFile(policyPath, 'utf8').then(JSON.parse),
  fs.readFile(provenancePath, 'utf8').then(JSON.parse),
  fs.readFile(sbomPath, 'utf8').then(JSON.parse),
  fs.readFile(gitmodulesPath, 'utf8'),
]);

assert(policy.schemaVersion === 2, 'Unsupported frozen codec policy schema');
assert(policy.policy === 'frozen-legacy-codec-v2', 'Unexpected frozen codec policy');
assert(policy.reviewCadence === 'event-driven-only', 'Frozen codecs must not have a periodic update cadence');
assert(
  policy.allowedChangeTriggers.length === expectedTriggers.size &&
    policy.allowedChangeTriggers.every((trigger) => expectedTriggers.has(trigger)),
  'Frozen codec change triggers drifted'
);

assert(!/github\.com\/krapnikkk\//i.test(gitmodulesText), '.gitmodules must not reference personal fork repositories');

const gitmodules = parseGitmodules(gitmodulesText);
const provenanceComponents = new Map(
  provenance.components.map((component) => [component.name, component])
);
const sbomComponents = new Map(sbom.components.map((component) => [component.name, component]));
const actualFrozenCodecs = new Set(policy.repositories.map((repository) => repository.name));
assert(
  actualFrozenCodecs.size === expectedFrozenCodecs.size &&
    [...actualFrozenCodecs].every((name) => expectedFrozenCodecs.has(name)),
  'Frozen codec inventory drifted'
);

let verifiedPatchFiles = 0;
let verifiedNativeSources = 0;

for (const repository of policy.repositories) {
  const label = repository.name;
  assert(repository.lifecycle === 'frozen', `${label}: lifecycle must remain frozen`);
  assert(repository.updateFrequency === 'event-driven-only', `${label}: periodic updates are forbidden`);
  assert(repository.sourcePath === `third_party/${label}`, `${label}: unexpected source path`);
  assert(repository.sourceRepository.startsWith('https://'), `${label}: invalid source repository`);
  assert(repository.officialUpstream.startsWith('https://'), `${label}: invalid official upstream`);
  assert(
    normalizeGitUrl(repository.sourceRepository) === normalizeGitUrl(repository.officialUpstream),
    `${label}: frozen codec must pin official upstream directly instead of a personal fork`
  );
  assertCommit(repository.upstreamBase, `${label} upstream base`);
  assertCommit(repository.frozenCommit, `${label} frozen pin`);
  assert(
    repository.frozenCommit === repository.upstreamBase,
    `${label}: frozen pin must match official upstreamBase (keep changes in scripts/wasm/patches/ or native/)`
  );

  for (const patchFile of repository.localPatchFiles ?? []) {
    await fs.access(path.join(root, patchFile));
    verifiedPatchFiles += 1;
  }
  assert(
    Array.isArray(repository.localNativeSources) && repository.localNativeSources.length > 0,
    `${label}: missing local native adapter declaration`
  );
  for (const nativeFile of repository.localNativeSources) {
    await fs.access(path.join(root, nativeFile));
    verifiedNativeSources += 1;
  }

  const gitmodule = gitmodules.get(repository.sourcePath);
  assert(gitmodule, `${label}: missing .gitmodules entry`);
  assert(gitmodule.path === repository.sourcePath, `${label}: .gitmodules path drift`);
  assert(
    normalizeGitUrl(gitmodule.url) === normalizeGitUrl(repository.officialUpstream),
    `${label}: .gitmodules URL drift`
  );
  assert(!gitmodule.branch, `${label}: frozen repositories must not track a branch`);
  assert(readGitlinkCommit(repository.sourcePath) === repository.frozenCommit, `${label}: gitlink drift`);

  const provenanceComponent = provenanceComponents.get(label);
  assert(provenanceComponent?.sourceCommit === repository.frozenCommit, `${label}: provenance pin drift`);
  assert(
    normalizeGitUrl(provenanceComponent?.sourceRepository) === normalizeGitUrl(repository.officialUpstream),
    `${label}: provenance repository URL drift`
  );
  assert(provenanceComponent?.lifecycle === 'frozen', `${label}: provenance lifecycle drift`);

  const sbomComponent = sbomComponents.get(label);
  const sbomProperties = new Map(
    (sbomComponent?.properties ?? []).map((property) => [property.name, property.value])
  );
  assert(sbomComponent?.version === repository.frozenCommit, `${label}: SBOM pin drift`);
  assert(
    sbomProperties.get('texture-compression-online.lifecycle') === 'frozen',
    `${label}: SBOM lifecycle drift`
  );
  assert(
    sbomProperties.get('texture-compression-online.upstream-base') === repository.upstreamBase,
    `${label}: SBOM upstream base drift`
  );
}

console.log(
  `Frozen codec policy verified: ${policy.repositories.length} official upstream pins, ` +
    `${verifiedPatchFiles} in-repo patches, ${verifiedNativeSources} native adapters.`
);
