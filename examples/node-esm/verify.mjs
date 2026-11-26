import assert from 'node:assert/strict';
import {
  CODEC_REGISTRY,
  TextureCodecError,
  buildTextureDoctorReport,
  buildZip,
  compareRgbaImages,
  compressByFormat,
  createTextureCodecFacade,
  decompressByFormat,
  inspectTextureContainer,
  sniffTextureContainer,
  sourceImageDataToRgba8,
  textureCodecFacade,
} from 'texture-codec';
import { createAstcCodec } from 'texture-codec/codecs/astc';

function createGradientRgba(width, height) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / Math.max(1, width - 1)) * 255);
      data[i + 1] = Math.round((y / Math.max(1, height - 1)) * 255);
      data[i + 2] = ((x + y) * 13) & 0xff;
      data[i + 3] = 200 + ((x + y) % 56);
    }
  }
  return { width, height, data };
}

function createHdrSource(width, height) {
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = (x / width) * 3.5;
      data[i + 1] = (y / height) * 2.0;
      data[i + 2] = 0.25 + ((x + y) / (width + height)) * 1.5;
      data[i + 3] = 1.0;
    }
  }
  return {
    width,
    height,
    data,
    pixelFormat: 'rgba32f',
    dynamicRange: 'hdr',
    colorSpace: 'linear',
  };
}

async function main() {
  const startMs = Date.now();
  const image = createGradientRgba(32, 32);

  // 1. Core zero-dependency HDR tone mapping + ZIP + Capability Matrix
  assert.equal(Object.keys(CODEC_REGISTRY).length, 8, 'Expected 8 containers in CODEC_REGISTRY');
  const hdrSource = createHdrSource(16, 16);
  for (const toneMapping of ['neutral', 'aces', 'reinhard', 'agx']) {
    const mapped = await sourceImageDataToRgba8(hdrSource, { toneMapping, exposure: 1.0 });
    assert.equal(mapped.width, 16);
    assert.equal(mapped.height, 16);
    assert.equal(mapped.data.byteLength, 16 * 16 * 4);
  }
  const zipBytes = await buildZip([{ name: 'hello.txt', data: new TextEncoder().encode('texture-codec') }]);
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  console.log('[PASS] texture-codec/core (registry, HDR tone mapping, ZIP)');

  // 2. All 8 containers zero-config encode -> sniff -> inspect -> decodePreview -> decodeAsset
  const containerCases = [
    { container: 'astc', options: { blockX: 4, blockY: 4 }, minPsnr: 22 },
    { container: 'basis', options: { format: 'UASTC' }, minPsnr: 22 },
    { container: 'crn', options: { format: 'BC1' }, minPsnr: 18 },
    { container: 'dds', options: { format: 'BC7' }, minPsnr: 24 },
    { container: 'ktx', options: { format: 'ETC2_RGBA' }, minPsnr: 22 },
    { container: 'ktx2', options: { format: 'UASTC' }, minPsnr: 22 },
    { container: 'pkm', options: { format: 'ETC2_RGBA' }, minPsnr: 22 },
    { container: 'pvr', options: { format: 'PVRTC_4BPP_RGBA' }, minPsnr: 15 },
  ];

  let ddsEncodedBytes = null;
  for (const testCase of containerCases) {
    const encoded = await textureCodecFacade.encode(testCase.container, image, testCase.options);
    assert.ok(encoded.data instanceof Uint8Array && encoded.data.byteLength > 0, `${testCase.container} encode empty`);
    if (testCase.container === 'dds') ddsEncodedBytes = encoded.data;

    const sniffed = sniffTextureContainer(encoded.data);
    assert.equal(sniffed, testCase.container, `sniffTextureContainer mismatch for ${testCase.container}`);

    const inspected = inspectTextureContainer(encoded.data);
    assert.equal(inspected.container, testCase.container, `inspectTextureContainer mismatch for ${testCase.container}`);
    assert.equal(inspected.width, image.width);
    assert.equal(inspected.height, image.height);

    const decoded = await textureCodecFacade.decodePreview(testCase.container, encoded.data);
    assert.equal(decoded.width, image.width);
    assert.equal(decoded.height, image.height);
    assert.equal(decoded.data.byteLength, image.width * image.height * 4);

    const asset = await textureCodecFacade.decodeAsset(testCase.container, encoded.data);
    const baseLevel = asset.layers[0]?.faces[0]?.levels[0];
    assert.ok(baseLevel, `${testCase.container} missing base level`);
    assert.equal(baseLevel.width, image.width);
    assert.equal(baseLevel.height, image.height);

    const metrics = compareRgbaImages(image, decoded);
    assert.ok(
      metrics.psnrRgb >= testCase.minPsnr,
      `${testCase.container} PSNR too low: ${metrics.psnrRgb.toFixed(2)} dB < ${testCase.minPsnr} dB`
    );

    const doctor = buildTextureDoctorReport({
      fileName: `sample.${testCase.container}`,
      fileSize: encoded.data.byteLength,
      kind: 'container',
      sourceLabel: testCase.container.toUpperCase(),
      width: decoded.width,
      height: decoded.height,
      format: decoded.format,
      data: decoded.data,
      container: testCase.container,
      containerDetails: inspected,
    });
    assert.equal(doctor.metrics.encodedBytes, encoded.data.byteLength);
    console.log(
      `[PASS] ${testCase.container.padEnd(5)} (${encoded.data.byteLength} B, PSNR ${metrics.psnrRgb.toFixed(2)} dB, SSIM ${metrics.ssim.toFixed(3)})`
    );
  }

  // 3. HDR float32 encodeSource (KTX2 BC6H native HDR + ASTC tone-mapped HDR fallback)
  const ktx2Hdr = await textureCodecFacade.encodeSource('ktx2', hdrSource, { format: 'BC6H' });
  const ktx2HdrAsset = await textureCodecFacade.decodeAsset('ktx2', ktx2Hdr.data);
  const ktx2HdrLevel = ktx2HdrAsset.layers[0]?.faces[0]?.levels[0];
  assert.ok(ktx2HdrLevel, 'ktx2 HDR missing base level');
  assert.equal(ktx2HdrLevel.width, 16);
  assert.equal(ktx2HdrLevel.height, 16);
  assert.equal(ktx2HdrAsset.channelType, 'ufloat');
  const astcFromHdr = await textureCodecFacade.encodeSource('astc', hdrSource, {
    blockX: 4,
    blockY: 4,
    hdrToneMapping: 'neutral',
  });
  assert.equal(sniffTextureContainer(astcFromHdr.data), 'astc');
  console.log(`[PASS] hdr-encodeSource (ktx2 BC6H ${ktx2Hdr.data.byteLength} B, astc tone-mapped ${astcFromHdr.data.byteLength} B)`);

  // 4. Signed EAC (ETC2_R11_SIGNED / ETC2_RG11_SIGNED) via etc2comp + detex (100% OSI)
  await assert.rejects(
    () => compressByFormat(image, { format: 'ETC2_R11_SIGNED' }),
    (err) => err instanceof TextureCodecError
  );
  for (const fmt of ['ETC2_R11_SIGNED', 'ETC2_RG11_SIGNED']) {
    const signedFloats = new Float32Array(16 * 16 * 4);
    for (let i = 0; i < 16 * 16; i += 1) {
      signedFloats[i * 4] = i < 128 ? -0.85 : 0.85;
      signedFloats[i * 4 + 1] = fmt === 'ETC2_R11_SIGNED' ? 0 : (i < 128 ? 0.75 : -0.75);
      signedFloats[i * 4 + 2] = 0;
      signedFloats[i * 4 + 3] = 1;
    }
    const encodedPvr = await textureCodecFacade.encodeAsset(
      'pvr',
      {
        container: 'pvr',
        dimension: '2d',
        sourceFormat: fmt,
        pixelFormat: fmt,
        colorSpace: 'linear',
        channelType: 'snorm',
        alphaMode: 'opaque',
        semantic: 'unknown',
        sourceMipLevelCount: 1,
        completeness: 'complete',
        layers: [
          {
            layer: 0,
            faces: [
              {
                face: 0,
                levels: [
                  { level: 0, width: 16, height: 16, depth: 1, pixelFormat: 'rgba32f', data: signedFloats },
                ],
              },
            ],
          },
        ],
        metadata: {},
        rawMetadata: new Map(),
      },
      { format: fmt }
    );
    const decodedAsset = await textureCodecFacade.decodeAsset('pvr', encodedPvr.data);
    const decodedFloats = decodedAsset.layers[0].faces[0].levels[0].data;
    assert.ok(decodedFloats instanceof Float32Array, `${fmt} expected Float32Array output`);
    assert.ok(decodedFloats[0] < -0.7, `${fmt} negative sample expected < -0.7, got ${decodedFloats[0]}`);
    assert.ok(decodedFloats[128 * 4] > 0.7, `${fmt} positive sample expected > 0.7, got ${decodedFloats[128 * 4]}`);
  }
  console.log('[PASS] signed EAC (ETC2_R11_SIGNED & ETC2_RG11_SIGNED via etc2comp + detex)');

  // 5. Pixel round-trip transcode (DDS -> KTX2)
  const transcoded = await textureCodecFacade.transcodeViaPixels('dds', 'ktx2', ddsEncodedBytes, {
    format: 'UASTC',
  });
  assert.equal(transcoded.mode, 'pixel-round-trip');
  assert.equal(sniffTextureContainer(transcoded.data), 'ktx2');
  console.log(`[PASS] transcodeViaPixels dds -> ktx2 (${transcoded.data.byteLength} B)`);

  // 6. Plugin-composable tree-shakeable facade + structured TextureCodecError
  const astcOnlyFacade = createTextureCodecFacade({ codecs: [createAstcCodec()] });
  const customAstc = await astcOnlyFacade.encode('astc', image, { blockX: 4, blockY: 4 });
  assert.equal(sniffTextureContainer(customAstc.data), 'astc');
  await assert.rejects(
    () => astcOnlyFacade.encode('dds', image, { format: 'BC7' }),
    (err) => err instanceof TextureCodecError
  );
  console.log('[PASS] createTextureCodecFacade (plugin-only ASTC) + TextureCodecError');

  console.log(`\nNode ESM zero-config verification PASSED in ${Date.now() - startMs} ms.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
