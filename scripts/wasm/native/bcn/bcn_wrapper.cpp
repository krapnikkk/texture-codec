// BCN Encode/Decode WASM Wrapper
// Exposes rgbcx library functions to JavaScript

#include "rgbcx.h"
#include <emscripten.h>
#include <cstring>

// BC7 support
#define BC7ENC_IMPLEMENTATION
#include "bc7enc.c"
#include "bc7decomp.cpp"

// BC6H support
#define BC6H_ENC_IMPLEMENTATION
#include "bc6h_enc.h"

namespace {

// rgbcx no longer exposes BC2 encoder APIs in newer versions.
// Implement BC2 (DXT3) block encoding locally:
// - First 8 bytes: explicit 4-bit alpha for 16 texels
// - Last 8 bytes: BC1 color block
inline void encode_bc2_alpha_block(uint8_t* pDst, const uint8_t* pPixels) {
    for (uint32_t i = 0; i < 16; ++i) {
        const uint8_t a = pPixels[i * 4 + 3];
        const uint8_t a4 = static_cast<uint8_t>((a + 8) >> 4); // round 8-bit to 4-bit
        const uint32_t byte_idx = i >> 1;
        if ((i & 1U) == 0) {
            pDst[byte_idx] = static_cast<uint8_t>((pDst[byte_idx] & 0xF0U) | (a4 & 0x0FU));
        } else {
            pDst[byte_idx] = static_cast<uint8_t>((pDst[byte_idx] & 0x0FU) | ((a4 & 0x0FU) << 4));
        }
    }
}

inline void encode_bc2_block(uint32_t level, void* pDst, const uint8_t* pPixels) {
    uint8_t* pBlock = static_cast<uint8_t*>(pDst);
    std::memset(pBlock, 0, 16);
    encode_bc2_alpha_block(pBlock, pPixels);
    // BC2 color payload is BC1 color block
    rgbcx::encode_bc1(level, pBlock + 8, pPixels, false, false);
}

inline void encode_bc2_block_flags(void* pDst, const uint8_t* pPixels, uint32_t flags, uint32_t total_orderings_to_try) {
    uint8_t* pBlock = static_cast<uint8_t*>(pDst);
    std::memset(pBlock, 0, 16);
    encode_bc2_alpha_block(pBlock, pPixels);
    // Force disable 3-color related flags to keep BC2-compatible color payload.
    const uint32_t sanitized_flags =
        flags & ~(rgbcx::cEncodeBC1Use3ColorBlocks | rgbcx::cEncodeBC1Use3ColorBlocksForBlackPixels);
    rgbcx::encode_bc1(
        pBlock + 8,
        pPixels,
        sanitized_flags,
        total_orderings_to_try,
        rgbcx::DEFAULT_TOTAL_ORDERINGS_TO_TRY3
    );
}

} // namespace

extern "C" {

// Initialize the library
EMSCRIPTEN_KEEPALIVE
void init(int mode) {
    rgbcx::init(static_cast<rgbcx::bc1_approx_mode>(mode));
}

// ============================================================================
// BC1 Encoding
// ============================================================================

// BC1 encoding with level parameter
EMSCRIPTEN_KEEPALIVE
void encode_bc1_level(uint32_t level, void* pDst, const uint8_t* pPixels, bool allow_3color, bool use_transparent_texels_for_black) {
    rgbcx::encode_bc1(level, pDst, pPixels, allow_3color, use_transparent_texels_for_black);
}

// BC1 encoding with flags
EMSCRIPTEN_KEEPALIVE
void encode_bc1_flags(void* pDst, const uint8_t* pPixels, uint32_t flags, uint32_t total_orderings_to_try, uint32_t total_orderings_to_try3) {
    rgbcx::encode_bc1(pDst, pPixels, flags, total_orderings_to_try, total_orderings_to_try3);
}

// BC1 solid block encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc1_solid_block(void* pDst, uint32_t fr, uint32_t fg, uint32_t fb, bool allow_3color) {
    rgbcx::encode_bc1_solid_block(pDst, fr, fg, fb, allow_3color);
}

// ============================================================================
// BC2 Encoding
// ============================================================================

// BC2 encoding with level parameter
EMSCRIPTEN_KEEPALIVE
void encode_bc2_level(uint32_t level, void* pDst, const uint8_t* pPixels) {
    encode_bc2_block(level, pDst, pPixels);
}

// BC2 encoding with flags
EMSCRIPTEN_KEEPALIVE
void encode_bc2_flags(void* pDst, const uint8_t* pPixels, uint32_t flags, uint32_t total_orderings_to_try) {
    encode_bc2_block_flags(pDst, pPixels, flags, total_orderings_to_try);
}

// ============================================================================
// BC3 Encoding
// ============================================================================

// BC3 encoding with level parameter
EMSCRIPTEN_KEEPALIVE
void encode_bc3_level(uint32_t level, void* pDst, const uint8_t* pPixels) {
    rgbcx::encode_bc3(level, pDst, pPixels);
}

// BC3 encoding with flags
EMSCRIPTEN_KEEPALIVE
void encode_bc3_flags(void* pDst, const uint8_t* pPixels, uint32_t flags, uint32_t total_orderings_to_try) {
    rgbcx::encode_bc3(pDst, pPixels, flags, total_orderings_to_try);
}

// ============================================================================
// BC4 Encoding
// ============================================================================

// BC4 encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc4(void* pDst, const uint8_t* pPixels, uint32_t stride) {
    rgbcx::encode_bc4(pDst, pPixels, stride);
}

// ============================================================================
// BC5 Encoding
// ============================================================================

// BC5 encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc5(void* pDst, const uint8_t* pPixels, uint32_t chan0, uint32_t chan1, uint32_t stride) {
    rgbcx::encode_bc5(pDst, pPixels, chan0, chan1, stride);
}

// ============================================================================
// Decoding Functions
// ============================================================================

// BC1 unpacking
EMSCRIPTEN_KEEPALIVE
bool unpack_bc1(const void* pBlock_bits, void* pPixels, bool set_alpha, int mode) {
    return rgbcx::unpack_bc1(pBlock_bits, pPixels, set_alpha, static_cast<rgbcx::bc1_approx_mode>(mode));
}

// BC4 unpacking
EMSCRIPTEN_KEEPALIVE
void unpack_bc4(const void* pBlock_bits, uint8_t* pPixels, uint32_t stride) {
    rgbcx::unpack_bc4(pBlock_bits, pPixels, stride);
}

// ============================================================================
// Memory Management Helpers
// ============================================================================

EMSCRIPTEN_KEEPALIVE
void* allocate(size_t size) {
    return malloc(size);
}

EMSCRIPTEN_KEEPALIVE
void deallocate(void* ptr) {
    free(ptr);
}

// ============================================================================
// Constants Export
// ============================================================================

EMSCRIPTEN_KEEPALIVE
uint32_t get_min_level() {
    return rgbcx::MIN_LEVEL;
}

EMSCRIPTEN_KEEPALIVE
uint32_t get_max_level() {
    return rgbcx::MAX_LEVEL;
}

EMSCRIPTEN_KEEPALIVE
uint32_t get_default_total_orderings() {
    return rgbcx::DEFAULT_TOTAL_ORDERINGS_TO_TRY;
}

// BC1 approximation modes
EMSCRIPTEN_KEEPALIVE
int get_bc1_ideal_mode() {
    return static_cast<int>(rgbcx::bc1_approx_mode::cBC1Ideal);
}

EMSCRIPTEN_KEEPALIVE
int get_bc1_nvidia_mode() {
    return static_cast<int>(rgbcx::bc1_approx_mode::cBC1NVidia);
}

EMSCRIPTEN_KEEPALIVE
int get_bc1_amd_mode() {
    return static_cast<int>(rgbcx::bc1_approx_mode::cBC1AMD);
}

EMSCRIPTEN_KEEPALIVE
int get_bc1_ideal_round4_mode() {
    return static_cast<int>(rgbcx::bc1_approx_mode::cBC1IdealRound4);
}

// ============================================================================
// Batch Image Processing Functions
// ============================================================================

// BC1 batch encoding - processes entire image at once
EMSCRIPTEN_KEEPALIVE
void encode_bc1_image(uint32_t level, void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height,
                      bool allow_3color, bool use_transparent) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Extract 4x4 block from source image
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;
                    block[dstIdx + 0] = pSrc[srcIdx + 0];
                    block[dstIdx + 1] = pSrc[srcIdx + 1];
                    block[dstIdx + 2] = pSrc[srcIdx + 2];
                    block[dstIdx + 3] = pSrc[srcIdx + 3];
                }
            }

            // Encode block
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 8;
            rgbcx::encode_bc1(level, pDstBlock, block, allow_3color, use_transparent);
        }
    }
}

// BC2 batch encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc2_image(uint32_t level, void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Extract 4x4 block
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;
                    block[dstIdx + 0] = pSrc[srcIdx + 0];
                    block[dstIdx + 1] = pSrc[srcIdx + 1];
                    block[dstIdx + 2] = pSrc[srcIdx + 2];
                    block[dstIdx + 3] = pSrc[srcIdx + 3];
                }
            }

            // Encode block
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 16;
            encode_bc2_block(level, pDstBlock, block);
        }
    }
}

// BC3 batch encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc3_image(uint32_t level, void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Extract 4x4 block
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;
                    block[dstIdx + 0] = pSrc[srcIdx + 0];
                    block[dstIdx + 1] = pSrc[srcIdx + 1];
                    block[dstIdx + 2] = pSrc[srcIdx + 2];
                    block[dstIdx + 3] = pSrc[srcIdx + 3];
                }
            }

            // Encode block
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 16;
            rgbcx::encode_bc3(level, pDstBlock, block);
        }
    }
}

// BC4 batch encoding - converts to grayscale first
EMSCRIPTEN_KEEPALIVE
void encode_bc4_image(void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height, uint32_t channel) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64]; // RGBA format for compatibility with encode_bc4

            // Extract 4x4 block and convert to grayscale
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;

                    // Calculate grayscale value (ITU-R BT.709)
                    uint8_t r = pSrc[srcIdx + 0];
                    uint8_t g = pSrc[srcIdx + 1];
                    uint8_t b = pSrc[srcIdx + 2];
                    uint8_t gray = (uint8_t)((r * 0.2126f + g * 0.7152f + b * 0.0722f) + 0.5f);

                    // Store grayscale value in R channel
                    block[dstIdx + 0] = gray;
                    block[dstIdx + 1] = 0;
                    block[dstIdx + 2] = 0;
                    block[dstIdx + 3] = 0;
                }
            }

            // Encode block using R channel (which now contains grayscale) with stride=4
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 8;
            rgbcx::encode_bc4(pDstBlock, block, 4); // stride=4, encode channel 0 (R=grayscale)
        }
    }
}

// BC5 batch encoding
EMSCRIPTEN_KEEPALIVE
void encode_bc5_image(void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height,
                      uint32_t chan0, uint32_t chan1) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Extract 4x4 block
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;
                    block[dstIdx + 0] = pSrc[srcIdx + 0];
                    block[dstIdx + 1] = pSrc[srcIdx + 1];
                    block[dstIdx + 2] = pSrc[srcIdx + 2];
                    block[dstIdx + 3] = pSrc[srcIdx + 3];
                }
            }

            // Encode block
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 16;
            rgbcx::encode_bc5(pDstBlock, block, chan0, chan1, 4);
        }
    }
}

// BC1 batch decoding - processes entire image at once
EMSCRIPTEN_KEEPALIVE
void decode_bc1_image(const void* pSrc, void* pDst,
                      uint32_t width, uint32_t height,
                      bool set_alpha, int mode) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Decode block
            const uint8_t* pSrcBlock = static_cast<const uint8_t*>(pSrc) + (by * blocksX + bx) * 8;
            rgbcx::unpack_bc1(pSrcBlock, block, set_alpha, static_cast<rgbcx::bc1_approx_mode>(mode));

            // Copy decoded block to destination image
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = (y * 4 + x) * 4;
                    uint32_t dstIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    static_cast<uint8_t*>(pDst)[dstIdx + 0] = block[srcIdx + 0];
                    static_cast<uint8_t*>(pDst)[dstIdx + 1] = block[srcIdx + 1];
                    static_cast<uint8_t*>(pDst)[dstIdx + 2] = block[srcIdx + 2];
                    static_cast<uint8_t*>(pDst)[dstIdx + 3] = block[srcIdx + 3];
                }
            }
        }
    }
}

// BC4 batch decoding - outputs RGBA with grayscale visualization
EMSCRIPTEN_KEEPALIVE
void decode_bc4_image(const void* pSrc, void* pDst,
                      uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64]; // Use RGBA format for unpack_bc4

            // Initialize block to zero
            memset(block, 0, 64);

            // Decode block - unpack_bc4 expects stride for RGBA format
            const uint8_t* pSrcBlock = static_cast<const uint8_t*>(pSrc) + (by * blocksX + bx) * 8;
            rgbcx::unpack_bc4(pSrcBlock, block, 4); // stride=4 for RGBA, writes to R channel

            // Copy decoded block to destination image as grayscale RGBA
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = (y * 4 + x) * 4;
                    uint32_t dstIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint8_t value = block[srcIdx]; // Read from R channel

                    // Output as grayscale RGBA
                    static_cast<uint8_t*>(pDst)[dstIdx + 0] = value; // R
                    static_cast<uint8_t*>(pDst)[dstIdx + 1] = value; // G
                    static_cast<uint8_t*>(pDst)[dstIdx + 2] = value; // B
                    static_cast<uint8_t*>(pDst)[dstIdx + 3] = 255;   // A
                }
            }
        }
    }
}

// ============================================================================
// BC7 Encoding/Decoding
// ============================================================================

// Initialize BC7 encoder (must be called once before encoding)
EMSCRIPTEN_KEEPALIVE
void init_bc7() {
    bc7enc_compress_block_init();
}

// BC7 batch encoding with quality parameter (0-4)
EMSCRIPTEN_KEEPALIVE
void encode_bc7_image(void* pDst, const uint8_t* pSrc,
                      uint32_t width, uint32_t height, uint32_t quality) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    // Setup compression parameters
    bc7enc_compress_block_params params;
    bc7enc_compress_block_params_init(&params);
    params.m_uber_level = (quality > BC7ENC_MAX_UBER_LEVEL) ? BC7ENC_MAX_UBER_LEVEL : quality;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            uint8_t block[64];

            // Extract 4x4 block
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    uint32_t dstIdx = (y * 4 + x) * 4;
                    block[dstIdx + 0] = pSrc[srcIdx + 0];
                    block[dstIdx + 1] = pSrc[srcIdx + 1];
                    block[dstIdx + 2] = pSrc[srcIdx + 2];
                    block[dstIdx + 3] = pSrc[srcIdx + 3];
                }
            }

            // Encode block (16 bytes output)
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 16;
            bc7enc_compress_block(pDstBlock, block, &params);
        }
    }
}

// BC7 batch decoding
EMSCRIPTEN_KEEPALIVE
void decode_bc7_image(const void* pSrc, void* pDst,
                      uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            bc7decomp::color_rgba block[16]; // 4x4 pixels

            // Decode block
            const uint8_t* pSrcBlock = static_cast<const uint8_t*>(pSrc) + (by * blocksX + bx) * 16;
            bc7decomp::unpack_bc7(pSrcBlock, block);

            // Copy decoded block to destination image
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = y * 4 + x;
                    uint32_t dstIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 4;
                    static_cast<uint8_t*>(pDst)[dstIdx + 0] = block[srcIdx].r;
                    static_cast<uint8_t*>(pDst)[dstIdx + 1] = block[srcIdx].g;
                    static_cast<uint8_t*>(pDst)[dstIdx + 2] = block[srcIdx].b;
                    static_cast<uint8_t*>(pDst)[dstIdx + 3] = block[srcIdx].a;
                }
            }
        }
    }
}

// ============================================================================
// BC6H Encoding/Decoding (HDR format - expects float RGB input)
// ============================================================================

// BC6H batch encoding (unsigned format)
// Input: float RGB values (pSrc should point to float array with 3 floats per pixel)
EMSCRIPTEN_KEEPALIVE
void encode_bc6h_image(void* pDst, const float* pSrc,
                       uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            float block[48]; // 4x4 pixels * 3 channels (RGB)

            // Extract 4x4 block
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 3;
                    uint32_t dstIdx = (y * 4 + x) * 3;
                    block[dstIdx + 0] = pSrc[srcIdx + 0]; // R
                    block[dstIdx + 1] = pSrc[srcIdx + 1]; // G
                    block[dstIdx + 2] = pSrc[srcIdx + 2]; // B
                }
            }

            // Encode block (16 bytes output)
            uint8_t* pDstBlock = static_cast<uint8_t*>(pDst) + (by * blocksX + bx) * 16;
            bc6h_enc::EncodeBC6HU(pDstBlock, block);
        }
    }
}

// BC6H batch decoding (unsigned format)
// Output: float RGB values (pDst should point to float array with 3 floats per pixel)
EMSCRIPTEN_KEEPALIVE
void decode_bc6h_image(const void* pSrc, float* pDst,
                       uint32_t width, uint32_t height) {
    uint32_t blocksX = width / 4;
    uint32_t blocksY = height / 4;

    for (uint32_t by = 0; by < blocksY; by++) {
        for (uint32_t bx = 0; bx < blocksX; bx++) {
            float block[48]; // 4x4 pixels * 3 channels (RGB)

            // Decode block
            const uint8_t* pSrcBlock = static_cast<const uint8_t*>(pSrc) + (by * blocksX + bx) * 16;
            bc6h_enc::DecodeBC6HU(block, pSrcBlock);

            // Copy decoded block to destination image
            for (uint32_t y = 0; y < 4; y++) {
                for (uint32_t x = 0; x < 4; x++) {
                    uint32_t srcIdx = (y * 4 + x) * 3;
                    uint32_t dstIdx = ((by * 4 + y) * width + (bx * 4 + x)) * 3;
                    pDst[dstIdx + 0] = block[srcIdx + 0]; // R
                    pDst[dstIdx + 1] = block[srcIdx + 1]; // G
                    pDst[dstIdx + 2] = block[srcIdx + 2]; // B
                }
            }
        }
    }
}

} // extern "C"
