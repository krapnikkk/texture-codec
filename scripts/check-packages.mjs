import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.join(root, '.tmp', `pkg-lint-${process.pid}`);
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

function runCommand(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
}

fs.rmSync(packDir, { recursive: true, force: true });
fs.mkdirSync(packDir, { recursive: true });

let failures = 0;

try {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  console.log(`\n=== Checking ${pkgJson.name}@${pkgJson.version} ===`);

  runCommand(pnpmCmd, ['pack', '--pack-destination', packDir], root);
  const tarballs = fs.readdirSync(packDir).filter((file) => file.endsWith('.tgz'));
  if (tarballs.length !== 1) {
    throw new Error(`Expected 1 tarball for ${pkgJson.name}, found ${tarballs.length}`);
  }
  const tgzPath = path.join(packDir, tarballs[0]);
  const tgzSizeMb = (fs.statSync(tgzPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Packed: ${tarballs[0]} (${tgzSizeMb} MB)`);

  try {
    const publintOut = runCommand(
      pnpmCmd,
      ['exec', 'publint', 'run', '--strict', tgzPath],
      root
    );
    if (publintOut.trim()) console.log(publintOut.trim());
    console.log('  [PASS] publint --strict');
  } catch (error) {
    failures += 1;
    console.error(`  [FAIL] publint --strict for ${pkgJson.name}`);
    if (error.stdout) console.error(error.stdout);
    if (error.stderr) console.error(error.stderr);
  }

  try {
    const attwOut = runCommand(
      pnpmCmd,
      ['exec', 'attw', tgzPath, '--profile', 'esm-only', '--no-emoji'],
      root
    );
    if (attwOut.trim()) console.log(attwOut.trim());
    console.log('  [PASS] attw --profile esm-only');
  } catch (error) {
    failures += 1;
    console.error(`  [FAIL] attw --profile esm-only for ${pkgJson.name}`);
    if (error.stdout) console.error(error.stdout);
    if (error.stderr) console.error(error.stderr);
  }
} finally {
  fs.rmSync(packDir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\nPackage checks failed with ${failures} error(s).`);
  process.exit(1);
}

console.log('\ntexture-codec passed publint (--strict) and attw (--profile esm-only).');
