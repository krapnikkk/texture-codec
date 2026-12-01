#include <cstddef>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>

#define BCDEC_IMPLEMENTATION
#define BCDEC_BC4BC5_PRECISE
#include "bcdec.h"

namespace {

enum BcdecUnormFormatId : std::uint32_t {
  kBcdecBc1 = 0,
  kBcdecBc2 = 1,
  kBcdecBc3 = 2,
  kBcdecBc4 = 3,
  kBcdecBc5 = 4,
  kBcdecBc7 = 5,
};

bool get_bcdec_unorm_block_size(std::uint32_t format_id, std::size_t* out_block_size) {
  switch (format_id) {
    case kBcdecBc1:
      *out_block_size = BCDEC_BC1_BLOCK_SIZE;
      return true;
    case kBcdecBc2:
      *out_block_size = BCDEC_BC2_BLOCK_SIZE;
      return true;
    case kBcdecBc3:
      *out_block_size = BCDEC_BC3_BLOCK_SIZE;
      return true;
    case kBcdecBc4:
      *out_block_size = BCDEC_BC4_BLOCK_SIZE;
      return true;
    case kBcdecBc5:
      *out_block_size = BCDEC_BC5_BLOCK_SIZE;
      return true;
    case kBcdecBc7:
      *out_block_size = BCDEC_BC7_BLOCK_SIZE;
      return true;
    default:
      return false;
  }
}

bool checked_multiply(std::size_t left, std::size_t right, std::size_t* result) {
  if (left != 0 && right > std::numeric_limits<std::size_t>::max() / left) {
    return false;
  }
  *result = left * right;
  return true;
}

int decode_bc6h_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    std::uint32_t width,
    std::uint32_t height,
    bool signed_mode) {
  if (!source || !destination || width == 0 || height == 0 ||
      width % 4 != 0 || height % 4 != 0) {
    return 0;
  }

  std::size_t block_count = 0;
  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t expected_float_count = 0;
  if (!checked_multiply(width / 4, height / 4, &block_count) ||
      !checked_multiply(block_count, BCDEC_BC6H_BLOCK_SIZE, &expected_source_size) ||
      !checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4, &expected_float_count) ||
      source_size != expected_source_size ||
      destination_float_count != expected_float_count) {
    return 0;
  }

  const std::uint32_t blocks_wide = width / 4;
  for (std::size_t block = 0; block < block_count; ++block) {
    float decoded[48] = {};
    bcdec_bc6h_float(
        source + block * BCDEC_BC6H_BLOCK_SIZE,
        decoded,
        12,
        signed_mode ? 1 : 0);

    const std::uint32_t block_x = static_cast<std::uint32_t>(block % blocks_wide);
    const std::uint32_t block_y = static_cast<std::uint32_t>(block / blocks_wide);
    for (std::uint32_t y = 0; y < 4; ++y) {
      for (std::uint32_t x = 0; x < 4; ++x) {
        const std::size_t decoded_offset = (y * 4 + x) * 3;
        const float red = decoded[decoded_offset];
        const float green = decoded[decoded_offset + 1];
        const float blue = decoded[decoded_offset + 2];
        if (!std::isfinite(red) || !std::isfinite(green) || !std::isfinite(blue) ||
            (!signed_mode && (red < 0.0f || green < 0.0f || blue < 0.0f))) {
          return 0;
        }
        const std::size_t destination_offset =
            ((static_cast<std::size_t>(block_y) * 4 + y) * width + block_x * 4 + x) * 4;
        destination[destination_offset] = red;
        destination[destination_offset + 1] = green;
        destination[destination_offset + 2] = blue;
        destination[destination_offset + 3] = 1.0f;
      }
    }
  }

  return 1;
}

}  // namespace

extern "C" {

int tco_bcdec_decode_snorm_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    std::uint32_t width,
    std::uint32_t height,
    std::uint32_t channel_count) {
  if (!source || !destination || width == 0 || height == 0 ||
      width % 4 != 0 || height % 4 != 0 ||
      (channel_count != 1 && channel_count != 2)) {
    return 0;
  }

  std::size_t block_count = 0;
  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t expected_float_count = 0;
  if (!checked_multiply(width / 4, height / 4, &block_count) ||
      !checked_multiply(block_count, channel_count * 8, &expected_source_size) ||
      !checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4, &expected_float_count) ||
      source_size != expected_source_size ||
      destination_float_count != expected_float_count) {
    return 0;
  }

  const std::uint32_t blocks_wide = width / 4;
  const std::size_t block_size = channel_count * 8;
  for (std::size_t block = 0; block < block_count; ++block) {
    float decoded[32] = {};
    const std::uint8_t* source_block = source + block * block_size;
    if (channel_count == 1) {
      bcdec_bc4_float(source_block, decoded, 4, 1);
    } else {
      bcdec_bc5_float(source_block, decoded, 8, 1);
    }

    const std::uint32_t block_x = static_cast<std::uint32_t>(block % blocks_wide);
    const std::uint32_t block_y = static_cast<std::uint32_t>(block / blocks_wide);
    for (std::uint32_t y = 0; y < 4; ++y) {
      for (std::uint32_t x = 0; x < 4; ++x) {
        const std::size_t decoded_offset = (y * 4 + x) * channel_count;
        const std::size_t destination_offset =
            ((block_y * 4 + y) * width + block_x * 4 + x) * 4;
        destination[destination_offset] = decoded[decoded_offset];
        destination[destination_offset + 1] =
            channel_count == 2 ? decoded[decoded_offset + 1] : 0.0f;
        destination[destination_offset + 2] = 0.0f;
        destination[destination_offset + 3] = 1.0f;
      }
    }
  }

  return 1;
}

int tco_bcdec_decode_bc7_rgba8(
    const std::uint8_t* source,
    std::size_t source_size,
    std::uint8_t* destination,
    std::size_t destination_size,
    std::uint32_t width,
    std::uint32_t height) {
  if (!source || !destination || width == 0 || height == 0 ||
      width % 4 != 0 || height % 4 != 0) {
    return 0;
  }

  std::size_t block_count = 0;
  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t expected_destination_size = 0;
  if (!checked_multiply(width / 4, height / 4, &block_count) ||
      !checked_multiply(block_count, BCDEC_BC7_BLOCK_SIZE, &expected_source_size) ||
      !checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4, &expected_destination_size) ||
      source_size != expected_source_size ||
      destination_size != expected_destination_size) {
    return 0;
  }

  const std::size_t destination_pitch = static_cast<std::size_t>(width) * 4;
  if (destination_pitch > static_cast<std::size_t>(std::numeric_limits<int>::max())) {
    return 0;
  }

  const std::uint32_t blocks_wide = width / 4;
  for (std::size_t block = 0; block < block_count; ++block) {
    const std::uint32_t block_x = static_cast<std::uint32_t>(block % blocks_wide);
    const std::uint32_t block_y = static_cast<std::uint32_t>(block / blocks_wide);
    bcdec_bc7(
        source + block * BCDEC_BC7_BLOCK_SIZE,
        destination +
            (static_cast<std::size_t>(block_y) * 4 * width + block_x * 4) * 4,
        static_cast<int>(destination_pitch));
  }

  return 1;
}

int tco_bcdec_decode_bc6h_ufloat_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    std::uint32_t width,
    std::uint32_t height) {
  return decode_bc6h_rgba32f(
      source,
      source_size,
      destination,
      destination_float_count,
      width,
      height,
      false);
}

int tco_bcdec_decode_unorm_rgba8(
    const std::uint8_t* source,
    std::size_t source_size,
    std::uint8_t* destination,
    std::size_t destination_size,
    std::uint32_t width,
    std::uint32_t height,
    std::uint32_t format_id) {
  if (!source || !destination || width == 0 || height == 0) {
    return 0;
  }

  std::size_t block_size = 0;
  if (!get_bcdec_unorm_block_size(format_id, &block_size)) {
    return 0;
  }

  const std::size_t blocks_x = (static_cast<std::size_t>(width) + 3U) / 4U;
  const std::size_t blocks_y = (static_cast<std::size_t>(height) + 3U) / 4U;
  std::size_t block_count = 0;
  std::size_t expected_source_size = 0;
  std::size_t texel_count = 0;
  std::size_t expected_destination_size = 0;
  if (!checked_multiply(blocks_x, blocks_y, &block_count) ||
      !checked_multiply(block_count, block_size, &expected_source_size) ||
      !checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4U, &expected_destination_size) ||
      source_size != expected_source_size ||
      destination_size != expected_destination_size) {
    return 0;
  }

  for (std::size_t by = 0; by < blocks_y; ++by) {
    for (std::size_t bx = 0; bx < blocks_x; ++bx) {
      const std::uint8_t* src_block = source + (by * blocks_x + bx) * block_size;

      if (format_id == kBcdecBc4) {
        std::uint8_t block_r[16];
        bcdec_bc4(src_block, block_r, 4, 0);
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            const std::uint8_t v = block_r[py * 4U + px];
            std::uint8_t* out = destination + (y * width + x) * 4U;
            out[0] = v;
            out[1] = v;
            out[2] = v;
            out[3] = 255U;
          }
        }
      } else if (format_id == kBcdecBc5) {
        std::uint8_t block_rg[32];
        bcdec_bc5(src_block, block_rg, 8, 0);
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            const std::size_t idx = (py * 4U + px) * 2U;
            std::uint8_t* out = destination + (y * width + x) * 4U;
            out[0] = block_rg[idx];
            out[1] = block_rg[idx + 1U];
            out[2] = 0U;
            out[3] = 255U;
          }
        }
      } else {
        std::uint8_t block_rgba[64];
        switch (format_id) {
          case kBcdecBc1:
            bcdec_bc1(src_block, block_rgba, 16);
            break;
          case kBcdecBc2:
            bcdec_bc2(src_block, block_rgba, 16);
            break;
          case kBcdecBc3:
            bcdec_bc3(src_block, block_rgba, 16);
            break;
          case kBcdecBc7:
            bcdec_bc7(src_block, block_rgba, 16);
            break;
          default:
            return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            std::memcpy(
                destination + (y * width + x) * 4U,
                block_rgba + (py * 4U + px) * 4U,
                4U);
          }
        }
      }
    }
  }

  return 1;
}

int tco_bcdec_decode_bc6h_sfloat_rgba32f(
    const std::uint8_t* source,
    std::size_t source_size,
    float* destination,
    std::size_t destination_float_count,
    std::uint32_t width,
    std::uint32_t height) {
  return decode_bc6h_rgba32f(
      source,
      source_size,
      destination,
      destination_float_count,
      width,
      height,
      true);
}

}  // extern "C"
