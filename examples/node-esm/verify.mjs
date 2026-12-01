import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  CODEC_REGISTRY,
  PVRChannelType,
  PVRColorSpace,
  PVRPixelFormat,
  PVRProtocol,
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
import { createTextureDecodeFacade, textureDecodeFacade } from 'texture-codec/decoders';
import { TextureDecodeFacade } from 'texture-codec/decoders/facade';
import { ASTCDecoder, createAstcDecoder } from 'texture-codec/decoders/astc';
import { createPkmDecoder } from 'texture-codec/decoders/pkm';
import { decodePVRAstcHdrSubresources, decompressAstc } from 'texture-codec/decompressors/astc';
import { decompressBcn } from 'texture-codec/decompressors/bcn';
import { decompressEtc } from 'texture-codec/decompressors/etc';
import createASTCDecoderModule, { wasmUrl as astcDecoderWasmUrl } from 'texture-codec/wasm/astc-decoder';
import createBCDECModule, { wasmUrl as bcdecWasmUrl } from 'texture-codec/wasm/bcdec';
import createCrunchDecoderModule, { wasmUrl as crunchDecoderWasmUrl } from 'texture-codec/wasm/crunch-decoder';
import createETCDecoderModule, { wasmUrl as etcDecoderWasmUrl } from 'texture-codec/wasm/etc-decoder';
import createPVRCoreModule, { wasmUrl as pvrCoreWasmUrl } from 'texture-codec/wasm/pvr-core';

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

  // 7. Full BC1-BC7 decode via bcdec (including non-multiple-of-4 dimensions)
  const opaqueImage = {
    width: image.width,
    height: image.height,
    data: new Uint8Array(image.data),
  };
  for (let i = 3; i < opaqueImage.data.length; i += 4) {
    opaqueImage.data[i] = 255;
  }
  for (const format of ['BC1', 'BC2', 'BC3', 'BC4', 'BC5', 'BC7']) {
    const srcImage = format === 'BC1' ? opaqueImage : image;
    const compressed = await compressByFormat(srcImage, { format });
    const decoded = await decompressByFormat(compressed.data, {
      format,
      width: srcImage.width,
      height: srcImage.height,
    });
    assert.equal(decoded.width, srcImage.width);
    assert.equal(decoded.height, srcImage.height);
    assert.equal(decoded.data.byteLength, srcImage.width * srcImage.height * 4);
    if (format !== 'BC4' && format !== 'BC5') {
      const metrics = compareRgbaImages(srcImage, decoded);
      assert.ok(metrics.psnrRgb >= 18, `${format} bcdec PSNR too low: ${metrics.psnrRgb.toFixed(2)} dB`);
    }
    const blockBytes = format === 'BC1' || format === 'BC4' ? 8 : 16;
    const npotDecoded = await decompressByFormat(compressed.data.subarray(0, blockBytes * 4), {
      format,
      width: 6,
      height: 6,
    });
    assert.equal(npotDecoded.data.byteLength, 6 * 6 * 4);
  }
  console.log('[PASS] bcdec unorm BC1-BC5/BC7 decode + non-multiple-of-4 (6x6) mip support');

  // 7b. PVR ASTC HDR round-trip (4x4 encode/decode + multi-block-size 6x6 / 8x8 / 3D 4x4x4 decode)
  {
    const pvrAstcHdr = await textureCodecFacade.encodeSource('pvr', hdrSource, {
      format: 'ASTC_4x4',
    });
    const decodedHdrAsset = await textureCodecFacade.decodeAsset('pvr', pvrAstcHdr.data);
    const decodedHdrLevel = decodedHdrAsset.layers[0]?.faces[0]?.levels[0];
    assert.ok(decodedHdrLevel && decodedHdrLevel.data instanceof Float32Array);
    assert.equal(decodedHdrLevel.width, 16);
    assert.equal(decodedHdrLevel.height, 16);
    assert.ok(decodedHdrLevel.data[15 * 4] > 2.5, 'ASTC HDR decoded peak should preserve HDR range > 2.5');

    // FP16 void-extent HDR constant color block (R=4.0 [0x4400], G=2.0 [0x4000], B=0.5 [0x3800], A=1.0 [0x3C00])
    const fp16VoidExtent2d = new Uint8Array([
      0xfc, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0x00, 0x44, 0x00, 0x40, 0x00, 0x38, 0x00, 0x3c,
    ]);
    const repeatBlock = (block, count) => {
      const out = new Uint8Array(block.byteLength * count);
      for (let i = 0; i < count; i += 1) out.set(block, i * block.byteLength);
      return out;
    };

    // Direct decodePVRAstcHdrSubresources for 6x6 and 8x8 2D blocks + 4x4x4 3D blocks
    const hdr6x6Payload = repeatBlock(fp16VoidExtent2d, 4); // 12x12 at 6x6 = 2x2 blocks
    const decoded6x6 = await decodePVRAstcHdrSubresources([hdr6x6Payload], 12, 12, {
      blockWidth: 6,
      blockHeight: 6,
    });
    assert.equal(decoded6x6.data.length, 12 * 12 * 4);
    assert.ok(Math.abs(decoded6x6.data[0] - 4.0) < 1e-3 && Math.abs(decoded6x6.data[1] - 2.0) < 1e-3);

    const hdr8x8Payload = repeatBlock(fp16VoidExtent2d, 4); // 16x16 at 8x8 = 2x2 blocks
    const decoded8x8 = await decodePVRAstcHdrSubresources([hdr8x8Payload], 16, 16, {
      blockWidth: 8,
      blockHeight: 8,
    });
    assert.equal(decoded8x8.data.length, 16 * 16 * 4);
    assert.ok(Math.abs(decoded8x8.data[0] - 4.0) < 1e-3);

    // 3D FP16 void-extent block (bits 0..8 = 0x1FC, bit 9 = 1, bits 10..63 all 1s = no void-extent coords)
    const fp16VoidExtent3d = new Uint8Array([
      0xfc, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0x00, 0x44, 0x00, 0x40, 0x00, 0x38, 0x00, 0x3c,
    ]);
    const decoded4x4x4 = await decodePVRAstcHdrSubresources([fp16VoidExtent3d], 4, 4, {
      blockWidth: 4,
      blockHeight: 4,
      blockDepth: 4,
      depth: 4,
    });
    assert.equal(decoded4x4x4.data.length, 4 * 4 * 4 * 4);
    assert.ok(Math.abs(decoded4x4x4.data[0] - 4.0) < 1e-3);

    // PVRDecoder end-to-end ASTC_6x6 HDR container decode (decodeAsset + decodePreview)
    const pvr6x6HdrBytes = PVRProtocol.buildFile(12, 12, PVRPixelFormat.ASTC_6x6, hdr6x6Payload, {
      colorSpace: PVRColorSpace.LINEAR_RGB,
      channelType: PVRChannelType.FLOAT,
    });
    const decodedPvr6x6Asset = await textureCodecFacade.decodeAsset('pvr', pvr6x6HdrBytes);
    const decodedPvr6x6Level = decodedPvr6x6Asset.layers[0]?.faces[0]?.levels[0];
    assert.ok(decodedPvr6x6Level && decodedPvr6x6Level.data instanceof Float32Array);
    assert.equal(decodedPvr6x6Level.pixelFormat, 'rgba32f');
    assert.ok(Math.abs(decodedPvr6x6Level.data[0] - 4.0) < 1e-3);
    const decodedPvr6x6Preview = await textureCodecFacade.decodePreview('pvr', pvr6x6HdrBytes);
    assert.equal(decodedPvr6x6Preview.data[0], 255);
    assert.equal(decodedPvr6x6Preview.data[1], 255);
    assert.equal(decodedPvr6x6Preview.data[2], 128);
    assert.equal(decodedPvr6x6Preview.data[3], 255);
    console.log('[PASS] PVR ASTC HDR decode via astc-decoder (4x4, 6x6, 8x8, 3D 4x4x4)');
  }

  // 8. Direct decode-only WASM subpaths + 4096x4096 ALLOW_MEMORY_GROWTH=1 verification
  const instantiateNodeWasm = async (factory, wasmUrl) => {
    const binary = await fs.readFile(wasmUrl);
    return factory({
      instantiateWasm(imports, receiveInstance) {
        void WebAssembly.instantiate(binary, imports).then((res) =>
          receiveInstance(res.instance, res.module)
        );
        return {};
      },
    });
  };

  const [etcDec, astcDec, crnDec, bcdecMod, pvrCoreMod] = await Promise.all([
    instantiateNodeWasm(createETCDecoderModule, etcDecoderWasmUrl),
    instantiateNodeWasm(createASTCDecoderModule, astcDecoderWasmUrl),
    instantiateNodeWasm(createCrunchDecoderModule, crunchDecoderWasmUrl),
    instantiateNodeWasm(createBCDECModule, bcdecWasmUrl),
    instantiateNodeWasm(createPVRCoreModule, pvrCoreWasmUrl),
  ]);

  const tileBlocks = (singleBlock, blockCount) => {
    const out = new Uint8Array(singleBlock.byteLength * blockCount);
    for (let i = 0; i < blockCount; i += 1) {
      out.set(singleBlock, i * singleBlock.byteLength);
    }
    return out;
  };

  const largeDim = 4096;
  const largeRgbaBytes = largeDim * largeDim * 4;

  // 8a. etc-decoder 4096x4096 (grows from 2 MB -> > 80 MB)
  {
    const sampleEtc = await compressByFormat(image, { format: 'ETC2_RGBA' });
    const tiledEtc = tileBlocks(sampleEtc.data.subarray(0, 16), (largeDim / 4) * (largeDim / 4));
    const srcPtr = etcDec._malloc(tiledEtc.byteLength);
    const dstPtr = etcDec._malloc(largeRgbaBytes);
    assert.ok(srcPtr !== 0 && dstPtr !== 0, 'etc-decoder 4K allocation failed');
    try {
      etcDec.HEAPU8.set(tiledEtc, srcPtr);
      const status = etcDec._tco_etc_decode_rgba8(
        srcPtr,
        tiledEtc.byteLength,
        largeDim,
        largeDim,
        3,
        dstPtr,
        largeRgbaBytes
      );
      assert.equal(status, 1, 'etc-decoder 4K decode failed');
      assert.ok(etcDec.HEAPU8.buffer.byteLength >= largeRgbaBytes);
    } finally {
      etcDec._free(srcPtr);
      etcDec._free(dstPtr);
    }
  }

  // 8b. astc-decoder 4096x4096 LDR (8x8 blocks, grows from 4 MB -> > 70 MB) + release_context
  {
    const sampleAstc = await compressByFormat(image, { format: '8x8' });
    const tiledAstc = tileBlocks(sampleAstc.data.subarray(0, 16), (largeDim / 8) * (largeDim / 8));
    const srcPtr = astcDec._malloc(tiledAstc.byteLength);
    const dstPtr = astcDec._malloc(largeRgbaBytes);
    assert.ok(srcPtr !== 0 && dstPtr !== 0, 'astc-decoder 4K allocation failed');
    try {
      astcDec.HEAPU8.set(tiledAstc, srcPtr);
      const status = astcDec._tco_astc_decompress_ldr_rgba8(
        srcPtr,
        tiledAstc.byteLength,
        dstPtr,
        largeRgbaBytes,
        largeDim,
        largeDim,
        1,
        8,
        8,
        1,
        1
      );
      assert.equal(status, 0, `astc-decoder 4K decode failed with status ${status}`);
      assert.ok(astcDec.HEAPU8.buffer.byteLength >= largeRgbaBytes);
    } finally {
      astcDec._free(srcPtr);
      astcDec._free(dstPtr);
      astcDec._tco_astc_release_context();
    }
  }

  // 8b-2. astc-decoder _tco_astc_has_hdr_blocks exhaustive verification
  {
    assert.equal(typeof astcDec._tco_astc_has_hdr_blocks, 'function');

    const writeBits128 = (buf, value, bitcount, bitoffset) => {
      for (let i = 0; i < bitcount; i += 1) {
        const bit = (value >>> i) & 1;
        const pos = bitoffset + i;
        const byteIdx = pos >>> 3;
        const bitIdx = pos & 7;
        if (bit) buf[byteIdx] |= 1 << bitIdx;
        else buf[byteIdx] &= ~(1 << bitIdx);
      }
    };

    const probeBlocks = (mod, bytes, bx, by, bz = 1) => {
      const ptr = mod._malloc(bytes.byteLength || 16);
      assert.ok(ptr !== 0);
      try {
        if (bytes.byteLength > 0) mod.HEAPU8.set(bytes, ptr);
        return mod._tco_astc_has_hdr_blocks(ptr, bytes.byteLength, bx, by, bz);
      } finally {
        mod._free(ptr);
      }
    };

    const decodeLdrBlock = (mod, block, bx, by, bz = 1) => {
      const outLen = bx * by * bz * 4;
      const srcPtr = mod._malloc(16);
      const dstPtr = mod._malloc(outLen);
      try {
        mod.HEAPU8.set(block, srcPtr);
        const status = mod._tco_astc_decompress_ldr_rgba8(srcPtr, 16, dstPtr, outLen, bx, by, bz, bx, by, bz, 0);
        return { status, rgba: mod.HEAPU8.slice(dstPtr, dstPtr + outLen) };
      } finally {
        mod._free(srcPtr);
        mod._free(dstPtr);
      }
    };

    const decodeHdrBlock = (mod, block, bx, by, bz = 1) => {
      const outFloats = bx * by * bz * 4;
      const srcPtr = mod._malloc(16);
      const dstPtr = mod._malloc(outFloats * 4);
      try {
        mod.HEAPU8.set(block, srcPtr);
        const status = mod._tco_astc_decompress_hdr_rgba32f(srcPtr, 16, dstPtr, outFloats, bx, by, bz, bx, by, bz);
        return { status };
      } finally {
        mod._free(srcPtr);
        mod._free(dstPtr);
      }
    };

    // 1. Fresh instance: verify zero heap growth (no ~3.5 MB context allocation during probe)
    const freshAstcDec = await instantiateNodeWasm(createASTCDecoderModule, astcDecoderWasmUrl);
    const freshInitialBytes = freshAstcDec.HEAPU8.buffer.byteLength;
    assert.ok(freshInitialBytes <= 4 * 1024 * 1024, `astc-decoder initial memory exceeded 4 MB: ${freshInitialBytes}`);

    // Pure magenta (255, 0, 255, 255) LDR U16 void-extent block must return 0 (no false positive)
    const ldrMagentaVoidExtent = new Uint8Array([
      0xfc, 0xfd, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0xff, 0xff, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff,
    ]);
    // Pure HDR FP16 void-extent constant color block must return 1
    const hdrFp16VoidExtent = new Uint8Array([
      0xfc, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0x00, 0x44, 0x00, 0x40, 0x00, 0x38, 0x00, 0x3c,
    ]);
    const tiledLdr6x6 = tileBlocks(ldrMagentaVoidExtent, 86 * 86); // 512x512 at 6x6 (~118 KB)
    assert.equal(probeBlocks(freshAstcDec, tiledLdr6x6, 6, 6, 1), 0);
    assert.equal(
      freshAstcDec.HEAPU8.buffer.byteLength,
      freshInitialBytes,
      '_tco_astc_has_hdr_blocks must not allocate decompress context or grow 4 MB initial heap'
    );
    assert.equal(probeBlocks(freshAstcDec, hdrFp16VoidExtent, 6, 6, 1), 1);
    const ldrMagentaDec = decodeLdrBlock(astcDec, ldrMagentaVoidExtent, 6, 6, 1);
    assert.equal(ldrMagentaDec.status, 0);
    assert.deepEqual([...ldrMagentaDec.rgba.subarray(0, 4)], [255, 0, 255, 255]);
    const hdrFp16LdrDec = decodeLdrBlock(astcDec, hdrFp16VoidExtent, 6, 6, 1);
    assert.deepEqual([...hdrFp16LdrDec.rgba.subarray(0, 4)], [255, 0, 255, 255]);
    assert.equal(decodeHdrBlock(astcDec, hdrFp16VoidExtent, 6, 6, 1).status, 0);

    // 2. All 16 Color Endpoint Modes (CEM 0..15) in 1-partition 4x4 block (block_mode = 0x042, weight_bits = 32)
    // Explicitly verifies CEM 6 (FMT_RGB_SCALE) is LDR (0) while {2, 3, 7, 11, 14, 15} are HDR (1).
    const hdrCems = new Set([2, 3, 7, 11, 14, 15]);
    for (let cem = 0; cem < 16; cem += 1) {
      const block = new Uint8Array(16);
      writeBits128(block, 0x042, 11, 0);
      writeBits128(block, 0, 2, 11); // 1 partition
      writeBits128(block, cem, 4, 13);
      const expected = hdrCems.has(cem) ? 1 : 0;
      assert.equal(probeBlocks(astcDec, block, 4, 4, 1), expected, `CEM ${cem} mismatch`);
      assert.equal(decodeHdrBlock(astcDec, block, 4, 4, 1).status, 0, `CEM ${cem} should be valid in astcenc`);
      const ldrCheck = decodeLdrBlock(astcDec, block, 4, 4, 1);
      if (expected === 1) {
        assert.deepEqual([...ldrCheck.rgba.subarray(0, 4)], [255, 0, 255, 255], `HDR CEM ${cem} expected magenta in LDR`);
      } else {
        assert.notDeepEqual([...ldrCheck.rgba.subarray(0, 4)], [255, 0, 255, 255], `LDR CEM ${cem} unexpected magenta`);
      }
    }

    // 3. Multi-partition (2, 3, 4 partitions: matched & unmatched) + dual-plane (valid 3p & invalid 4p)
    {
      // 2-partition unmatched: partition 0 = LDR CEM 0, partition 1 = HDR CEM 2
      // baseclass = 1 (base=0), class bits = [0, 0], low bits = [0, 2] -> encoded_type = 1 | (0<<2) | (0<<3) | (0<<4) | (2<<6) = 0x81
      const twoPartUnmatched = new Uint8Array(16);
      writeBits128(twoPartUnmatched, 0x042, 11, 0);
      writeBits128(twoPartUnmatched, 1, 2, 11); // 2 partitions
      writeBits128(twoPartUnmatched, 0x81 & 0x3f, 6, 23);
      writeBits128(twoPartUnmatched, 0x81 >>> 6, 2, 128 - 32 - 2);
      assert.equal(probeBlocks(astcDec, twoPartUnmatched, 4, 4, 1), 1);
      assert.equal(decodeHdrBlock(astcDec, twoPartUnmatched, 4, 4, 1).status, 0);

      // 4-partition unmatched: partitions [0, 0, 0, 2] -> baseclass = 1, low bits = [0, 0, 0, 2]
      const fourPartHdr = new Uint8Array(16);
      writeBits128(fourPartHdr, 0x042, 11, 0);
      writeBits128(fourPartHdr, 3, 2, 11); // 4 partitions
      const enc4 = 1 | (2 << 12); // high 8 bits at below_weights_pos = 128 - 32 - 8 = 88
      writeBits128(fourPartHdr, enc4 & 0x3f, 6, 23);
      writeBits128(fourPartHdr, enc4 >>> 6, 8, 88);
      assert.equal(probeBlocks(astcDec, fourPartHdr, 4, 4, 1), 1);
      assert.equal(decodeHdrBlock(astcDec, fourPartHdr, 4, 4, 1).status, 0);

      // Dual-plane (block_mode = 0x441, weight_bits = 32) + 3 partitions matched HDR CEM 7 -> VALID HDR (1)
      const dualPlane3p = new Uint8Array(16);
      writeBits128(dualPlane3p, 0x441, 11, 0);
      writeBits128(dualPlane3p, 2, 2, 11); // 3 partitions
      writeBits128(dualPlane3p, 7 << 2, 6, 23); // baseclass 0 (matched) -> CEM 7
      assert.equal(probeBlocks(astcDec, dualPlane3p, 4, 4, 1), 1);
      assert.equal(decodeHdrBlock(astcDec, dualPlane3p, 4, 4, 1).status, 0);

      // Dual-plane + 4 partitions matched HDR CEM 2 -> ERROR block -> must return 0 (and astcenc rejects with NonFiniteOutput -5)
      const dualPlane4pError = new Uint8Array(16);
      writeBits128(dualPlane4pError, 0x441, 11, 0);
      writeBits128(dualPlane4pError, 3, 2, 11); // 4 partitions (illegal with dual-plane)
      writeBits128(dualPlane4pError, 2 << 2, 6, 23);
      assert.equal(probeBlocks(astcDec, dualPlane4pError, 4, 4, 1), 0);
      assert.equal(decodeHdrBlock(astcDec, dualPlane4pError, 4, 4, 1).status, -5);

      // 4 partitions matched HDR CEM 15 (color_integer_count = 32 > 18) -> ERROR block -> must return 0
      const tooManyIntsError = new Uint8Array(16);
      writeBits128(tooManyIntsError, 0x042, 11, 0);
      writeBits128(tooManyIntsError, 3, 2, 11);
      writeBits128(tooManyIntsError, 15 << 2, 6, 23);
      assert.equal(probeBlocks(astcDec, tooManyIntsError, 4, 4, 1), 0);
      assert.equal(decodeHdrBlock(astcDec, tooManyIntsError, 4, 4, 1).status, -5);

      // Corrupted 2D void-extent FP16 (rsvbits != 3) -> ERROR block -> must return 0
      const badVoidExtent = new Uint8Array(hdrFp16VoidExtent);
      badVoidExtent[1] = 0xfb; // clear bit 10
      assert.equal(probeBlocks(astcDec, badVoidExtent, 6, 6, 1), 0);
      assert.equal(decodeHdrBlock(astcDec, badVoidExtent, 6, 6, 1).status, -5);

      // Corrupted 2D void-extent FP16 (vx_low_s >= vx_high_s and not all-ones) -> ERROR block -> must return 0
      const badVoidExtentCoords = new Uint8Array(hdrFp16VoidExtent);
      badVoidExtentCoords[2] = 0x00;
      badVoidExtentCoords[3] = 0x00;
      assert.equal(probeBlocks(astcDec, badVoidExtentCoords, 6, 6, 1), 0);
      assert.equal(decodeHdrBlock(astcDec, badVoidExtentCoords, 6, 6, 1).status, -5);
    }

    // 4. 3D ASTC blocks (4x4x4): 3D FP16 void-extent, 3D U16 void-extent, 3D HDR CEM 11, 3D LDR CEM 6
    {
      assert.equal(probeBlocks(astcDec, hdrFp16VoidExtent, 4, 4, 4), 1);
      assert.equal(probeBlocks(astcDec, ldrMagentaVoidExtent, 4, 4, 4), 0);

      const block3dHdr = new Uint8Array(16);
      writeBits128(block3dHdr, 0x141, 11, 0); // 4x4x2 QUANT_2 (weight_bits = 32)
      writeBits128(block3dHdr, 0, 2, 11);
      writeBits128(block3dHdr, 11, 4, 13); // HDR RGB
      assert.equal(probeBlocks(astcDec, block3dHdr, 4, 4, 4), 1);
      assert.equal(decodeHdrBlock(astcDec, block3dHdr, 4, 4, 4).status, 0);

      const block3dLdr = new Uint8Array(16);
      writeBits128(block3dLdr, 0x141, 11, 0);
      writeBits128(block3dLdr, 0, 2, 11);
      writeBits128(block3dLdr, 6, 4, 13); // LDR RGB scale
      assert.equal(probeBlocks(astcDec, block3dLdr, 4, 4, 4), 0);
    }

    // 5. Real encoder outputs (LDR 4x4/6x6/8x8 + HDR 4x4) and official ARM astcenc Test/Data fixtures
    {
      const pvrHdr = await textureCodecFacade.encodeSource('pvr', hdrSource, { format: 'ASTC_4x4' });
      const pvrHdrLayout = PVRProtocol.inspect(pvrHdr.data);
      const pvrHdrBlocks = pvrHdr.data.subarray(
        pvrHdrLayout.subresources[0].offset,
        pvrHdrLayout.subresources[0].offset + pvrHdrLayout.subresources[0].byteLength
      );
      assert.equal(probeBlocks(astcDec, pvrHdrBlocks, 4, 4, 1), 1);

      for (const fmt of ['4x4', '6x6', '8x8']) {
        const [bx, by] = fmt.split('x').map(Number);
        const ldrComp = await compressByFormat(image, { format: fmt });
        assert.equal(probeBlocks(astcDec, ldrComp.data, bx, by, 1), 0, `Real LDR ${fmt} false positive`);
      }

      // Mixed buffer where only the last block is HDR -> detects HDR (1)
      const ldr4x4 = await compressByFormat(image, { format: '4x4' });
      const mixedBlocks = new Uint8Array(ldr4x4.data.byteLength + 16);
      mixedBlocks.set(ldr4x4.data, 0);
      mixedBlocks.set(hdrFp16VoidExtent, ldr4x4.data.byteLength);
      assert.equal(probeBlocks(astcDec, mixedBlocks, 4, 4, 1), 1);

      // Official ARM astcenc Test/Data fixtures (verified when third_party submodule is checked out)
      const armFixtures = [
        ['third_party/astc_encoder/Test/Data/HDR-A-1x1.astc', 1],
        ['third_party/astc_encoder/Test/Data/LDR-A-1x1.astc', 0],
        ['third_party/astc_encoder/Test/Data/LDRS-A-1x1.astc', 0],
        ['third_party/astc_encoder/Test/Data/Tiles/hdr.astc', 1],
        ['third_party/astc_encoder/Test/Data/Tiles/ldr.astc', 0],
      ];
      for (const [fixturePath, expected] of armFixtures) {
        let raw;
        try {
          raw = await fs.readFile(new URL(`../../${fixturePath}`, import.meta.url));
        } catch (error) {
          if (error && typeof error === 'object' && error.code === 'ENOENT') continue;
          throw error;
        }
        assert.equal(
          probeBlocks(astcDec, raw.subarray(16), raw[4], raw[5], raw[6]),
          expected,
          `Official ARM fixture ${fixturePath} mismatch`
        );
      }
    }

    // 6. Invalid arguments & block sizes must return < 0
    assert.ok(astcDec._tco_astc_has_hdr_blocks(0, 16, 4, 4, 1) < 0);
    assert.ok(probeBlocks(astcDec, new Uint8Array(0), 4, 4, 1) < 0);
    assert.ok(probeBlocks(astcDec, new Uint8Array(15), 4, 4, 1) < 0);
    assert.ok(probeBlocks(astcDec, new Uint8Array(17), 4, 4, 1) < 0);
    assert.ok(probeBlocks(astcDec, hdrFp16VoidExtent, 0, 4, 1) < 0);
    assert.ok(probeBlocks(astcDec, hdrFp16VoidExtent, 4, 4, 0) < 0);
    assert.ok(probeBlocks(astcDec, hdrFp16VoidExtent, 7, 7, 1) < 0);
    assert.ok(probeBlocks(astcDec, hdrFp16VoidExtent, 4, 4, 2) < 0);
    assert.ok(probeBlocks(astcDec, hdrFp16VoidExtent, 0x10000004, 4, 1) < 0);

    astcDec._tco_astc_release_context();
    console.log('[PASS] astc-decoder _tco_astc_has_hdr_blocks (CEM 0..15, void-extent F16/U16, 2D/3D, ARM fixtures, zero heap growth)');
  }

  // 8c. bcdec 4096x4096 BC7 (grows from 2 MB -> > 80 MB)
  {
    const sampleBc7 = await compressByFormat(image, { format: 'BC7' });
    const tiledBc7 = tileBlocks(sampleBc7.data.subarray(0, 16), (largeDim / 4) * (largeDim / 4));
    const srcPtr = bcdecMod._malloc(tiledBc7.byteLength);
    const dstPtr = bcdecMod._malloc(largeRgbaBytes);
    assert.ok(srcPtr !== 0 && dstPtr !== 0, 'bcdec 4K allocation failed');
    try {
      bcdecMod.HEAPU8.set(tiledBc7, srcPtr);
      const status = bcdecMod._tco_bcdec_decode_unorm_rgba8(
        srcPtr,
        tiledBc7.byteLength,
        dstPtr,
        largeRgbaBytes,
        largeDim,
        largeDim,
        5
      );
      assert.equal(status, 1, 'bcdec 4K BC7 decode failed');
      assert.ok(bcdecMod.HEAPU8.buffer.byteLength >= largeRgbaBytes);
    } finally {
      bcdecMod._free(srcPtr);
      bcdecMod._free(dstPtr);
    }
  }

  // 8d. pvr-core 4096x4096 PVRTC 4bpp (grows from 2 MB -> > 72 MB)
  {
    const pvrtcBytes = (largeDim * largeDim) / 2;
    const srcPtr = pvrCoreMod._malloc(pvrtcBytes);
    const dstPtr = pvrCoreMod._malloc(largeRgbaBytes);
    assert.ok(srcPtr !== 0 && dstPtr !== 0, 'pvr-core 4K allocation failed');
    try {
      pvrCoreMod.HEAPU8.fill(0, srcPtr, srcPtr + pvrtcBytes);
      const status = pvrCoreMod._tco_pvr_decompress_pvrtc(
        srcPtr,
        pvrtcBytes,
        0,
        largeDim,
        largeDim,
        dstPtr,
        largeRgbaBytes
      );
      assert.equal(status, 0, `pvr-core 4K PVRTC decode failed with status ${status}`);
      assert.ok(pvrCoreMod.HEAPU8.buffer.byteLength >= largeRgbaBytes);
    } finally {
      pvrCoreMod._free(srcPtr);
      pvrCoreMod._free(dstPtr);
    }
  }

  // 8e. crunch-decoder subpath decode + memory growth past 2 MB initial
  {
    const encodedCrn = await textureCodecFacade.encode('crn', image, { format: 'BC1' });
    const growPtr = crnDec._malloc(8 * 1024 * 1024);
    assert.ok(growPtr !== 0, 'crunch-decoder 8 MB growth allocation failed');
    crnDec._free(growPtr);
    assert.ok(crnDec.HEAPU8.buffer.byteLength >= 8 * 1024 * 1024);

    const srcPtr = crnDec._malloc(encodedCrn.data.byteLength);
    assert.ok(srcPtr !== 0);
    try {
      crnDec.HEAPU8.set(encodedCrn.data, srcPtr);
      assert.equal(crnDec._crn_get_width(srcPtr, encodedCrn.data.byteLength), image.width);
      assert.equal(crnDec._crn_get_height(srcPtr, encodedCrn.data.byteLength), image.height);
      const dxtSize = crnDec._crn_get_uncompressed_size(srcPtr, encodedCrn.data.byteLength, 0);
      const dstPtr = crnDec._malloc(dxtSize);
      assert.ok(dstPtr !== 0);
      try {
        const ok = crnDec._tco_crn_decompress_level_faces(
          srcPtr,
          encodedCrn.data.byteLength,
          dstPtr,
          dxtSize,
          0
        );
        assert.equal(ok, 1, 'crunch-decoder level unpack failed');
      } finally {
        crnDec._free(dstPtr);
      }
    } finally {
      crnDec._free(srcPtr);
    }
  }

  console.log('[PASS] decode-only WASM subpaths + 4096x4096 ALLOW_MEMORY_GROWTH=1 verified');

  // 9. P1 tree-shakeable decode-only container & block decompressor subpaths
  {
    const astcSample = await textureCodecFacade.encode('astc', image, { blockX: 4, blockY: 4 });
    const pkmSample = await textureCodecFacade.encode('pkm', image, { format: 'ETC2_RGBA' });

    const singleDecodeFacade = new TextureDecodeFacade({
      decoders: [createAstcDecoder(), createPkmDecoder()],
    });
    assert.deepEqual(singleDecodeFacade.getRegisteredContainers().sort(), ['astc', 'pkm']);
    assert.equal(singleDecodeFacade.detectContainer(astcSample.data), 'astc');
    assert.equal(singleDecodeFacade.detectContainer(pkmSample.data), 'pkm');

    const previewAstc = await singleDecodeFacade.decodeAuto(astcSample.data);
    assert.equal(previewAstc.width, image.width);
    assert.equal(previewAstc.height, image.height);
    const previewPkm = await singleDecodeFacade.decodePreview('pkm', pkmSample.data);
    assert.equal(previewPkm.width, image.width);
    assert.equal(previewPkm.height, image.height);

    const directAstc = await new ASTCDecoder().decode(astcSample.data);
    assert.equal(directAstc.data.byteLength, image.width * image.height * 4);

    const allDecodeFacade = createTextureDecodeFacade();
    assert.equal(allDecodeFacade.getRegisteredContainers().length, 8);
    const autoDecoded = await textureDecodeFacade.decodeAuto(pkmSample.data);
    assert.equal(autoDecoded.width, image.width);

    const [astcBlock, etcBlock, bc7Block] = await Promise.all([
      compressByFormat(image, { format: '4x4' }),
      compressByFormat(image, { format: 'ETC2_RGBA' }),
      compressByFormat(image, { format: 'BC7' }),
    ]);
    const [dAstc, dEtc, dBc7] = await Promise.all([
      decompressAstc(astcBlock.data, { format: '4x4', width: image.width, height: image.height }),
      decompressEtc(etcBlock.data, { format: 'ETC2_RGBA', width: image.width, height: image.height }),
      decompressBcn(bc7Block.data, { format: 'BC7', width: image.width, height: image.height }),
    ]);
    assert.equal(dAstc.data.byteLength, image.width * image.height * 4);
    assert.equal(dEtc.data.byteLength, image.width * image.height * 4);
    assert.equal(dBc7.data.byteLength, image.width * image.height * 4);
    console.log('[PASS] P1 decode-only subpaths (decoders/*, decompressors/*, TextureDecodeFacade)');
  }

  console.log(`\nNode ESM zero-config verification PASSED in ${Date.now() - startMs} ms.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
