---
"texture-codec": minor
---

Add lightweight, strict-CSP-clean decode-only WASM subpath exports (`texture-codec/wasm/etc-decoder`, `texture-codec/wasm/astc-decoder`, `texture-codec/wasm/crunch-decoder`), extend `texture-codec/wasm/bcdec` to cover full BC1–BC7 decoding (including non-multiple-of-4 mip dimensions), route internal high-level decoders (`ETCDecompressor`, `ASTCDecompressor`, `CRNDecoder`, `BCNDecompressor`, and PVR ASTC HDR / signed EAC decode) to the lightweight decode-only WASMs by default, and reduce upfront `INITIAL_MEMORY` to 2–4 MB across all 6 decode targets (`etc-decoder`, `astc-decoder`, `crunch-decoder`, `bcdec`, `pvr-core`, `basis-transcoder`) with `ALLOW_MEMORY_GROWTH=1` verified on 4096×4096 textures. Existing `./wasm/etc`, `./wasm/astc`, `./wasm/crunch`, and high-level APIs remain 100% backward-compatible.
