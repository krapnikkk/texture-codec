#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>
#if !defined(TCO_ETC_DECODE_ONLY)
#include <vector>

#include "Etc.h"
#include "EtcErrorMetric.h"
#include "EtcImage.h"
#endif
#include "detex.h"

namespace {

enum EtcFormatId : int {
  kEtc1Rgb = 0,
  kEtc2Rgb = 1,
  kEtc2Srgb = 2,
  kEtc2Rgba = 3,
  kEtc2Srgba8 = 4,
  kEtc2RgbA1 = 5,
  kEtc2Srgba1 = 6,
  kEtc2R11 = 7,
  kEtc2R11Signed = 8,
  kEtc2Rg11 = 9,
  kEtc2Rg11Signed = 10,
};

enum EtcErrorMetricId : int {
  kMetricRgba = 0,
  kMetricRgbx = 1,
  kMetricRec709 = 2,
  kMetricNumeric = 3,
};

bool checked_multiply(std::size_t left, std::size_t right, std::size_t* result) {
  if (left != 0 && right > std::numeric_limits<std::size_t>::max() / left) {
    return false;
  }
  *result = left * right;
  return true;
}

bool compute_block_grid(
    std::uint32_t width,
    std::uint32_t height,
    std::size_t bytes_per_block,
    std::size_t* blocks_x,
    std::size_t* blocks_y,
    std::size_t* total_bytes) {
  if (width == 0 || height == 0) {
    return false;
  }
  const std::size_t bx = (static_cast<std::size_t>(width) + 3U) / 4U;
  const std::size_t by = (static_cast<std::size_t>(height) + 3U) / 4U;
  std::size_t block_count = 0;
  if (!checked_multiply(bx, by, &block_count) ||
      !checked_multiply(block_count, bytes_per_block, total_bytes)) {
    return false;
  }
  *blocks_x = bx;
  *blocks_y = by;
  return true;
}

bool get_etc_bytes_per_block(int format_id, std::size_t* out_bytes_per_block) {
  switch (format_id) {
    case kEtc1Rgb:
    case kEtc2Rgb:
    case kEtc2Srgb:
    case kEtc2RgbA1:
    case kEtc2Srgba1:
    case kEtc2R11:
    case kEtc2R11Signed:
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Rgba:
    case kEtc2Srgba8:
    case kEtc2Rg11:
    case kEtc2Rg11Signed:
      *out_bytes_per_block = 16;
      return true;
    default:
      return false;
  }
}

#if !defined(TCO_ETC_DECODE_ONLY)
bool map_etc_format(
    int format_id,
    Etc::Image::Format* out_format,
    std::size_t* out_bytes_per_block) {
  switch (format_id) {
    case kEtc1Rgb:
      *out_format = Etc::Image::Format::ETC1;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Rgb:
      *out_format = Etc::Image::Format::RGB8;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Srgb:
      *out_format = Etc::Image::Format::SRGB8;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Rgba:
      *out_format = Etc::Image::Format::RGBA8;
      *out_bytes_per_block = 16;
      return true;
    case kEtc2Srgba8:
      *out_format = Etc::Image::Format::SRGBA8;
      *out_bytes_per_block = 16;
      return true;
    case kEtc2RgbA1:
      *out_format = Etc::Image::Format::RGB8A1;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Srgba1:
      *out_format = Etc::Image::Format::SRGB8A1;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2R11:
      *out_format = Etc::Image::Format::R11;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2R11Signed:
      *out_format = Etc::Image::Format::SIGNED_R11;
      *out_bytes_per_block = 8;
      return true;
    case kEtc2Rg11:
      *out_format = Etc::Image::Format::RG11;
      *out_bytes_per_block = 16;
      return true;
    case kEtc2Rg11Signed:
      *out_format = Etc::Image::Format::SIGNED_RG11;
      *out_bytes_per_block = 16;
      return true;
    default:
      return false;
  }
}

Etc::ErrorMetric map_error_metric(int metric_id) {
  switch (metric_id) {
    case kMetricRgbx:
      return Etc::ErrorMetric::RGBX;
    case kMetricRec709:
      return Etc::ErrorMetric::REC709;
    case kMetricNumeric:
      return Etc::ErrorMetric::NUMERIC;
    case kMetricRgba:
    default:
      return Etc::ErrorMetric::RGBA;
  }
}

float clamp_effort(float effort) {
  if (!std::isfinite(effort)) {
    return 40.0f;
  }
  if (effort < 0.0f) {
    return 0.0f;
  }
  if (effort > 100.0f) {
    return 100.0f;
  }
  return effort;
}
#endif  // !defined(TCO_ETC_DECODE_ONLY)

}  // namespace

extern "C" {

#if !defined(TCO_ETC_DECODE_ONLY)
int tco_etc_encode_rgba8(
    const std::uint8_t* src_rgba,
    std::size_t src_byte_len,
    std::uint32_t width,
    std::uint32_t height,
    int format_id,
    float effort,
    int error_metric_id,
    std::uint8_t* dst_blocks,
    std::size_t dst_byte_len) {
  if (!src_rgba || !dst_blocks || format_id == kEtc2R11Signed ||
      format_id == kEtc2Rg11Signed) {
    return 0;
  }

  Etc::Image::Format etc_format = Etc::Image::Format::UNKNOWN;
  std::size_t bytes_per_block = 0;
  if (!map_etc_format(format_id, &etc_format, &bytes_per_block)) {
    return 0;
  }

  std::size_t blocks_x = 0;
  std::size_t blocks_y = 0;
  std::size_t expected_dst_bytes = 0;
  if (!compute_block_grid(width, height, bytes_per_block, &blocks_x, &blocks_y,
                          &expected_dst_bytes) ||
      dst_byte_len != expected_dst_bytes) {
    return 0;
  }

  std::size_t texel_count = 0;
  std::size_t expected_src_bytes = 0;
  if (!checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4U, &expected_src_bytes) ||
      src_byte_len != expected_src_bytes) {
    return 0;
  }

  std::vector<float> source_rgba(expected_src_bytes);
  constexpr float kInv255 = 1.0f / 255.0f;
  for (std::size_t i = 0; i < expected_src_bytes; ++i) {
    source_rgba[i] = static_cast<float>(src_rgba[i]) * kInv255;
  }

  const Etc::ErrorMetric metric = map_error_metric(error_metric_id);
  Etc::Image image(source_rgba.data(), width, height, metric);
  const Etc::Image::EncodingStatus status =
      image.Encode(etc_format, metric, clamp_effort(effort), 1U, 1U);

  unsigned char* encoded_bits = image.GetEncodingBits();
  const unsigned int encoded_bytes = image.GetEncodingBitsBytes();
  const bool ok =
      (static_cast<unsigned int>(status) <
       static_cast<unsigned int>(Etc::Image::EncodingStatus::ERROR_THRESHOLD)) &&
      encoded_bits != nullptr && encoded_bytes == expected_dst_bytes;

  if (ok) {
    std::memcpy(dst_blocks, encoded_bits, expected_dst_bytes);
  }
  if (encoded_bits != nullptr) {
    delete[] encoded_bits;
  }
  return ok ? 1 : 0;
}

int tco_etc_encode_rgba32f(
    const float* src_rgba32f,
    std::size_t src_float_count,
    std::uint32_t width,
    std::uint32_t height,
    int format_id,
    float effort,
    std::uint8_t* dst_blocks,
    std::size_t dst_byte_len) {
  if (!src_rgba32f || !dst_blocks) {
    return 0;
  }

  const bool is_signed =
      format_id == kEtc2R11Signed || format_id == kEtc2Rg11Signed;
  const bool is_unsigned_eac = format_id == kEtc2R11 || format_id == kEtc2Rg11;
  if (!is_signed && !is_unsigned_eac) {
    return 0;
  }

  const std::size_t active_channels =
      (format_id == kEtc2R11 || format_id == kEtc2R11Signed) ? 1U : 2U;

  Etc::Image::Format etc_format = Etc::Image::Format::UNKNOWN;
  std::size_t bytes_per_block = 0;
  if (!map_etc_format(format_id, &etc_format, &bytes_per_block)) {
    return 0;
  }

  std::size_t blocks_x = 0;
  std::size_t blocks_y = 0;
  std::size_t expected_dst_bytes = 0;
  if (!compute_block_grid(width, height, bytes_per_block, &blocks_x, &blocks_y,
                          &expected_dst_bytes) ||
      dst_byte_len != expected_dst_bytes) {
    return 0;
  }

  std::size_t texel_count = 0;
  std::size_t expected_float_count = 0;
  if (!checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4U, &expected_float_count) ||
      src_float_count != expected_float_count) {
    return 0;
  }

  std::vector<float> source_rgba(expected_float_count);
  for (std::size_t t = 0; t < texel_count; ++t) {
    const std::size_t base = t * 4U;
    for (std::size_t c = 0; c < active_channels; ++c) {
      const float sample = src_rgba32f[base + c];
      if (!std::isfinite(sample)) {
        return 0;
      }
      if (is_signed) {
        if (sample < -1.0f || sample > 1.0f) {
          return 0;
        }
        source_rgba[base + c] = (sample + 1.0f) * 0.5f;
      } else {
        if (sample < 0.0f || sample > 1.0f) {
          return 0;
        }
        source_rgba[base + c] = sample;
      }
    }
    if (active_channels == 1U) {
      source_rgba[base + 1U] = 0.0f;
    }
    source_rgba[base + 2U] = 0.0f;
    source_rgba[base + 3U] = 1.0f;
  }

  Etc::Image image(source_rgba.data(), width, height, Etc::ErrorMetric::NUMERIC);
  const Etc::Image::EncodingStatus status = image.Encode(
      etc_format, Etc::ErrorMetric::NUMERIC, clamp_effort(effort), 1U, 1U);

  unsigned char* encoded_bits = image.GetEncodingBits();
  const unsigned int encoded_bytes = image.GetEncodingBitsBytes();
  const bool ok =
      (static_cast<unsigned int>(status) <
       static_cast<unsigned int>(Etc::Image::EncodingStatus::ERROR_THRESHOLD)) &&
      encoded_bits != nullptr && encoded_bytes == expected_dst_bytes;

  if (ok) {
    std::memcpy(dst_blocks, encoded_bits, expected_dst_bytes);
  }
  if (encoded_bits != nullptr) {
    delete[] encoded_bits;
  }
  return ok ? 1 : 0;
}
#endif  // !defined(TCO_ETC_DECODE_ONLY)

int tco_etc_decode_rgba8(
    const std::uint8_t* src_blocks,
    std::size_t src_byte_len,
    std::uint32_t width,
    std::uint32_t height,
    int format_id,
    std::uint8_t* dst_rgba,
    std::size_t dst_byte_len) {
  if (!src_blocks || !dst_rgba || format_id == kEtc2R11Signed ||
      format_id == kEtc2Rg11Signed) {
    return 0;
  }

  std::size_t bytes_per_block = 0;
  if (!get_etc_bytes_per_block(format_id, &bytes_per_block)) {
    return 0;
  }

  std::size_t blocks_x = 0;
  std::size_t blocks_y = 0;
  std::size_t expected_src_bytes = 0;
  if (!compute_block_grid(width, height, bytes_per_block, &blocks_x, &blocks_y,
                          &expected_src_bytes) ||
      src_byte_len != expected_src_bytes) {
    return 0;
  }

  std::size_t texel_count = 0;
  std::size_t expected_dst_bytes = 0;
  if (!checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4U, &expected_dst_bytes) ||
      dst_byte_len != expected_dst_bytes) {
    return 0;
  }

  for (std::size_t by = 0; by < blocks_y; ++by) {
    for (std::size_t bx = 0; bx < blocks_x; ++bx) {
      const std::uint8_t* block =
          src_blocks + (by * blocks_x + bx) * bytes_per_block;

      if (format_id == kEtc2R11) {
        std::uint16_t block_r16[16];
        if (!detexDecompressBlockEAC_R11(
                block, DETEX_MODE_MASK_ALL, 0,
                reinterpret_cast<std::uint8_t*>(block_r16))) {
          return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            const std::uint8_t v =
                static_cast<std::uint8_t>(block_r16[py * 4U + px] / 257U);
            std::uint8_t* out = dst_rgba + (y * width + x) * 4U;
            out[0] = v;
            out[1] = v;
            out[2] = v;
            out[3] = 255U;
          }
        }
      } else if (format_id == kEtc2Rg11) {
        std::uint16_t block_rg16[32];
        if (!detexDecompressBlockEAC_RG11(
                block, DETEX_MODE_MASK_ALL, 0,
                reinterpret_cast<std::uint8_t*>(block_rg16))) {
          return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            const std::size_t idx = (py * 4U + px) * 2U;
            std::uint8_t* out = dst_rgba + (y * width + x) * 4U;
            out[0] = static_cast<std::uint8_t>(block_rg16[idx] / 257U);
            out[1] = static_cast<std::uint8_t>(block_rg16[idx + 1U] / 257U);
            out[2] = 0U;
            out[3] = 255U;
          }
        }
      } else {
        std::uint8_t block_rgba[64];
        bool ok = false;
        switch (format_id) {
          case kEtc1Rgb:
          case kEtc2Rgb:
          case kEtc2Srgb:
            ok = detexDecompressBlockETC2(block, DETEX_MODE_MASK_ALL, 0,
                                          block_rgba);
            break;
          case kEtc2Rgba:
          case kEtc2Srgba8:
            ok = detexDecompressBlockETC2_EAC(block, DETEX_MODE_MASK_ALL, 0,
                                              block_rgba);
            break;
          case kEtc2RgbA1:
          case kEtc2Srgba1:
            ok = detexDecompressBlockETC2_PUNCHTHROUGH(
                block, DETEX_MODE_MASK_ALL, 0, block_rgba);
            break;
          default:
            return 0;
        }
        if (!ok) {
          return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            std::memcpy(dst_rgba + (y * width + x) * 4U,
                        block_rgba + (py * 4U + px) * 4U, 4U);
          }
        }
      }
    }
  }

  return 1;
}

int tco_etc_decode_eac_snorm_rgba32f(
    const std::uint8_t* src_blocks,
    std::size_t src_byte_len,
    std::uint32_t width,
    std::uint32_t height,
    int channel_count,
    float* dst_rgba32f,
    std::size_t dst_float_count) {
  if (!src_blocks || !dst_rgba32f || (channel_count != 1 && channel_count != 2)) {
    return 0;
  }

  const std::size_t bytes_per_block = static_cast<std::size_t>(channel_count) * 8U;
  std::size_t blocks_x = 0;
  std::size_t blocks_y = 0;
  std::size_t expected_src_bytes = 0;
  if (!compute_block_grid(width, height, bytes_per_block, &blocks_x, &blocks_y,
                          &expected_src_bytes) ||
      src_byte_len != expected_src_bytes) {
    return 0;
  }

  std::size_t texel_count = 0;
  std::size_t expected_float_count = 0;
  if (!checked_multiply(width, height, &texel_count) ||
      !checked_multiply(texel_count, 4U, &expected_float_count) ||
      dst_float_count != expected_float_count) {
    return 0;
  }

  auto snorm16_to_float = [](std::int16_t value) -> float {
    const float result = static_cast<float>(value) / 32767.0f;
    return result < -1.0f ? -1.0f : result;
  };

  for (std::size_t by = 0; by < blocks_y; ++by) {
    for (std::size_t bx = 0; bx < blocks_x; ++bx) {
      const std::uint8_t* block =
          src_blocks + (by * blocks_x + bx) * bytes_per_block;

      if (channel_count == 1) {
        std::int16_t block_r16[16];
        if (!detexDecompressBlockEAC_SIGNED_R11(
                block, DETEX_MODE_MASK_ALL, 0,
                reinterpret_cast<std::uint8_t*>(block_r16))) {
          return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            float* out = dst_rgba32f + (y * width + x) * 4U;
            out[0] = snorm16_to_float(block_r16[py * 4U + px]);
            out[1] = 0.0f;
            out[2] = 0.0f;
            out[3] = 1.0f;
          }
        }
      } else {
        std::int16_t block_rg16[32];
        if (!detexDecompressBlockEAC_SIGNED_RG11(
                block, DETEX_MODE_MASK_ALL, 0,
                reinterpret_cast<std::uint8_t*>(block_rg16))) {
          return 0;
        }
        for (std::size_t py = 0; py < 4U; ++py) {
          const std::size_t y = by * 4U + py;
          if (y >= height) continue;
          for (std::size_t px = 0; px < 4U; ++px) {
            const std::size_t x = bx * 4U + px;
            if (x >= width) continue;
            const std::size_t idx = (py * 4U + px) * 2U;
            float* out = dst_rgba32f + (y * width + x) * 4U;
            out[0] = snorm16_to_float(block_rg16[idx]);
            out[1] = snorm16_to_float(block_rg16[idx + 1U]);
            out[2] = 0.0f;
            out[3] = 1.0f;
          }
        }
      }
    }
  }

  return 1;
}

}  // extern "C"
