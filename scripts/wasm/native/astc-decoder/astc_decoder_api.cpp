// SPDX-License-Identifier: Apache-2.0

#include "astcenc.h"

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <limits>

namespace {

constexpr int InvalidArgument = -1;
constexpr int SizeOverflow = -2;
constexpr int SourceSizeMismatch = -3;
constexpr int DestinationSizeMismatch = -4;
constexpr int NonFiniteOutput = -5;
constexpr int AllocationFailed = -6;
constexpr int InvalidBlockSize = -7;

// HDR Color Endpoint Modes per Khronos ASTC spec / astcenc_internal.h:
// 2: HDR_LUMINANCE_LARGE_RANGE, 3: HDR_LUMINANCE_SMALL_RANGE,
// 7: HDR_RGB_SCALE (note: 6 is LDR RGB_SCALE), 11: HDR_RGB,
// 14: HDR_RGB_LDR_ALPHA, 15: HDR_RGBA.
constexpr std::uint32_t HdrCemMask =
    (1U << 2) | (1U << 3) | (1U << 7) | (1U << 11) | (1U << 14) | (1U << 15);

struct IseSize {
  std::uint8_t scale;
  std::uint8_t divisor;
};

// First 12 ISE quantization methods (QUANT_2 .. QUANT_32) used by weight grids
// and QUANT_6 (index 4) minimum threshold for color endpoint integer sequences.
constexpr IseSize kIseSizes[12] = {
    { 1, 0 },  // QUANT_2
    { 8, 2 },  // QUANT_3
    { 2, 0 },  // QUANT_4
    { 7, 1 },  // QUANT_5
    { 13, 2 }, // QUANT_6
    { 3, 0 },  // QUANT_8
    { 10, 1 }, // QUANT_10
    { 18, 2 }, // QUANT_12
    { 4, 0 },  // QUANT_16
    { 13, 1 }, // QUANT_20
    { 23, 2 }, // QUANT_24
    { 5, 0 },  // QUANT_32
};

inline unsigned int ise_bitcount(unsigned int count, unsigned int quant_mode) {
  if (quant_mode >= 12U) {
    return 1024U;
  }
  const unsigned int divisor = (static_cast<unsigned int>(kIseSizes[quant_mode].divisor) << 1) + 1U;
  return (static_cast<unsigned int>(kIseSizes[quant_mode].scale) * count + divisor - 1U) / divisor;
}

inline bool is_legal_astc_block_size(
    unsigned int block_x,
    unsigned int block_y,
    unsigned int block_z) {
  if (block_x > 12U || block_y > 12U || block_z > 6U) {
    return false;
  }
  if (block_z == 1U) {
    switch ((block_x << 8) | block_y) {
      case 0x0404:
      case 0x0504:
      case 0x0505:
      case 0x0605:
      case 0x0606:
      case 0x0805:
      case 0x0806:
      case 0x0808:
      case 0x0A05:
      case 0x0A06:
      case 0x0A08:
      case 0x0A0A:
      case 0x0C0A:
      case 0x0C0C:
        return true;
      default:
        return false;
    }
  }
  switch ((block_x << 16) | (block_y << 8) | block_z) {
    case 0x030303:
    case 0x040303:
    case 0x040403:
    case 0x040404:
    case 0x050404:
    case 0x050504:
    case 0x050505:
    case 0x060505:
    case 0x060605:
    case 0x060606:
      return true;
    default:
      return false;
  }
}

inline std::uint64_t load_le64(const std::uint8_t* ptr) {
  std::uint64_t value = 0;
  std::memcpy(&value, ptr, sizeof(value));
  return value;
}

inline unsigned int read_bits_128(
    std::uint64_t lo,
    std::uint64_t hi,
    unsigned int bitcount,
    unsigned int bitoffset) {
  std::uint64_t value = 0;
  if (bitoffset < 64U) {
    value = lo >> bitoffset;
    if (bitoffset + bitcount > 64U) {
      value |= hi << (64U - bitoffset);
    }
  } else {
    value = hi >> (bitoffset - 64U);
  }
  return static_cast<unsigned int>(value & ((1ULL << bitcount) - 1ULL));
}

bool decode_block_mode_2d(
    unsigned int block_mode,
    unsigned int block_x,
    unsigned int block_y,
    bool& is_dual_plane,
    unsigned int& weight_bits) {
  unsigned int base_quant_mode = (block_mode >> 4) & 1U;
  unsigned int h = (block_mode >> 9) & 1U;
  unsigned int d = (block_mode >> 10) & 1U;
  const unsigned int a = (block_mode >> 5) & 3U;
  unsigned int weights_x = 0U;
  unsigned int weights_y = 0U;

  if ((block_mode & 3U) != 0U) {
    base_quant_mode |= (block_mode & 3U) << 1;
    unsigned int b = (block_mode >> 7) & 3U;
    switch ((block_mode >> 2) & 3U) {
      case 0:
        weights_x = b + 4U;
        weights_y = a + 2U;
        break;
      case 1:
        weights_x = b + 8U;
        weights_y = a + 2U;
        break;
      case 2:
        weights_x = a + 2U;
        weights_y = b + 8U;
        break;
      case 3:
        b &= 1U;
        if ((block_mode & 0x100U) != 0U) {
          weights_x = b + 2U;
          weights_y = a + 2U;
        } else {
          weights_x = a + 2U;
          weights_y = b + 6U;
        }
        break;
    }
  } else {
    const unsigned int low_quant = (block_mode >> 2) & 3U;
    if (low_quant == 0U) {
      return false;
    }
    base_quant_mode |= low_quant << 1;
    const unsigned int b = (block_mode >> 9) & 3U;
    switch ((block_mode >> 7) & 3U) {
      case 0:
        weights_x = 12U;
        weights_y = a + 2U;
        break;
      case 1:
        weights_x = a + 2U;
        weights_y = 12U;
        break;
      case 2:
        weights_x = a + 6U;
        weights_y = b + 6U;
        d = 0U;
        h = 0U;
        break;
      case 3:
        switch ((block_mode >> 5) & 3U) {
          case 0:
            weights_x = 6U;
            weights_y = 10U;
            break;
          case 1:
            weights_x = 10U;
            weights_y = 6U;
            break;
          default:
            return false;
        }
        break;
    }
  }

  if (weights_x > block_x || weights_y > block_y) {
    return false;
  }

  const unsigned int weight_count = weights_x * weights_y * (d + 1U);
  const unsigned int quant_mode = (base_quant_mode - 2U) + 6U * h;
  is_dual_plane = d != 0U;
  weight_bits = ise_bitcount(weight_count, quant_mode);
  return weight_count <= 64U && weight_bits >= 24U && weight_bits <= 96U;
}

bool decode_block_mode_3d(
    unsigned int block_mode,
    unsigned int block_x,
    unsigned int block_y,
    unsigned int block_z,
    bool& is_dual_plane,
    unsigned int& weight_bits) {
  unsigned int base_quant_mode = (block_mode >> 4) & 1U;
  unsigned int h = (block_mode >> 9) & 1U;
  unsigned int d = (block_mode >> 10) & 1U;
  const unsigned int a = (block_mode >> 5) & 3U;
  unsigned int weights_x = 0U;
  unsigned int weights_y = 0U;
  unsigned int weights_z = 0U;

  if ((block_mode & 3U) != 0U) {
    base_quant_mode |= (block_mode & 3U) << 1;
    const unsigned int b = (block_mode >> 7) & 3U;
    const unsigned int c = (block_mode >> 2) & 3U;
    weights_x = a + 2U;
    weights_y = b + 2U;
    weights_z = c + 2U;
  } else {
    const unsigned int low_quant = (block_mode >> 2) & 3U;
    if (low_quant == 0U) {
      return false;
    }
    base_quant_mode |= low_quant << 1;
    const unsigned int b = (block_mode >> 9) & 3U;
    const unsigned int layout = (block_mode >> 7) & 3U;
    if (layout != 3U) {
      d = 0U;
      h = 0U;
    }
    switch (layout) {
      case 0:
        weights_x = 6U;
        weights_y = b + 2U;
        weights_z = a + 2U;
        break;
      case 1:
        weights_x = a + 2U;
        weights_y = 6U;
        weights_z = b + 2U;
        break;
      case 2:
        weights_x = a + 2U;
        weights_y = b + 2U;
        weights_z = 6U;
        break;
      case 3:
        weights_x = 2U;
        weights_y = 2U;
        weights_z = 2U;
        switch ((block_mode >> 5) & 3U) {
          case 0:
            weights_x = 6U;
            break;
          case 1:
            weights_y = 6U;
            break;
          case 2:
            weights_z = 6U;
            break;
          default:
            return false;
        }
        break;
    }
  }

  if (weights_x > block_x || weights_y > block_y || weights_z > block_z) {
    return false;
  }

  const unsigned int weight_count = weights_x * weights_y * weights_z * (d + 1U);
  const unsigned int quant_mode = (base_quant_mode - 2U) + 6U * h;
  is_dual_plane = d != 0U;
  weight_bits = ise_bitcount(weight_count, quant_mode);
  return weight_count <= 64U && weight_bits >= 24U && weight_bits <= 96U;
}

// Inspect a single 16-byte ASTC block header without allocating an astcenc
// context or evicting g_cached_context. Matches Khronos ASTC spec and
// astcenc's physical_to_symbolic / decompress_symbolic_block HDR semantics:
// returns true iff the block is a valid (non-error) HDR block, including valid
// FP16 void-extent constant color blocks (SYM_BTYPE_CONST_F16).
bool is_valid_hdr_astc_block(
    const std::uint8_t* block,
    unsigned int block_x,
    unsigned int block_y,
    unsigned int block_z) {
  const std::uint64_t lo = load_le64(block);
  const std::uint64_t hi = load_le64(block + 8);
  const unsigned int block_mode = read_bits_128(lo, hi, 11U, 0U);

  // Void-extent constant color block
  if ((block_mode & 0x1FFU) == 0x1FCU) {
    const bool is_f16 = (block_mode & 0x200U) != 0U;
    if (block_z == 1U) {
      if (read_bits_128(lo, hi, 2U, 10U) != 3U) {
        return false;
      }
      const unsigned int vx_low_s = read_bits_128(lo, hi, 13U, 12U);
      const unsigned int vx_high_s = read_bits_128(lo, hi, 13U, 25U);
      const unsigned int vx_low_t = read_bits_128(lo, hi, 13U, 38U);
      const unsigned int vx_high_t = read_bits_128(lo, hi, 13U, 51U);
      const bool all_ones =
          vx_low_s == 0x1FFFU && vx_high_s == 0x1FFFU &&
          vx_low_t == 0x1FFFU && vx_high_t == 0x1FFFU;
      if ((vx_low_s >= vx_high_s || vx_low_t >= vx_high_t) && !all_ones) {
        return false;
      }
    } else {
      const unsigned int vx_low_s = read_bits_128(lo, hi, 9U, 10U);
      const unsigned int vx_high_s = read_bits_128(lo, hi, 9U, 19U);
      const unsigned int vx_low_t = read_bits_128(lo, hi, 9U, 28U);
      const unsigned int vx_high_t = read_bits_128(lo, hi, 9U, 37U);
      const unsigned int vx_low_r = read_bits_128(lo, hi, 9U, 46U);
      const unsigned int vx_high_r = read_bits_128(lo, hi, 9U, 55U);
      const bool all_ones =
          vx_low_s == 0x1FFU && vx_high_s == 0x1FFU &&
          vx_low_t == 0x1FFU && vx_high_t == 0x1FFU &&
          vx_low_r == 0x1FFU && vx_high_r == 0x1FFU;
      if ((vx_low_s >= vx_high_s || vx_low_t >= vx_high_t || vx_low_r >= vx_high_r) &&
          !all_ones) {
        return false;
      }
    }
    return is_f16;
  }

  bool is_dual_plane = false;
  unsigned int weight_bits = 0U;
  const bool mode_valid =
      block_z == 1U
          ? decode_block_mode_2d(block_mode, block_x, block_y, is_dual_plane, weight_bits)
          : decode_block_mode_3d(block_mode, block_x, block_y, block_z, is_dual_plane, weight_bits);
  if (!mode_valid) {
    return false;
  }

  const unsigned int partition_count = read_bits_128(lo, hi, 2U, 11U) + 1U;
  if (is_dual_plane && partition_count == 4U) {
    return false;
  }

  unsigned int color_formats[4] {};
  unsigned int encoded_type_highpart_size = 0U;
  if (partition_count == 1U) {
    color_formats[0] = read_bits_128(lo, hi, 4U, 13U);
  } else {
    const unsigned int low_encoded_type = read_bits_128(lo, hi, 6U, 23U);
    const unsigned int baseclass = low_encoded_type & 3U;
    if (baseclass == 0U) {
      const unsigned int matched = (low_encoded_type >> 2) & 0xFU;
      for (unsigned int i = 0; i < partition_count; ++i) {
        color_formats[i] = matched;
      }
    } else {
      encoded_type_highpart_size = (3U * partition_count) - 4U;
      const unsigned int below_weights_pos = 128U - weight_bits - encoded_type_highpart_size;
      const unsigned int encoded_type =
          low_encoded_type |
          (read_bits_128(lo, hi, encoded_type_highpart_size, below_weights_pos) << 6);
      const unsigned int base = baseclass - 1U;
      unsigned int bitpos = 2U;
      for (unsigned int i = 0; i < partition_count; ++i) {
        color_formats[i] = (((encoded_type >> bitpos) & 1U) + base) << 2;
        bitpos += 1U;
      }
      for (unsigned int i = 0; i < partition_count; ++i) {
        color_formats[i] |= (encoded_type >> bitpos) & 3U;
        bitpos += 2U;
      }
    }
  }

  unsigned int color_integer_count = 0U;
  for (unsigned int i = 0; i < partition_count; ++i) {
    color_integer_count += ((color_formats[i] >> 2) + 1U) * 2U;
  }
  if (color_integer_count > 18U) {
    return false;
  }

  static constexpr int kColorBitsBase[5] = { -1, 111, 99, 99, 99 };
  int color_bits =
      kColorBitsBase[partition_count] -
      static_cast<int>(weight_bits) -
      static_cast<int>(encoded_type_highpart_size);
  if (is_dual_plane) {
    color_bits -= 2;
  }
  const int min_color_bits = static_cast<int>(ise_bitcount(color_integer_count, 4U));
  if (color_bits < min_color_bits) {
    return false;
  }

  for (unsigned int i = 0; i < partition_count; ++i) {
    if (((HdrCemMask >> color_formats[i]) & 1U) != 0U) {
      return true;
    }
  }
  return false;
}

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

int tco_astc_has_hdr_blocks(
    const std::uint8_t* src,
    std::size_t src_len,
    std::uint32_t block_x,
    std::uint32_t block_y,
    std::uint32_t block_z) {
  if (src == nullptr || src_len == 0U || block_x == 0U || block_y == 0U || block_z == 0U) {
    return InvalidArgument;
  }
  if ((src_len % 16U) != 0U) {
    return SourceSizeMismatch;
  }
  if (!is_legal_astc_block_size(block_x, block_y, block_z)) {
    return InvalidBlockSize;
  }

  for (std::size_t offset = 0; offset < src_len; offset += 16U) {
    if (is_valid_hdr_astc_block(src + offset, block_x, block_y, block_z)) {
      return 1;
    }
  }
  return 0;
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
