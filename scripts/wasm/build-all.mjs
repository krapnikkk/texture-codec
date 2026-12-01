import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wasmRoot = path.join(root, 'wasm');
const isWindows = process.platform === 'win32';
const dryRun = process.argv.includes('--dry-run');
const cleanOnly = process.argv.includes('--clean');
const mode = process.argv.includes('--dev') ? 'Debug' : 'Release';
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const onlyTargets = onlyArg
  ? new Set(onlyArg.slice('--only='.length).split(',').map((item) => item.trim()).filter(Boolean))
  : null;
const plannedDirectories = new Set();
const pinnedEmscriptenRoot = path.join(root, 'third_party', 'emsdk', 'upstream', 'emscripten');
const pinnedEmsdkPython = path.join(
  root,
  'third_party',
  'emsdk',
  'python',
  '3.13.3_64bit',
  'python.exe'
);
const pinnedEmConfig = path.join(root, 'third_party', 'emsdk', '.emscripten');

function shouldBuild(targetName) {
  return !onlyTargets || onlyTargets.has(targetName);
}

function ensurePinnedEmscriptenWindowsLaunchers() {
  if (!isWindows || dryRun || fs.existsSync(path.join(pinnedEmscriptenRoot, 'emcc.exe'))) return;

  requirePath(path.relative(root, pinnedEmsdkPython));
  const launchers = new Map([
    ['emcc', 'emcc.py'],
    ['em++', 'em++.py'],
    ['emnm', path.join('tools', 'emnm.py')],
    ['emar', 'emar.py'],
    ['emranlib', 'emranlib.py'],
    ['emscan-deps', 'emscan-deps.py'],
    ['em-config', 'em-config.py'],
  ]);
  const pythonPath = path.relative(pinnedEmscriptenRoot, pinnedEmsdkPython).split(path.sep).join('\\');

  for (const [launcher, script] of launchers) {
    const scriptPath = path.join(pinnedEmscriptenRoot, script);
    const launcherPath = path.join(pinnedEmscriptenRoot, `${launcher}.bat`);
    requirePath(path.relative(root, scriptPath));
    if (fs.existsSync(launcherPath)) continue;

    const relativeScript = script.split(path.sep).join('\\');
    fs.writeFileSync(
      launcherPath,
      `@echo off\r\n"%~dp0${pythonPath}" "%~dp0${relativeScript}" %*\r\n`,
      'utf8'
    );
  }

  console.log('> generated pinned Emscripten Windows launchers');
}

function withinRoot(relativePath) {
  const absolutePath = path.resolve(root, relativePath);
  if (!absolutePath.startsWith(`${path.resolve(root)}${path.sep}`)) {
    throw new Error(`Refusing path outside repository: ${relativePath}`);
  }
  return absolutePath;
}

function removeDirectory(relativePath) {
  const absolutePath = withinRoot(relativePath);
  if (!dryRun) fs.rmSync(absolutePath, { recursive: true, force: true });
}

function ensureDirectory(relativePath) {
  const absolutePath = withinRoot(relativePath);
  const repositoryRoot = path.resolve(root);
  for (
    let plannedPath = absolutePath;
    plannedPath.startsWith(`${repositoryRoot}${path.sep}`);
    plannedPath = path.dirname(plannedPath)
  ) {
    plannedDirectories.add(plannedPath);
  }
  if (!dryRun) fs.mkdirSync(absolutePath, { recursive: true });
  return absolutePath;
}

function requirePath(relativePath) {
  const absolutePath = withinRoot(relativePath);
  if (fs.existsSync(absolutePath)) return absolutePath;
  const normalized = relativePath.replace(/\\/g, '/');
  if (dryRun && normalized.startsWith('third_party/')) {
    const submoduleMount = normalized.split('/').slice(0, 2).join('/');
    if (fs.existsSync(withinRoot(submoduleMount))) {
      return absolutePath;
    }
  }
  throw new Error(`Missing build input: ${relativePath}`);
}

function copyTree(sourceRelative, destinationRelative) {
  const sourceAbsolute = requirePath(sourceRelative);
  const destinationAbsolute = ensureDirectory(destinationRelative);
  console.log(`> stage ${sourceRelative} -> ${destinationRelative}`);
  if (dryRun) return;
  fs.cpSync(sourceAbsolute, destinationAbsolute, {
    recursive: true,
    filter: (item) => path.basename(item) !== '.git',
  });
}

function applyUnifiedPatch(targetRootRelative, patchRelative) {
  const patchAbsolute = requirePath(patchRelative);
  const targetRootAbsolute = withinRoot(targetRootRelative);
  console.log(`> patch ${targetRootRelative} < ${patchRelative}`);
  if (dryRun) return;

  const patchLines = fs.readFileSync(patchAbsolute, 'utf8').replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let patchedFiles = 0;

  while (i < patchLines.length) {
    if (!patchLines[i].startsWith('--- ')) {
      i += 1;
      continue;
    }
    const oldHeader = patchLines[i];
    const newHeader = patchLines[i + 1] ?? '';
    if (!newHeader.startsWith('+++ ')) {
      throw new Error(`Invalid patch header in ${patchRelative} at line ${i + 1}: ${oldHeader}`);
    }
    const relativeTarget = newHeader.slice(4).trim().replace(/^b\//, '');
    const filePath = path.resolve(targetRootAbsolute, relativeTarget);
    if (!filePath.startsWith(`${targetRootAbsolute}${path.sep}`)) {
      throw new Error(`Patch target escapes staging directory: ${relativeTarget}`);
    }
    if (!fs.existsSync(filePath)) {
      throw new Error(`Patch target missing: ${toRelative(filePath)} (from ${patchRelative})`);
    }

    const originalContent = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    const sourceLines = originalContent.split('\n');
    const hadTrailingNewline = originalContent.endsWith('\n');
    if (hadTrailingNewline) sourceLines.pop();

    i += 2;
    const hunks = [];
    while (i < patchLines.length && !patchLines[i].startsWith('diff --git ') && !patchLines[i].startsWith('--- ')) {
      if (!patchLines[i].startsWith('@@ ')) {
        i += 1;
        continue;
      }
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(patchLines[i]);
      if (!match) {
        throw new Error(`Malformed hunk header in ${patchRelative}: ${patchLines[i]}`);
      }
      const oldStart = Number.parseInt(match[1], 10);
      i += 1;
      const body = [];
      while (
        i < patchLines.length &&
        !patchLines[i].startsWith('@@ ') &&
        !patchLines[i].startsWith('diff --git ') &&
        !patchLines[i].startsWith('--- ')
      ) {
        const line = patchLines[i];
        if (line === '' && i === patchLines.length - 1) {
          i += 1;
          break;
        }
        if (line.startsWith('\\ No newline')) {
          i += 1;
          continue;
        }
        body.push(line);
        i += 1;
      }
      hunks.push({ oldStart, body });
    }

    if (hunks.length === 0) {
      throw new Error(`No hunks found for ${relativeTarget} in ${patchRelative}`);
    }

    const outputLines = [];
    let cursor = 0;

    for (const hunk of hunks) {
      const expectedLines = hunk.body
        .filter((line) => line.startsWith(' ') || line.startsWith('-'))
        .map((line) => line.slice(1));

      const preferredStart = Math.max(0, hunk.oldStart - 1);
      const matchesAt = (startIndex) => {
        if (startIndex < cursor || startIndex + expectedLines.length > sourceLines.length) {
          return false;
        }
        for (let k = 0; k < expectedLines.length; k += 1) {
          if (sourceLines[startIndex + k] !== expectedLines[k]) {
            return false;
          }
        }
        return true;
      };

      let matchIndex = -1;
      if (matchesAt(preferredStart)) {
        matchIndex = preferredStart;
      } else {
        for (let delta = 1; delta <= 20; delta += 1) {
          if (matchesAt(preferredStart + delta)) {
            matchIndex = preferredStart + delta;
            break;
          }
          if (matchesAt(preferredStart - delta)) {
            matchIndex = preferredStart - delta;
            break;
          }
        }
      }

      if (matchIndex < 0) {
        throw new Error(
          `Failed to apply hunk at line ${hunk.oldStart} of ${relativeTarget} (${patchRelative})`
        );
      }

      while (cursor < matchIndex) {
        outputLines.push(sourceLines[cursor]);
        cursor += 1;
      }

      for (const line of hunk.body) {
        const prefix = line[0];
        const content = line.slice(1);
        if (prefix === ' ') {
          outputLines.push(sourceLines[cursor]);
          cursor += 1;
        } else if (prefix === '-') {
          cursor += 1;
        } else if (prefix === '+') {
          outputLines.push(content);
        } else {
          throw new Error(`Unexpected diff line in ${patchRelative}: ${line}`);
        }
      }
    }

    while (cursor < sourceLines.length) {
      outputLines.push(sourceLines[cursor]);
      cursor += 1;
    }

    const updatedContent = outputLines.join('\n') + (hadTrailingNewline ? '\n' : '');
    fs.writeFileSync(filePath, updatedContent, 'utf8');
    patchedFiles += 1;
  }

  if (patchedFiles === 0) {
    throw new Error(`Patch ${patchRelative} did not modify any files`);
  }
}

function run(command, args, cwdRelative) {
  const workingDirectory = withinRoot(cwdRelative);
  if (!fs.existsSync(workingDirectory) && !plannedDirectories.has(workingDirectory)) {
    throw new Error(`Missing build directory: ${cwdRelative}`);
  }
  console.log(`> ${command} ${args.join(' ')}`);
  if (dryRun) return;
  const emscriptenPythonTool =
    isWindows && (command === 'emcc' || command === 'em++' || command === 'emcmake')
      ? path.join(pinnedEmscriptenRoot, `${command}.py`)
      : null;
  const executable = emscriptenPythonTool ? pinnedEmsdkPython : command;
  const executableArgs = emscriptenPythonTool ? [emscriptenPythonTool, ...args] : args;
  if (emscriptenPythonTool) {
    requirePath(path.relative(root, pinnedEmsdkPython));
    requirePath(path.relative(root, emscriptenPythonTool));
    requirePath(path.relative(root, pinnedEmConfig));
  }
  const result = spawnSync(executable, executableArgs, {
    cwd: workingDirectory,
    stdio: 'inherit',
    shell: false,
    env: emscriptenPythonTool
      ? { ...process.env, EM_CONFIG: pinnedEmConfig }
      : process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with code ${result.status}`);
}

function publish(codec, sourceDirectory, jsName, wasmName, destinationDirectory = codec) {
  const outputDirectory = path.join(wasmRoot, destinationDirectory);
  console.log(`> publish ${codec} -> ${toRelative(outputDirectory)}`);
  if (dryRun) {
    const plannedSourceDirectory = withinRoot(sourceDirectory);
    if (
      !fs.existsSync(plannedSourceDirectory) &&
      !plannedDirectories.has(plannedSourceDirectory)
    ) {
      throw new Error(`Missing build input: ${sourceDirectory}`);
    }
    return;
  }
  const sourceJs = requirePath(path.join(sourceDirectory, jsName));
  const sourceWasm = requirePath(path.join(sourceDirectory, wasmName));
  fs.rmSync(outputDirectory, { recursive: true, force: true });
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.copyFileSync(sourceJs, path.join(outputDirectory, jsName));
  fs.copyFileSync(sourceWasm, path.join(outputDirectory, wasmName));
}

function toRelative(absolutePath) {
  return path.relative(root, absolutePath).split(path.sep).join('/');
}

function toPosix(absolutePath) {
  return absolutePath.split(path.sep).join('/');
}

function cleanPublishedArtifacts() {
  for (const directory of ['astc', 'astc-decoder', 'bcdec', 'bcnenc', 'crunch', 'crunch-decoder', 'etc', 'etc-decoder', 'ktx2', 'pvr-core', 'pvrtc', 'pvrtc1-2bpp']) {
    removeDirectory(path.join('wasm', directory));
  }
  removeDirectory(path.join('wasm', 'basis', 'encoder'));
  removeDirectory(path.join('wasm', 'basis', 'transcoder'));
}

if (cleanOnly) {
  cleanPublishedArtifacts();
  console.log(dryRun ? 'WASM clean plan validated.' : 'Published WASM artifacts cleaned.');
  process.exit(0);
}

requirePath('third_party/emsdk');
ensurePinnedEmscriptenWindowsLaunchers();
ensureDirectory('wasm');

const optimizationFlags = mode === 'Debug'
  ? ['-O0', '-g', '-sASSERTIONS=1', '-sSAFE_HEAP=1']
  : ['-O3', '-flto'];

if (shouldBuild('astc')) {
  removeDirectory('.tmp/wasm-build/astc');
  ensureDirectory('.tmp/wasm-build/astc');
  run(
    'emcmake',
    [
      'cmake',
      '../../../scripts/wasm/native/astc',
      `-DASTCENC_SOURCE_DIR=${toPosix(requirePath('third_party/astc_encoder'))}`,
      `-DCMAKE_BUILD_TYPE=${mode}`,
    ],
    '.tmp/wasm-build/astc'
  );
  run('cmake', ['--build', '.', '--config', mode], '.tmp/wasm-build/astc');
  publish('astc_encoder', '.tmp/wasm-build/astc', 'astcenc.js', 'astcenc.wasm', 'astc');
}

if (shouldBuild('astc-decoder')) {
  removeDirectory('.tmp/wasm-build/astc-decoder');
  ensureDirectory('.tmp/wasm-build/astc-decoder');
  run(
    'emcmake',
    [
      'cmake',
      '../../../scripts/wasm/native/astc-decoder',
      `-DASTCENC_SOURCE_DIR=${toPosix(requirePath('third_party/astc_encoder'))}`,
      `-DCMAKE_BUILD_TYPE=${mode}`,
    ],
    '.tmp/wasm-build/astc-decoder'
  );
  run('cmake', ['--build', '.', '--config', mode], '.tmp/wasm-build/astc-decoder');
  publish('astc_decoder', '.tmp/wasm-build/astc-decoder', 'astc-decoder.js', 'astc-decoder.wasm', 'astc-decoder');
}

if (shouldBuild('etc')) {
  removeDirectory('.tmp/wasm-build/etc');
  ensureDirectory('.tmp/wasm-build/etc');
  copyTree('third_party/etc2comp/EtcLib', '.tmp/wasm-build/etc/etc2comp/EtcLib');
  applyUnifiedPatch(
    '.tmp/wasm-build/etc/etc2comp',
    'scripts/wasm/patches/etc2comp/0001-emscripten-single-thread-and-signed-eac.patch'
  );
  copyTree('third_party/detex', '.tmp/wasm-build/etc/detex');
  applyUnifiedPatch(
    '.tmp/wasm-build/etc/detex',
    'scripts/wasm/patches/detex/0001-signed-eac-base-minus128.patch'
  );

  const detexObjects = ['clamp', 'decompress-etc', 'decompress-eac'].map((name) => {
    const objectFile = `detex_${name}.o`;
    run(
      'emcc',
      [
        '-c',
        `detex/${name}.c`,
        '-Idetex',
        '-std=c99',
        ...optimizationFlags,
        '-o',
        objectFile,
      ],
      '.tmp/wasm-build/etc'
    );
    return objectFile;
  });

  const etc2compSources = [
    'etc2comp/EtcLib/Etc/Etc.cpp',
    'etc2comp/EtcLib/Etc/EtcFilter.cpp',
    'etc2comp/EtcLib/Etc/EtcImage.cpp',
    'etc2comp/EtcLib/Etc/EtcMath.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_ETC1.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_R11.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_RG11.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_RGB8.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_RGB8A1.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcBlock4x4Encoding_RGBA8.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcDifferentialTrys.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcIndividualTrys.cpp',
    'etc2comp/EtcLib/EtcCodec/EtcSortedBlockList.cpp',
  ];

  run(
    'em++',
    [
      '../../../scripts/wasm/native/etc/etc_api.cpp',
      ...etc2compSources,
      ...detexObjects,
      '-Ietc2comp/EtcLib/Etc',
      '-Ietc2comp/EtcLib/EtcCodec',
      '-Idetex',
      '-std=c++17',
      '-DNDEBUG',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createETCModule',
      '-sENVIRONMENT=web,worker',
      '-sMALLOC=emmalloc',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_tco_etc_encode_rgba8","_tco_etc_encode_rgba32f","_tco_etc_decode_rgba8","_tco_etc_decode_eac_snorm_rgba32f"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAPF32"]',
      '-o',
      'etc.js',
    ],
    '.tmp/wasm-build/etc'
  );
  publish('etc', '.tmp/wasm-build/etc', 'etc.js', 'etc.wasm');
}

if (shouldBuild('etc-decoder')) {
  removeDirectory('.tmp/wasm-build/etc-decoder');
  ensureDirectory('.tmp/wasm-build/etc-decoder');
  copyTree('third_party/detex', '.tmp/wasm-build/etc-decoder/detex');
  applyUnifiedPatch(
    '.tmp/wasm-build/etc-decoder/detex',
    'scripts/wasm/patches/detex/0001-signed-eac-base-minus128.patch'
  );

  const detexObjects = ['clamp', 'decompress-etc', 'decompress-eac'].map((name) => {
    const objectFile = `detex_${name}.o`;
    run(
      'emcc',
      [
        '-c',
        `detex/${name}.c`,
        '-Idetex',
        '-std=c99',
        ...optimizationFlags,
        '-o',
        objectFile,
      ],
      '.tmp/wasm-build/etc-decoder'
    );
    return objectFile;
  });

  run(
    'em++',
    [
      '../../../scripts/wasm/native/etc/etc_api.cpp',
      ...detexObjects,
      '-Idetex',
      '-DTCO_ETC_DECODE_ONLY',
      '-std=c++17',
      '-DNDEBUG',
      '-fno-exceptions',
      '-fno-rtti',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sINITIAL_MEMORY=2097152',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createETCDecoderModule',
      '-sENVIRONMENT=web,worker',
      '-sMALLOC=emmalloc',
      '-sDYNAMIC_EXECUTION=0',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_tco_etc_decode_rgba8","_tco_etc_decode_eac_snorm_rgba32f"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAPF32"]',
      '-o',
      'etc-decoder.js',
    ],
    '.tmp/wasm-build/etc-decoder'
  );
  publish('detex', '.tmp/wasm-build/etc-decoder', 'etc-decoder.js', 'etc-decoder.wasm', 'etc-decoder');
}

if (shouldBuild('bcnenc')) {
  requirePath('third_party/bcnenc');
  requirePath('third_party/bc6h_enc');
  removeDirectory('.tmp/wasm-build/bcnenc');
  ensureDirectory('.tmp/wasm-build/bcnenc');
  run(
    'em++',
    [
      '../../../scripts/wasm/native/bcn/bcn_wrapper.cpp',
      '../../../scripts/wasm/native/bcn_api.cpp',
      '-I../../../third_party/bcnenc',
      '-I../../../third_party/bc6h_enc',
      '-DRGBCX_IMPLEMENTATION',
      ...optimizationFlags,
      '-sWASM=1',
      '-sEXPORTED_FUNCTIONS=["_init","_encode_bc1_level","_encode_bc1_flags","_encode_bc1_solid_block","_encode_bc2_level","_encode_bc2_flags","_encode_bc3_level","_encode_bc3_flags","_encode_bc4","_encode_bc5","_unpack_bc1","_unpack_bc4","_allocate","_deallocate","_get_min_level","_get_max_level","_get_default_total_orderings","_get_bc1_ideal_mode","_get_bc1_nvidia_mode","_get_bc1_amd_mode","_get_bc1_ideal_round4_mode","_encode_bc1_image","_encode_bc2_image","_encode_bc3_image","_encode_bc4_image","_encode_bc5_image","_decode_bc1_image","_decode_bc4_image","_init_bc7","_encode_bc7_image","_decode_bc7_image","_encode_bc6h_image","_decode_bc6h_image","_tco_bcn_encode_bc6h_ufloat_rgba32f","_tco_bcn_encode_bc6h_sfloat_rgba32f","_malloc","_free"]',
      '-sEXPORTED_RUNTIME_METHODS=["ccall","cwrap","getValue","setValue","HEAPU8","HEAP8","HEAPU16","HEAP16","HEAPU32","HEAP32"]',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=BCNModule',
      '-sENVIRONMENT=web,worker',
      '-sINITIAL_MEMORY=16777216',
      '-o',
      'bcn.js',
    ],
    '.tmp/wasm-build/bcnenc'
  );
  publish('bcnenc', '.tmp/wasm-build/bcnenc', 'bcn.js', 'bcn.wasm');
}

if (shouldBuild('bcdec')) {
  requirePath('third_party/bcdec');
  removeDirectory('.tmp/wasm-build/bcdec');
  ensureDirectory('.tmp/wasm-build/bcdec');
  run(
    'em++',
    [
      '../../../scripts/wasm/native/bcdec_api.cpp',
      '-I../../../third_party/bcdec',
      '-std=c++17',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sINITIAL_MEMORY=2097152',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createBCDECModule',
      '-sENVIRONMENT=web,worker',
      '-sMALLOC=emmalloc',
      '-sDYNAMIC_EXECUTION=0',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_tco_bcdec_decode_snorm_rgba32f","_tco_bcdec_decode_bc7_rgba8","_tco_bcdec_decode_unorm_rgba8","_tco_bcdec_decode_bc6h_ufloat_rgba32f","_tco_bcdec_decode_bc6h_sfloat_rgba32f"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAPF32"]',
      '-o',
      'bcdec.js',
    ],
    '.tmp/wasm-build/bcdec'
  );
  publish('bcdec', '.tmp/wasm-build/bcdec', 'bcdec.js', 'bcdec.wasm');
}

if (shouldBuild('pvrtc')) {
  removeDirectory('.tmp/wasm-build/pvrtc');
  ensureDirectory('.tmp/wasm-build/pvrtc');
  copyTree('third_party/pvrtc_compressor', '.tmp/wasm-build/pvrtc/src');
  applyUnifiedPatch(
    '.tmp/wasm-build/pvrtc/src',
    'scripts/wasm/patches/pvrtc_compressor/0001-include-bitmap.patch'
  );
  run(
    'em++',
    [
      '../../../scripts/wasm/native/pvrtc/bindings.cpp',
      'src/BitScale.cpp',
      'src/MortonTable.cpp',
      'src/PvrTcDecoder.cpp',
      'src/PvrTcPacket.cpp',
      'src/PvrTcEncoder.cpp',
      '-Isrc',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createPVRTCModule',
      '-sENVIRONMENT=web,worker',
      '--bind',
      '-sDYNAMIC_EXECUTION=0',
      '-o',
      'pvrtc.js',
    ],
    '.tmp/wasm-build/pvrtc'
  );
  publish('pvrtc_compressor', '.tmp/wasm-build/pvrtc', 'pvrtc.js', 'pvrtc.wasm', 'pvrtc');
}

if (shouldBuild('pvrtc1-2bpp')) {
  requirePath('third_party/google_image_compression');
  removeDirectory('.tmp/wasm-build/pvrtc1-2bpp');
  ensureDirectory('.tmp/wasm-build/pvrtc1-2bpp');
  run(
    'em++',
    [
      '../../../scripts/wasm/native/pvrtc1_2bpp_api.cpp',
      '-I../../../third_party/google_image_compression',
      '-DIS_LITTLE_ENDIAN',
      '-std=c++17',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createPVRTC1TwoBppModule',
      '-sENVIRONMENT=web,worker',
      '-sMALLOC=emmalloc',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_tco_pvrtc1_2bpp_encode_rgba8"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]',
      '-o',
      'pvrtc1-2bpp.js',
    ],
    '.tmp/wasm-build/pvrtc1-2bpp'
  );
  publish(
    'google_image_compression',
    '.tmp/wasm-build/pvrtc1-2bpp',
    'pvrtc1-2bpp.js',
    'pvrtc1-2bpp.wasm',
    'pvrtc1-2bpp'
  );
}

if (shouldBuild('pvr-core')) {
  requirePath('third_party/pvr_sdk');
  removeDirectory('.tmp/wasm-build/pvr-core');
  ensureDirectory('.tmp/wasm-build/pvr-core');
  run(
    'em++',
    [
      '../../../scripts/wasm/native/pvr_core_api.cpp',
      '../../../third_party/pvr_sdk/framework/PVRCore/texture/Texture.cpp',
      '../../../third_party/pvr_sdk/framework/PVRCore/texture/TextureHeader.cpp',
      '../../../third_party/pvr_sdk/framework/PVRCore/texture/PVRTDecompress.cpp',
      '../../../third_party/pvr_sdk/framework/PVRCore/textureio/TextureReaderPVR.cpp',
      '../../../third_party/pvr_sdk/framework/PVRCore/textureio/TextureWriterPVR.cpp',
      '-I../../../third_party/pvr_sdk/framework',
      '-std=c++17',
      '-fexceptions',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sINITIAL_MEMORY=2097152',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createPVRCoreModule',
      '-sENVIRONMENT=web,worker',
      '-sFILESYSTEM=0',
      '-sMALLOC=emmalloc',
      '-sDYNAMIC_EXECUTION=0',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_tco_pvr_header_field_count","_tco_pvr_inspect_header","_tco_pvr_rewrite","_tco_pvr_create_raw","_tco_pvr_decompress_pvrtc","_tco_pvr_last_error"]',
      '-sEXPORTED_RUNTIME_METHODS=["UTF8ToString","HEAPU8","HEAPU32"]',
      '-o',
      'pvr-core.js',
    ],
    '.tmp/wasm-build/pvr-core'
  );
  publish('pvr_sdk', '.tmp/wasm-build/pvr-core', 'pvr-core.js', 'pvr-core.wasm', 'pvr-core');
}

if (shouldBuild('ktx2')) {
  removeDirectory('.tmp/wasm-build/ktx2');
  ensureDirectory('.tmp/wasm-build/ktx2');
  run(
    'emcmake',
    [
      'cmake',
      '../../../scripts/wasm/native/ktx2',
      `-DKTX_SOURCE_DIR=${toPosix(requirePath('third_party/ktx_software'))}`,
      `-DCMAKE_BUILD_TYPE=${mode}`,
    ],
    '.tmp/wasm-build/ktx2'
  );
  run('cmake', ['--build', '.', '--config', mode, '--target', 'ktx_js'], '.tmp/wasm-build/ktx2');
  publish('ktx_software', '.tmp/wasm-build/ktx2', 'libktx.js', 'libktx.wasm', 'ktx2');
}

if (shouldBuild('crunch')) {
  removeDirectory('.tmp/wasm-build/crunch');
  ensureDirectory('.tmp/wasm-build/crunch');
  copyTree('third_party/crunch/crnlib', '.tmp/wasm-build/crunch/src/crnlib');
  copyTree('third_party/crunch/inc', '.tmp/wasm-build/crunch/src/inc');
  copyTree('third_party/crunch/emscripten', '.tmp/wasm-build/crunch/src/emscripten');
  applyUnifiedPatch(
    '.tmp/wasm-build/crunch/src',
    'scripts/wasm/patches/crunch/0001-emscripten-timer.patch'
  );

  const crunchSources = [
    'src/emscripten/crunch_lib.cpp',
    '../../../scripts/wasm/native/crunch_asset_api.cpp',
    ...[
      'crn_arealist', 'crn_assert', 'crn_checksum', 'crn_colorized_console',
      'crn_command_line_params', 'crn_comp', 'crn_console', 'crn_core', 'crn_data_stream',
      'crn_mipmapped_texture', 'crn_dxt1', 'crn_dxt5a', 'crn_dxt',
      'crn_dxt_endpoint_refiner', 'crn_dxt_fast', 'crn_dxt_hc_common', 'crn_dxt_hc',
      'crn_dxt_image', 'crn_dynamic_string', 'crn_file_utils', 'crn_find_files', 'crn_hash',
      'crn_hash_map', 'crn_huffman_codes', 'crn_image_utils', 'crnlib', 'crn_math', 'crn_mem',
      'crn_pixel_format', 'crn_platform', 'crn_prefix_coding', 'crn_qdxt1', 'crn_qdxt5',
      'crn_rand', 'crn_resample_filters', 'crn_resampler', 'crn_ryg_dxt',
      'crn_sparse_bit_array', 'crn_stb_image', 'crn_strutils', 'crn_symbol_codec',
      'crn_texture_file_types', 'crn_threaded_resampler', 'crn_timer', 'crn_utils',
      'crn_value', 'crn_vector', 'crn_zeng', 'crn_texture_comp', 'crn_texture_conversion',
      'crn_dds_comp', 'crn_lzma_codec', 'crn_ktx_texture', 'crn_etc', 'crn_rg_etc1',
      'crn_miniz', 'crn_jpge', 'crn_jpgd', 'lzma_7zBuf2', 'lzma_7zBuf', 'lzma_7zCrc',
      'lzma_7zFile', 'lzma_7zStream', 'lzma_Alloc', 'lzma_Bcj2', 'lzma_Bra86', 'lzma_Bra',
      'lzma_BraIA64', 'lzma_LzFind', 'lzma_LzmaDec', 'lzma_LzmaEnc', 'lzma_LzmaLib',
    ].map((name) => `src/crnlib/${name}.cpp`),
  ];

  run(
    'em++',
    [
      ...crunchSources,
      '-Isrc/inc',
      '-Isrc/crnlib',
      '-DPLATFORM_NACL',
      '-DCRNLIB_ANSI_CPLUSPLUS=1',
      '-D_7ZIP_ST=1',
      '-std=gnu++03',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createCrunchModule',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_crn_get_width","_crn_get_height","_crn_get_levels","_crn_get_dxt_format","_crn_get_bytes_per_block","_crn_get_uncompressed_size","_crn_decompress","_tco_crn_get_faces","_tco_crn_decompress_level_faces","_crn_encode_rgba","_crn_free_data"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]',
      '-sENVIRONMENT=web,worker',
      '-o',
      'crunch.js',
    ],
    '.tmp/wasm-build/crunch'
  );
  publish('crunch', '.tmp/wasm-build/crunch', 'crunch.js', 'crunch.wasm');
}

if (shouldBuild('crunch-decoder')) {
  removeDirectory('.tmp/wasm-build/crunch-decoder');
  ensureDirectory('.tmp/wasm-build/crunch-decoder');
  copyTree('third_party/crunch/inc', '.tmp/wasm-build/crunch-decoder/src/inc');
  copyTree('third_party/crunch/emscripten', '.tmp/wasm-build/crunch-decoder/src/emscripten');

  run(
    'em++',
    [
      'src/emscripten/crunch_lib.cpp',
      '../../../scripts/wasm/native/crunch_asset_api.cpp',
      '-Isrc/inc',
      '-DTCO_CRUNCH_DECODE_ONLY',
      '-DPLATFORM_NACL',
      '-DCRNLIB_ANSI_CPLUSPLUS=1',
      '-fno-strict-aliasing',
      '-fno-exceptions',
      '-fno-rtti',
      '-std=gnu++03',
      ...optimizationFlags,
      '-sWASM=1',
      '-sALLOW_MEMORY_GROWTH=1',
      '-sINITIAL_MEMORY=2097152',
      '-sMODULARIZE=1',
      '-sEXPORT_ES6=1',
      '-sEXPORT_NAME=createCrunchDecoderModule',
      '-sMALLOC=emmalloc',
      '-sDYNAMIC_EXECUTION=0',
      '-sEXPORTED_FUNCTIONS=["_malloc","_free","_crn_get_width","_crn_get_height","_crn_get_levels","_crn_get_dxt_format","_crn_get_bytes_per_block","_crn_get_uncompressed_size","_crn_decompress","_tco_crn_get_faces","_tco_crn_decompress_level_faces"]',
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]',
      '-sENVIRONMENT=web,worker',
      '-o',
      'crunch-decoder.js',
    ],
    '.tmp/wasm-build/crunch-decoder'
  );
  publish('crunch_decoder', '.tmp/wasm-build/crunch-decoder', 'crunch-decoder.js', 'crunch-decoder.wasm', 'crunch-decoder');
}

for (const basisTarget of ['encoder', 'transcoder']) {
  if (!shouldBuild(`basis-${basisTarget}`) && !shouldBuild(`basis_${basisTarget}`)) {
    continue;
  }
  const buildDirectory = `.tmp/wasm-build/basis-${basisTarget}`;
  removeDirectory(buildDirectory);
  ensureDirectory(buildDirectory);
  run(
    'emcmake',
    [
      'cmake',
      `../../../scripts/wasm/native/basis-${basisTarget}`,
      `-DBASIS_SOURCE_DIR=${toPosix(requirePath('third_party/basis_universal'))}`,
      `-DCMAKE_BUILD_TYPE=${mode}`,
    ],
    buildDirectory
  );
  run('cmake', ['--build', '.', '--config', mode, '--target', `basis_${basisTarget}.js`], buildDirectory);
  publish(
    `basis_${basisTarget}`,
    buildDirectory,
    `basis_${basisTarget}.js`,
    `basis_${basisTarget}.wasm`,
    `basis/${basisTarget}`
  );
}

console.log(dryRun ? 'Cross-platform WASM build plan validated.' : `WASM ${mode} artifacts rebuilt and published.`);
