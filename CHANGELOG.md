# texture-codec

## 0.1.1

### Patch Changes

- cc90212: Rebuild all 5 Emscripten embind WASM modules (`astc`, `basis-encoder`, `basis-transcoder`, `ktx2`, `pvrtc`) with `-sDYNAMIC_EXECUTION=0` so all shipped `wasm/**/*.js` glue files contain zero `new Function` / `eval` calls and initialize cleanly under strict CSP (`script-src 'self' 'wasm-unsafe-eval'`). Also adds a static CSP regression guard in `wasm:provenance` and strict-CSP browser Module Worker E2E coverage.
