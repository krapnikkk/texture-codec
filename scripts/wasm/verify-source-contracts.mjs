import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readSource(...segments) {
  return fs.readFile(path.join(root, ...segments), 'utf8');
}

const [armRgbmReference, googlePvrtcEncoder, pvrCoreReader] = await Promise.all([
  readSource('third_party', 'astc_encoder', 'Utils', 'astc_rgbm_codec.cpp'),
  readSource(
    'third_party',
    'google_image_compression',
    'image_compression',
    'internal',
    'pvrtc_compressor.cc'
  ),
  readSource(
    'third_party',
    'pvr_sdk',
    'framework',
    'PVRCore',
    'textureio',
    'TextureReaderPVR.cpp'
  ),
]);

assert(
  armRgbmReference.includes('ceil(max_rgb * 255.0f) / 255.0f') &&
    armRgbmReference.includes('(uint8_t)(r_scale * 255.0f)'),
  'the pinned Arm source must preserve the certified RGBM quantizer'
);
assert(
  googlePvrtcEncoder.includes('CompressPVRTC_RGBA_2BPP'),
  'the pinned Google source must preserve the certified PVRTC1 2bpp encoder entry point'
);
assert(
  pvrCoreReader.includes('convertTextureHeader2To3') &&
    pvrCoreReader.includes('texture_legacy::HeaderV2'),
  'the pinned PVRCore source must preserve the certified legacy PVR v2 converter'
);

console.log('Pinned WASM source contracts verified.');
