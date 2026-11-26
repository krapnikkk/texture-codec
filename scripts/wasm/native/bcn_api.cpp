#include <cstddef>
#include <cmath>
#include <cstdint>
#include <limits>

#include "bc6h_enc.h"

namespace {

bool checked_multiply(std::size_t left, std::size_t right, std::size_t* result) {
  if (left != 0 && right > std::numeric_limits<std::size_t>::max() / left) {
    return false;
  }
  *result = left * right;
  return true;
}

int encode_bc6h_rgba32f(
    std::uint8_t* destination,
    std::size_t destination_size,
    const float* source,
    std::size_t source_float_count,
    std::uint32_t width,
    std::uint32_t height,
    bool signed_mode) {
  if (!destination || !source || width == 0 || height == 0 ||
      width % 4 != 0 || height % 4 != 0) {
    return 0;
  }

  std::size_t block_count = 0;
  std::size_t expected_destination_size = 0;
  std::size_t texel_count = 0;
  std::size_t expected_source_float_count = 0;
  if (!checked_multiply(width / 4, height / 4, &block_count) ||
      !checked_multiply(block_count, 16, &expected_destination_size) ||
      !checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4, &expected_source_float_count) ||
      destination_size != expected_destination_size ||
      source_float_count != expected_source_float_count) {
    return 0;
  }

  const std::uint32_t blocks_wide = width / 4;
  for (std::size_t block = 0; block < block_count; ++block) {
    float block_rgba[64] = {};
    const std::uint32_t block_x = static_cast<std::uint32_t>(block % blocks_wide);
    const std::uint32_t block_y = static_cast<std::uint32_t>(block / blocks_wide);
    for (std::uint32_t y = 0; y < 4; ++y) {
      for (std::uint32_t x = 0; x < 4; ++x) {
        const std::size_t source_offset =
            ((static_cast<std::size_t>(block_y) * 4 + y) * width + block_x * 4 + x) * 4;
        const std::size_t block_offset = (y * 4 + x) * 4;
        const float red = source[source_offset];
        const float green = source[source_offset + 1];
        const float blue = source[source_offset + 2];
        if (!std::isfinite(red) || !std::isfinite(green) || !std::isfinite(blue) ||
            (!signed_mode && (red < 0.0f || green < 0.0f || blue < 0.0f)) ||
            red < -65504.0f || green < -65504.0f || blue < -65504.0f ||
            red > 65504.0f || green > 65504.0f || blue > 65504.0f) {
          return 0;
        }
        block_rgba[block_offset] = red;
        block_rgba[block_offset + 1] = green;
        block_rgba[block_offset + 2] = blue;
        block_rgba[block_offset + 3] = 1.0f;
      }
    }
    if (signed_mode) {
      bc6h_enc::EncodeBC6HS(destination + block * 16, block_rgba);
    } else {
      bc6h_enc::EncodeBC6HU(destination + block * 16, block_rgba);
    }
  }

  return 1;
}

}  // namespace

extern "C" {

int tco_bcn_encode_bc6h_ufloat_rgba32f(
    std::uint8_t* destination,
    std::size_t destination_size,
    const float* source,
    std::size_t source_float_count,
    std::uint32_t width,
    std::uint32_t height) {
  return encode_bc6h_rgba32f(
      destination,
      destination_size,
      source,
      source_float_count,
      width,
      height,
      false);
}

int tco_bcn_encode_bc6h_sfloat_rgba32f(
    std::uint8_t* destination,
    std::size_t destination_size,
    const float* source,
    std::size_t source_float_count,
    std::uint32_t width,
    std::uint32_t height) {
  return encode_bc6h_rgba32f(
      destination,
      destination_size,
      source,
      source_float_count,
      width,
      height,
      true);
}

}  // extern "C"
