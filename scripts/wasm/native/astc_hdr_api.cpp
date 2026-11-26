// SPDX-License-Identifier: Apache-2.0

#include "astcenc.h"

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <limits>

namespace
{
constexpr int InvalidArgument = -1;
constexpr int SizeOverflow = -2;
constexpr int SourceSizeMismatch = -3;
constexpr int DestinationSizeMismatch = -4;
constexpr int NonFiniteOutput = -5;
constexpr int NonFiniteInput = -6;
constexpr int InvalidQuality = -7;

// This WASM build is single-threaded, so exported compression calls cannot
// overlap. Reuse one context per quality preset and reset it between images.
astcenc_context* compression_contexts[6] {};

bool checked_multiply(std::size_t left, std::size_t right, std::size_t& result)
{
    if (left != 0 && right > std::numeric_limits<std::size_t>::max() / left)
    {
        return false;
    }
    result = left * right;
    return true;
}

float get_quality(unsigned int quality)
{
    switch (quality)
    {
    case 0: return ASTCENC_PRE_FASTEST;
    case 1: return ASTCENC_PRE_FAST;
    case 2: return ASTCENC_PRE_MEDIUM;
    case 3: return ASTCENC_PRE_THOROUGH;
    case 4: return ASTCENC_PRE_VERYTHOROUGH;
    case 5: return ASTCENC_PRE_EXHAUSTIVE;
    default: return -1.0f;
    }
}

astcenc_error get_compression_context(
    unsigned int quality,
    unsigned int block_width,
    unsigned int block_height,
    astcenc_context*& context)
{
    if (quality >= 6 || block_width != 4 || block_height != 4)
    {
        return ASTCENC_ERR_BAD_PARAM;
    }
    context = compression_contexts[quality];
    if (context != nullptr)
    {
        return ASTCENC_SUCCESS;
    }

    astcenc_config config {};
    astcenc_error status = astcenc_config_init(
        ASTCENC_PRF_HDR,
        block_width,
        block_height,
        1,
        get_quality(quality),
        0,
        &config);
    if (status != ASTCENC_SUCCESS)
    {
        return status;
    }
    status = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (status == ASTCENC_SUCCESS)
    {
        compression_contexts[quality] = context;
    }
    return status;
}
}

extern "C" int tco_astc_compress_hdr_rgba32f(
    const float* source,
    std::size_t source_float_count,
    std::uint8_t* destination,
    std::size_t destination_size,
    unsigned int width,
    unsigned int height,
    unsigned int block_width,
    unsigned int block_height,
    unsigned int quality)
{
    if (source == nullptr || destination == nullptr || width == 0 || height == 0 ||
        block_width == 0 || block_height == 0)
    {
        return InvalidArgument;
    }

    const float quality_value = get_quality(quality);
    if (quality_value < ASTCENC_PRE_FASTEST)
    {
        return InvalidQuality;
    }

    const std::size_t block_count_x = (width + block_width - 1U) / block_width;
    const std::size_t block_count_y = (height + block_height - 1U) / block_height;
    std::size_t block_count = 0;
    std::size_t expected_destination_size = 0;
    std::size_t texel_count = 0;
    std::size_t expected_float_count = 0;
    if (!checked_multiply(block_count_x, block_count_y, block_count) ||
        !checked_multiply(block_count, 16U, expected_destination_size) ||
        !checked_multiply(width, height, texel_count) ||
        !checked_multiply(texel_count, 4U, expected_float_count))
    {
        return SizeOverflow;
    }
    if (source_float_count != expected_float_count)
    {
        return SourceSizeMismatch;
    }
    if (destination_size != expected_destination_size)
    {
        return DestinationSizeMismatch;
    }
    for (std::size_t index = 0; index < source_float_count; ++index)
    {
        if (!std::isfinite(source[index]))
        {
            return NonFiniteInput;
        }
    }

    astcenc_context* context = nullptr;
    astcenc_error status = get_compression_context(
        quality,
        block_width,
        block_height,
        context);
    if (status != ASTCENC_SUCCESS)
    {
        return static_cast<int>(status);
    }

    void* slices[] = { const_cast<float*>(source) };
    astcenc_image image {
        width,
        height,
        1,
        ASTCENC_TYPE_F32,
        slices,
    };
    const astcenc_swizzle swizzle {
        ASTCENC_SWZ_R,
        ASTCENC_SWZ_G,
        ASTCENC_SWZ_B,
        ASTCENC_SWZ_A,
    };

    status = astcenc_compress_image(
        context,
        &image,
        &swizzle,
        destination,
        destination_size,
        0);
    const astcenc_error reset_status = astcenc_compress_reset(context);
    if (status != ASTCENC_SUCCESS)
    {
        return static_cast<int>(status);
    }
    return reset_status == ASTCENC_SUCCESS ? 0 : static_cast<int>(reset_status);
}

extern "C" int tco_astc_decompress_hdr_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    unsigned int width,
    unsigned int height,
    unsigned int block_width,
    unsigned int block_height)
{
    if (source == nullptr || destination == nullptr || width == 0 || height == 0 ||
        block_width == 0 || block_height == 0)
    {
        return InvalidArgument;
    }

    const std::size_t block_count_x = (width + block_width - 1U) / block_width;
    const std::size_t block_count_y = (height + block_height - 1U) / block_height;
    std::size_t block_count = 0;
    std::size_t expected_source_size = 0;
    std::size_t texel_count = 0;
    std::size_t expected_float_count = 0;
    if (!checked_multiply(block_count_x, block_count_y, block_count) ||
        !checked_multiply(block_count, 16U, expected_source_size) ||
        !checked_multiply(width, height, texel_count) ||
        !checked_multiply(texel_count, 4U, expected_float_count))
    {
        return SizeOverflow;
    }
    if (source_size != expected_source_size)
    {
        return SourceSizeMismatch;
    }
    if (destination_float_count != expected_float_count)
    {
        return DestinationSizeMismatch;
    }

    astcenc_config config {};
    astcenc_error status = astcenc_config_init(
        ASTCENC_PRF_HDR,
        block_width,
        block_height,
        1,
        ASTCENC_PRE_FASTEST,
        ASTCENC_FLG_DECOMPRESS_ONLY,
        &config);
    if (status != ASTCENC_SUCCESS)
    {
        return static_cast<int>(status);
    }

    astcenc_context* context = nullptr;
    status = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (status != ASTCENC_SUCCESS)
    {
        return static_cast<int>(status);
    }

    void* slices[] = { destination };
    astcenc_image image {
        width,
        height,
        1,
        ASTCENC_TYPE_F32,
        slices,
    };
    const astcenc_swizzle swizzle {
        ASTCENC_SWZ_R,
        ASTCENC_SWZ_G,
        ASTCENC_SWZ_B,
        ASTCENC_SWZ_A,
    };

    status = astcenc_decompress_image(context, source, source_size, &image, &swizzle, 0);
    astcenc_context_free(context);
    if (status != ASTCENC_SUCCESS)
    {
        return static_cast<int>(status);
    }

    for (std::size_t index = 0; index < destination_float_count; ++index)
    {
        if (!std::isfinite(destination[index]))
        {
            return NonFiniteOutput;
        }
    }

    return 0;
}
