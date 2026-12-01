// SPDX-License-Identifier: Apache-2.0

#include "astcenc.h"

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <limits>

namespace {

constexpr int InvalidArgument = -1;
constexpr int SizeOverflow = -2;
constexpr int SourceSizeMismatch = -3;
constexpr int DestinationSizeMismatch = -4;
constexpr int NonFiniteOutput = -5;
constexpr int AllocationFailed = -6;

struct CachedDecompressContext {
  astcenc_context* context = nullptr;
  astcenc_profile profile = ASTCENC_PRF_LDR_SRGB;
  unsigned int block_x = 0;
  unsigned int block_y = 0;
  unsigned int block_z = 0;
};

// Single-threaded WASM module: keep at most one active decompress context so
// batch thumbnail decodes for the same block footprint avoid rebuilding the
// ~3.5 MB partition table on every call while bounding steady-state heap use.
CachedDecompressContext g_cached_context {};

bool checked_multiply(std::size_t left, std::size_t right, std::size_t& result) {
  if (left != 0 && right > std::numeric_limits<std::size_t>::max() / left) {
    return false;
  }
  result = left * right;
  return true;
}

void release_cached_context() {
  if (g_cached_context.context != nullptr) {
    astcenc_context_free(g_cached_context.context);
    g_cached_context.context = nullptr;
    g_cached_context.block_x = 0;
    g_cached_context.block_y = 0;
    g_cached_context.block_z = 0;
  }
}

astcenc_error acquire_decompress_context(
    astcenc_profile profile,
    unsigned int block_x,
    unsigned int block_y,
    unsigned int block_z,
    astcenc_context*& out_context) {
  if (g_cached_context.context != nullptr &&
      g_cached_context.profile == profile &&
      g_cached_context.block_x == block_x &&
      g_cached_context.block_y == block_y &&
      g_cached_context.block_z == block_z) {
    out_context = g_cached_context.context;
    return ASTCENC_SUCCESS;
  }

  release_cached_context();

  astcenc_config config {};
  astcenc_error status = astcenc_config_init(
      profile,
      block_x,
      block_y,
      block_z,
      ASTCENC_PRE_FASTEST,
      ASTCENC_FLG_DECOMPRESS_ONLY,
      &config);
  if (status != ASTCENC_SUCCESS) {
    return status;
  }

  astcenc_context* context = nullptr;
  status = astcenc_context_alloc(&config, 1, &context, nullptr);
  if (status != ASTCENC_SUCCESS) {
    return status;
  }

  g_cached_context.context = context;
  g_cached_context.profile = profile;
  g_cached_context.block_x = block_x;
  g_cached_context.block_y = block_y;
  g_cached_context.block_z = block_z;
  out_context = context;
  return ASTCENC_SUCCESS;
}

bool compute_geometry(
    unsigned int width,
    unsigned int height,
    unsigned int depth,
    unsigned int block_width,
    unsigned int block_height,
    unsigned int block_depth,
    std::size_t& expected_source_size,
    std::size_t& texel_count,
    std::size_t& slice_texel_count) {
  const std::size_t blocks_x = (static_cast<std::size_t>(width) + block_width - 1U) / block_width;
  const std::size_t blocks_y = (static_cast<std::size_t>(height) + block_height - 1U) / block_height;
  const std::size_t blocks_z = (static_cast<std::size_t>(depth) + block_depth - 1U) / block_depth;
  std::size_t blocks_xy = 0;
  std::size_t block_count = 0;
  if (!checked_multiply(blocks_x, blocks_y, blocks_xy) ||
      !checked_multiply(blocks_xy, blocks_z, block_count) ||
      !checked_multiply(block_count, 16U, expected_source_size) ||
      !checked_multiply(width, height, slice_texel_count) ||
      !checked_multiply(slice_texel_count, depth, texel_count)) {
    return false;
  }
  return true;
}

}  // namespace

extern "C" {

void tco_astc_release_context() {
  release_cached_context();
}

int tco_astc_decompress_ldr_rgba8(
    const std::uint8_t* source,
    std::size_t source_size,
    std::uint8_t* destination,
    std::size_t destination_size,
    unsigned int width,
    unsigned int height,
    unsigned int depth,
    unsigned int block_width,
    unsigned int block_height,
    unsigned int block_depth,
    unsigned int is_srgb) {
  if (source == nullptr || destination == nullptr ||
      width == 0 || height == 0 || depth == 0 ||
      block_width == 0 || block_height == 0 || block_depth == 0 ||
      is_srgb > 1U) {
    return InvalidArgument;
  }

  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t slice_texel_count = 0;
  std::size_t expected_destination_size = 0;
  std::size_t slice_byte_size = 0;
  if (!compute_geometry(
          width, height, depth,
          block_width, block_height, block_depth,
          expected_source_size, texel_count, slice_texel_count) ||
      !checked_multiply(texel_count, 4U, expected_destination_size) ||
      !checked_multiply(slice_texel_count, 4U, slice_byte_size)) {
    return SizeOverflow;
  }
  if (source_size != expected_source_size) {
    return SourceSizeMismatch;
  }
  if (destination_size != expected_destination_size) {
    return DestinationSizeMismatch;
  }

  const astcenc_profile profile =
      is_srgb == 1U ? ASTCENC_PRF_LDR_SRGB : ASTCENC_PRF_LDR;
  astcenc_context* context = nullptr;
  astcenc_error status = acquire_decompress_context(
      profile, block_width, block_height, block_depth, context);
  if (status != ASTCENC_SUCCESS) {
    return static_cast<int>(status);
  }

  void* single_slice[1] = { destination };
  void** slices = single_slice;
  if (depth > 1U) {
    std::size_t pointer_bytes = 0;
    if (!checked_multiply(depth, sizeof(void*), pointer_bytes)) {
      return SizeOverflow;
    }
    slices = static_cast<void**>(std::malloc(pointer_bytes));
    if (slices == nullptr) {
      return AllocationFailed;
    }
    for (unsigned int z = 0; z < depth; ++z) {
      slices[z] = destination + static_cast<std::size_t>(z) * slice_byte_size;
    }
  }

  astcenc_image image {
    width,
    height,
    depth,
    ASTCENC_TYPE_U8,
    slices,
  };
  const astcenc_swizzle swizzle {
    ASTCENC_SWZ_R,
    ASTCENC_SWZ_G,
    ASTCENC_SWZ_B,
    ASTCENC_SWZ_A,
  };

  status = astcenc_decompress_image(context, source, source_size, &image, &swizzle, 0);
  if (depth > 1U) {
    std::free(slices);
  }
  return status == ASTCENC_SUCCESS ? 0 : static_cast<int>(status);
}

int tco_astc_decompress_hdr_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    unsigned int width,
    unsigned int height,
    unsigned int depth,
    unsigned int block_width,
    unsigned int block_height,
    unsigned int block_depth) {
  if (source == nullptr || destination == nullptr ||
      width == 0 || height == 0 || depth == 0 ||
      block_width == 0 || block_height == 0 || block_depth == 0) {
    return InvalidArgument;
  }

  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t slice_texel_count = 0;
  std::size_t expected_float_count = 0;
  std::size_t slice_float_count = 0;
  if (!compute_geometry(
          width, height, depth,
          block_width, block_height, block_depth,
          expected_source_size, texel_count, slice_texel_count) ||
      !checked_multiply(texel_count, 4U, expected_float_count) ||
      !checked_multiply(slice_texel_count, 4U, slice_float_count)) {
    return SizeOverflow;
  }
  if (source_size != expected_source_size) {
    return SourceSizeMismatch;
  }
  if (destination_float_count != expected_float_count) {
    return DestinationSizeMismatch;
  }

  astcenc_context* context = nullptr;
  astcenc_error status = acquire_decompress_context(
      ASTCENC_PRF_HDR, block_width, block_height, block_depth, context);
  if (status != ASTCENC_SUCCESS) {
    return static_cast<int>(status);
  }

  void* single_slice[1] = { destination };
  void** slices = single_slice;
  if (depth > 1U) {
    std::size_t pointer_bytes = 0;
    if (!checked_multiply(depth, sizeof(void*), pointer_bytes)) {
      return SizeOverflow;
    }
    slices = static_cast<void**>(std::malloc(pointer_bytes));
    if (slices == nullptr) {
      return AllocationFailed;
    }
    for (unsigned int z = 0; z < depth; ++z) {
      slices[z] = destination + static_cast<std::size_t>(z) * slice_float_count;
    }
  }

  astcenc_image image {
    width,
    height,
    depth,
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
  if (depth > 1U) {
    std::free(slices);
  }
  if (status != ASTCENC_SUCCESS) {
    return static_cast<int>(status);
  }

  for (std::size_t index = 0; index < destination_float_count; ++index) {
    if (!std::isfinite(destination[index])) {
      return NonFiniteOutput;
    }
  }

  return 0;
}

}  // extern "C"
