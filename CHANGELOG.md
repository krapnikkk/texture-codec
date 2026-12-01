# texture-codec

## 0.4.0

### Minor Changes

- a05b583: Expose lightweight zero-allocation ASTC HDR block header detection (`_tco_astc_has_hdr_blocks`) in `texture-codec/wasm/astc-decoder` (with TypeScript declarations in `ASTCDecoderModule`) for headerless `.astc` and KTX 1.0 containers without pixel decoding, context allocation, or `g_cached_context` eviction. Supports all 14 2D and 10 3D ASTC block footprints, valid FP16 vs U16 void-extent constant color blocks (including magenta LDR blocks), 1–4 partitions, dual-plane encodings, and all HDR CEMs (`{2, 3, 7, 11, 14, 15}`), keeping `astc-decoder.wasm` lightweight (45.4 KB, `INITIAL_MEMORY <= 4 MB`, strict-CSP clean). Also extends `decodePVRAstcHdrSubresources` (via backward-compatible `PVRAstcHdrDecodeOptions`) and `PVRDecoder` ASTC HDR decoding beyond `4×4` to cover all standard 2D/3D ASTC block sizes.

## 0.3.0

### Minor Changes

- 4c5526d: Add tree-shakeable decode-only container (`texture-codec/decoders`, `/decoders/cdn`, `/decoders/facade`, `/decoders/{astc,basis,crn,dds,ktx,ktx2,pkm,pvr}`) and block decompressor (`texture-codec/decompressors`, `/decompressors/{astc,bcn,etc,pvrtc,raw}`) subpath exports decoupled from `*Encoder`, `CompressorRegistry`, and encoder WASMs. `texture-codec/decoders` registers only the 7 decode-side bundled WASMs (excluding 4.56 MB of encoder WASMs), single-format entries emit only their own WASM when paired with `registerBundledWasmLoaders` (or 0 WASM under CDN/custom loaders), and `pnpm run test:treeshake` verifies zero encoder symbol and WASM leakage across all 18 entries and real Vite builds.

## 0.2.0

### Minor Changes

- 05c06e6: Add lightweight, strict-CSP-clean decode-only WASM subpath exports (`texture-codec/wasm/etc-decoder`, `texture-codec/wasm/astc-decoder`, `texture-codec/wasm/crunch-decoder`), extend `texture-codec/wasm/bcdec` to cover full BC1–BC7 decoding (including non-multiple-of-4 mip dimensions), route internal high-level decoders (`ETCDecompressor`, `ASTCDecompressor`, `CRNDecoder`, `BCNDecompressor`, and PVR ASTC HDR / signed EAC decode) to the lightweight decode-only WASMs by default, and reduce upfront `INITIAL_MEMORY` to 2–4 MB across all 6 decode targets (`etc-decoder`, `astc-decoder`, `crunch-decoder`, `bcdec`, `pvr-core`, `basis-transcoder`) with `ALLOW_MEMORY_GROWTH=1` verified on 4096×4096 textures. Existing `./wasm/etc`, `./wasm/astc`, `./wasm/crunch`, and high-level APIs remain 100% backward-compatible.

## 0.1.1

### Patch Changes

- cc90212: Rebuild all 5 Emscripten embind WASM modules (`astc`, `basis-encoder`, `basis-transcoder`, `ktx2`, `pvrtc`) with `-sDYNAMIC_EXECUTION=0` so all shipped `wasm/**/*.js` glue files contain zero `new Function` / `eval` calls and initialize cleanly under strict CSP (`script-src 'self' 'wasm-unsafe-eval'`). Also adds a static CSP regression guard in `wasm:provenance` and strict-CSP browser Module Worker E2E coverage.
