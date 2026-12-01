# 旧 Codec 仓库冻结与去 Fork 策略

自 2026-11-26 起，所有个人 fork 子模块均已退出主仓依赖链。旧 codec 仓库
（`bcnenc`、`crunch`、`pvrtc_compressor`）全部直接固定到**官方上游仓库与官方 commit**，
必要的 WASM 绑定代码与最小兼容补丁统一收敛到父仓库 `scripts/wasm/native/` 与
`scripts/wasm/patches/` 中，构建期仅在 `.tmp/wasm-build/` 临时目录内打补丁，不污染任何子模块。
精确清单由 `docs/wasm-frozen-codecs.json` 维护。

| Codec | 官方 upstream | 冻结 pin（官方 commit） | 仓内补丁 | 仓内绑定入口 |
|---|---|---|---|---|
| BCN | `richgel999/bc7enc` | `f66c2e4` | 无（BC6H 拆分为独立官方子模块 `0xc0de/bc6h_enc`） | `scripts/wasm/native/bcn/bcn_wrapper.cpp`, `bcn_api.cpp` |
| Crunch | `BinomialLLC/crunch` | `36479bc` | `patches/crunch/0001-emscripten-timer.patch` | `scripts/wasm/native/crunch_asset_api.cpp` |
| PVRTC | `FrozenStormInteractive/pvrtc-compressor` | `ac1edb3` | `patches/pvrtc_compressor/0001-include-bitmap.patch` | `scripts/wasm/native/pvrtc/bindings.cpp` |

## 冻结规则

- 不依赖个人 GitHub fork，不追踪分支，不做定期 upstream merge，不在子模块历史中维护本地提交。
- emsdk 兼容问题优先通过 `scripts/wasm/native/` 适配层或 `scripts/wasm/patches/` 最小补丁解决。
- 只有严重安全修复、emsdk 已无法构建或已认证的正确性缺陷可以触发解冻评审。
- 解冻或调整补丁必须作为独立批次，同步更新 WASM 产物、provenance、SBOM 与固定样本证据，
  并通过 `pnpm run verify:wasm-source`、`pnpm run wasm:provenance` 与完整认证测试。
- `pnpm run wasm:dependencies` 会校验所有冻结子模块的官方上游 URL、gitlink、provenance、SBOM、
  补丁文件与本地绑定文件存在性，并阻断 `.gitmodules`/provenance/SBOM 中重新引入个人 fork。

## 已退役与替换实现

- **ETCPACK 已退役**：非 OSI 许可的 `Ericsson/ETCPACK` 已完全移除，由
  `google/etc2comp`（Apache-2.0，编码）与 `hglm/detex`（ISC，解码）构成的统一 `etc.{js,wasm}` 替代；
  同时 `KTX-Software` 编译参数显式关闭 `-DLIBKTX_FEATURE_ETC_UNPACK=OFF`，移除其内置的 Ericsson `etcdec.cxx`。
- **ASTC Encoder 已回归官方上游**：`third_party/astc_encoder` 直接固定 `ARM-software/astc-encoder`
  v5.7.0（`baff485`），Embind 包装移至 `scripts/wasm/native/astc/astcenc_wasm.cpp`。
- **BC6H Encoder 独立化**：`0xc0de/bc6h_enc`（MIT，`5994703`）拆分为独立官方子模块，不再混入 `bcnenc` fork。
- **活跃解码替代**：`iOrange/bcdec`（MIT，`93628fe`）继续保持 `active` 生命周期，承担全部 BC1–BC7、signed BC4/BC5 与 BC6H 解码；独立只解码子路径 `etc-decoder`（纯 ISC `detex`）、`astc-decoder`（`ASTCENC_DECOMPRESSOR=ON`）与 `crunch-decoder`（仅头文件 `inc/crn_decomp.h` + `crunch_asset_api.cpp`，不修改冻结的 `third_party/crunch` 固定提交）在解码路径按需加载。
- **归档官方上游**：`google/image-compression`（Apache-2.0，`eafcd80`）无补丁直接固定，承担 PVRTC1 2bpp 编码。
