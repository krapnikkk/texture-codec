---
"texture-codec": minor
---

Expose lightweight zero-allocation ASTC HDR block header detection (`_tco_astc_has_hdr_blocks`) in `texture-codec/wasm/astc-decoder` (with TypeScript declarations in `ASTCDecoderModule`) for headerless `.astc` and KTX 1.0 containers without pixel decoding, context allocation, or `g_cached_context` eviction. Supports all 14 2D and 10 3D ASTC block footprints, valid FP16 vs U16 void-extent constant color blocks (including magenta LDR blocks), 1–4 partitions, dual-plane encodings, and all HDR CEMs (`{2, 3, 7, 11, 14, 15}`), keeping `astc-decoder.wasm` lightweight (45.4 KB, `INITIAL_MEMORY <= 4 MB`, strict-CSP clean). Also extends `decodePVRAstcHdrSubresources` (via backward-compatible `PVRAstcHdrDecodeOptions`) and `PVRDecoder` ASTC HDR decoding beyond `4×4` to cover all standard 2D/3D ASTC block sizes.
