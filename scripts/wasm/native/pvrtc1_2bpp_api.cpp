#include <cstddef>
#include <cstdint>
#include <limits>

// The archived Google upstream exposes only a square-only public Compressor
// API. Its original encoder is dimension-generic over the PVRTC1 8x4 word
// grid, so include the unmodified implementation in this project-owned adapter
// and keep the stricter physical-dimension contract at this boundary.
#include "image_compression/internal/pvrtc_compressor.cc"

namespace {

bool isPowerOfTwo(std::uint32_t value) {
  return value != 0 && (value & (value - 1U)) == 0;
}

}  // namespace

extern "C" int tco_pvrtc1_2bpp_encode_rgba8(
    const std::uint8_t* rgba,
    std::uint32_t width,
    std::uint32_t height,
    std::uint8_t* output,
    std::size_t outputSize) {
  if (rgba == nullptr || output == nullptr || width < 16U || height < 8U ||
      !isPowerOfTwo(width) || !isPowerOfTwo(height) ||
      width > std::numeric_limits<std::size_t>::max() / height) {
    return 0;
  }

  const std::size_t texelCount =
      static_cast<std::size_t>(width) * static_cast<std::size_t>(height);
  if (outputSize != texelCount / 4U) {
    return 0;
  }

  static_assert(
      sizeof(image_codec_compression::Rgba8888) == 4,
      "Google PVRTC1 encoder must consume tightly packed RGBA8");
  image_codec_compression::CompressPVRTC_RGBA_2BPP(
      reinterpret_cast<const image_codec_compression::Rgba8888*>(rgba),
      width,
      height,
      output);
  return 1;
}
