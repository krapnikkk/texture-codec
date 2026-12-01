---
"texture-codec": minor
---

Add tree-shakeable decode-only container (`texture-codec/decoders`, `/decoders/cdn`, `/decoders/facade`, `/decoders/{astc,basis,crn,dds,ktx,ktx2,pkm,pvr}`) and block decompressor (`texture-codec/decompressors`, `/decompressors/{astc,bcn,etc,pvrtc,raw}`) subpath exports decoupled from `*Encoder`, `CompressorRegistry`, and encoder WASMs. `texture-codec/decoders` registers only the 7 decode-side bundled WASMs (excluding 4.56 MB of encoder WASMs), single-format entries emit only their own WASM when paired with `registerBundledWasmLoaders` (or 0 WASM under CDN/custom loaders), and `pnpm run test:treeshake` verifies zero encoder symbol and WASM leakage across all 18 entries and real Vite builds.
