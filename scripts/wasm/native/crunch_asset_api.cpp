#include <stddef.h>
#include <cstring>

#include "crnlib.h"
#define CRND_HEADER_FILE_ONLY
#include "crn_decomp.h"

extern "C" {

unsigned int tco_crn_get_faces(void* src, unsigned int src_size) {
  crnd::crn_texture_info texture_info;
  if (!crnd::crnd_get_texture_info(src, src_size, &texture_info)) {
    return 0;
  }
  return texture_info.m_faces;
}

int tco_crn_decompress_level_faces(
    void* src,
    unsigned int src_size,
    void* dst,
    unsigned int dst_size,
    unsigned int level) {
  crnd::crn_texture_info texture_info;
  if (!src || !dst || !crnd::crnd_get_texture_info(src, src_size, &texture_info)) {
    return 0;
  }
  if (level >= texture_info.m_levels ||
      (texture_info.m_faces != 1 && texture_info.m_faces != 6)) {
    return 0;
  }

  const unsigned int width = texture_info.m_width >> level
      ? texture_info.m_width >> level
      : 1;
  const unsigned int height = texture_info.m_height >> level
      ? texture_info.m_height >> level
      : 1;
  const unsigned int blocks_x = (width + 3) >> 2;
  const unsigned int blocks_y = (height + 3) >> 2;
  const unsigned int row_pitch =
      blocks_x * crnd::crnd_get_bytes_per_dxt_block(texture_info.m_format);
  const unsigned int face_size = row_pitch * blocks_y;
  if (face_size == 0 || dst_size < face_size * texture_info.m_faces) {
    return 0;
  }

  void* faces[6] = { 0, 0, 0, 0, 0, 0 };
  for (unsigned int face = 0; face < texture_info.m_faces; ++face) {
    faces[face] = static_cast<unsigned char*>(dst) + face * face_size;
  }

  crnd::crnd_unpack_context context = crnd::crnd_unpack_begin(src, src_size);
  if (!context) {
    return 0;
  }
  const bool success = crnd::crnd_unpack_level(
      context,
      faces,
      face_size,
      row_pitch,
      level);
  crnd::crnd_unpack_end(context);
  return success ? 1 : 0;
}

#if !defined(TCO_CRUNCH_DECODE_ONLY)
int crn_encode_rgba(
    void* rgba,
    unsigned int width,
    unsigned int height,
    unsigned int crn_format_value,
    unsigned int quality,
    unsigned int out_ptr_ptr,
    unsigned int out_size_ptr) {
  if (!rgba || !width || !height || !out_ptr_ptr || !out_size_ptr) {
    return 0;
  }

  crn_comp_params params;
  params.clear();
  params.m_file_type = cCRNFileTypeCRN;
  params.m_faces = 1;
  params.m_levels = 1;
  params.m_width = width;
  params.m_height = height;
  params.m_format = static_cast<crn_format>(crn_format_value);
  params.m_quality_level = quality > cCRNMaxQualityLevel ? cCRNMaxQualityLevel : quality;
  params.m_pImages[0][0] = static_cast<const crn_uint32*>(rgba);

  if (!params.check()) {
    return 0;
  }

  crn_uint32 compressed_size = 0;
  void* compressed_data = crn_compress(params, compressed_size, NULL, NULL);
  if (!compressed_data || !compressed_size) {
    return 0;
  }

  *reinterpret_cast<crn_uint32*>(out_ptr_ptr) =
      static_cast<crn_uint32>(reinterpret_cast<size_t>(compressed_data));
  *reinterpret_cast<crn_uint32*>(out_size_ptr) = compressed_size;
  return 1;
}

void crn_free_data(void* ptr) {
  if (ptr) {
    crn_free_block(ptr);
  }
}
#endif  // !defined(TCO_CRUNCH_DECODE_ONLY)

}
