// SPDX-License-Identifier: Apache-2.0
// ----------------------------------------------------------------------------
// ASTC Encoder WASM Bindings
// ----------------------------------------------------------------------------

#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <emscripten/em_asm.h>
#include <string>
#include <cstring>
#include <memory>
#include <vector>
#include "astcenc.h"

using namespace emscripten;

// 辅助函数：解析块大小字符串 (例如 "6x6" -> block_x=6, block_y=6, block_z=1)
bool parseBlockSize(const std::string& blockSize, unsigned int& block_x, unsigned int& block_y, unsigned int& block_z) {
    block_z = 1; // 默认 2D

    size_t first_x = blockSize.find('x');
    if (first_x == std::string::npos) {
        return false;
    }

    try {
        block_x = std::stoi(blockSize.substr(0, first_x));

        size_t second_x = blockSize.find('x', first_x + 1);
        if (second_x != std::string::npos) {
            // 3D 格式: "4x4x4"
            block_y = std::stoi(blockSize.substr(first_x + 1, second_x - first_x - 1));
            block_z = std::stoi(blockSize.substr(second_x + 1));
        } else {
            // 2D 格式: "6x6"
            block_y = std::stoi(blockSize.substr(first_x + 1));
            block_z = 1;
        }

        // 验证块大小是否有效
        if (block_x < 3 || block_x > 12 ||
            block_y < 3 || block_y > 12 ||
            block_z < 1 || block_z > 6) {
            return false;
        }

        return true;
    } catch (...) {
        return false;
    }
}

// 重载：保持向后兼容的 2D 版本
bool parseBlockSize(const std::string& blockSize, unsigned int& block_x, unsigned int& block_y) {
    unsigned int block_z;
    bool result = parseBlockSize(blockSize, block_x, block_y, block_z);
    return result && block_z == 1;
}

// 辅助函数：质量字符串转浮点数
float parseQuality(const std::string& quality) {
    if (quality == "fastest") {
        return ASTCENC_PRE_FASTEST;
    } else if (quality == "fast") {
        return ASTCENC_PRE_FAST;
    } else if (quality == "medium") {
        return ASTCENC_PRE_MEDIUM;
    } else if (quality == "thorough") {
        return ASTCENC_PRE_THOROUGH;
    } else if (quality == "verythorough") {
        return ASTCENC_PRE_VERYTHOROUGH;
    } else if (quality == "exhaustive") {
        return ASTCENC_PRE_EXHAUSTIVE;
    }
    return ASTCENC_PRE_MEDIUM; // 默认值
}

// 辅助函数：错误码转字符串
std::string errorToString(astcenc_error error) {
    switch (error) {
        case ASTCENC_SUCCESS:
            return "Success";
        case ASTCENC_ERR_OUT_OF_MEM:
            return "Out of memory";
        case ASTCENC_ERR_BAD_CPU_FLOAT:
            return "Bad CPU float support";
        case ASTCENC_ERR_BAD_PARAM:
            return "Bad parameter";
        case ASTCENC_ERR_BAD_BLOCK_SIZE:
            return "Bad block size";
        case ASTCENC_ERR_BAD_PROFILE:
            return "Bad profile";
        case ASTCENC_ERR_BAD_QUALITY:
            return "Bad quality";
        case ASTCENC_ERR_BAD_SWIZZLE:
            return "Bad swizzle";
        case ASTCENC_ERR_BAD_FLAGS:
            return "Bad flags";
        case ASTCENC_ERR_BAD_CONTEXT:
            return "Bad context";
        case ASTCENC_ERR_NOT_IMPLEMENTED:
            return "Not implemented";
        case ASTCENC_ERR_BAD_DECODE_MODE:
            return "Bad decode mode";
        default:
            return "Unknown error";
    }
}

// 计算压缩后数据大小
unsigned int getCompressedSize(unsigned int width, unsigned int height, const std::string& blockSize) {
    unsigned int block_x, block_y, block_z;
    if (!parseBlockSize(blockSize, block_x, block_y, block_z)) {
        return 0;
    }

    unsigned int blocks_x = (width + block_x - 1) / block_x;
    unsigned int blocks_y = (height + block_y - 1) / block_y;
    unsigned int blocks_z = (1 + block_z - 1) / block_z; // 对于 2D 图像，深度总是 1

    return blocks_x * blocks_y * blocks_z * 16; // 每个 ASTC 块 16 字节
}

// 压缩图像函数
val compressImage(
    val imageDataArray,
    unsigned int width,
    unsigned int height,
    const std::string& blockSize,
    const std::string& quality
) {
    // 1. 解析参数
    unsigned int block_x, block_y, block_z;
    if (!parseBlockSize(blockSize, block_x, block_y, block_z)) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid block size format. Use format like '6x6' or '4x4x4'");
        return result;
    }

    float qualityValue = parseQuality(quality);

    // 验证输入数据
    size_t expected_size = width * height * 4;
    unsigned int input_length = imageDataArray["length"].as<unsigned int>();
    if (input_length != expected_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", std::string("Input data size mismatch. Expected: ") +
                            std::to_string(expected_size) + ", Got: " + std::to_string(input_length));
        return result;
    }

    // 2. 创建配置
    astcenc_config config;
    astcenc_error error = astcenc_config_init(
        ASTCENC_PRF_LDR_SRGB,  // LDR sRGB 配置文件
        block_x,
        block_y,
        block_z,  // 支持 2D 和 3D
        qualityValue,
        0,  // 无特殊标志
        &config
    );

    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Config init failed: " + errorToString(error));
        return result;
    }

    // 3. 分配上下文
    astcenc_context* context = nullptr;
    error = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Context alloc failed: " + errorToString(error));
        return result;
    }

    // 4. 准备输入图像数据
    astcenc_image image;
    image.dim_x = width;
    image.dim_y = height;
    image.dim_z = 1;
    image.data_type = ASTCENC_TYPE_U8;

    // 将 JavaScript typed array 数据复制到 C++ 内存
    // 使用 vecFromJSArray 转换为 std::vector
    std::vector<uint8_t> image_vec = vecFromJSArray<uint8_t>(imageDataArray);

    if (image_vec.size() != expected_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Failed to convert image data from JavaScript");
        astcenc_context_free(context);
        return result;
    }

    void** data_ptrs = new void*[1];
    data_ptrs[0] = image_vec.data();
    image.data = data_ptrs;

    // 5. 准备输出缓冲区
    unsigned int comp_size = getCompressedSize(width, height, blockSize);
    uint8_t* comp_data = new uint8_t[comp_size];

    // 6. 执行压缩
    astcenc_swizzle swizzle {
        ASTCENC_SWZ_R, ASTCENC_SWZ_G, ASTCENC_SWZ_B, ASTCENC_SWZ_A
    };

    error = astcenc_compress_image(context, &image, &swizzle, comp_data, comp_size, 0);

    // 7. 清理资源
    delete[] data_ptrs;
    astcenc_context_free(context);
    // image_vec 会自动析构

    // 8. 返回结果
    if (error != ASTCENC_SUCCESS) {
        delete[] comp_data;
        val result = val::object();
        result.set("success", false);
        result.set("error", "Compression failed: " + errorToString(error));
        return result;
    }

    // 将压缩数据复制到 JavaScript Uint8Array
    val jsArray = val::global("Uint8Array").new_(comp_size);
    jsArray.call<void>("set", val(typed_memory_view(comp_size, comp_data)));

    delete[] comp_data;

    val result = val::object();
    result.set("success", true);
    result.set("data", jsArray);
    result.set("size", comp_size);

    return result;
}

// 解压图像函数
val decompressImage(
    val compressedDataArray,
    unsigned int width,
    unsigned int height,
    const std::string& blockSize
) {
    // 1. 解析参数
    unsigned int block_x, block_y, block_z;
    if (!parseBlockSize(blockSize, block_x, block_y, block_z)) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid block size format");
        return result;
    }

    // 验证输入数据大小
    unsigned int expected_comp_size = getCompressedSize(width, height, blockSize);
    unsigned int input_length = compressedDataArray["length"].as<unsigned int>();
    if (input_length != expected_comp_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", std::string("Compressed data size mismatch. Expected: ") +
                            std::to_string(expected_comp_size) + ", Got: " + std::to_string(input_length));
        return result;
    }

    // 2. 创建配置（解压使用相同的配置）
    astcenc_config config;
    astcenc_error error = astcenc_config_init(
        ASTCENC_PRF_LDR_SRGB,
        block_x,
        block_y,
        block_z,
        ASTCENC_PRE_MEDIUM,  // 质量对解压无影响
        ASTCENC_FLG_DECOMPRESS_ONLY,  // 仅解压标志
        &config
    );

    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Config init failed: " + errorToString(error));
        return result;
    }

    // 3. 分配上下文
    astcenc_context* context = nullptr;
    error = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Context alloc failed: " + errorToString(error));
        return result;
    }

    // 4. 准备输出图像数据
    astcenc_image image;
    image.dim_x = width;
    image.dim_y = height;
    image.dim_z = 1;
    image.data_type = ASTCENC_TYPE_U8;

    size_t output_size = width * height * 4;
    void** data_ptrs = new void*[1];
    uint8_t* image_data = new uint8_t[output_size];
    data_ptrs[0] = image_data;
    image.data = data_ptrs;

    // 5. 将压缩数据从 JavaScript 复制到 C++ 内存
    std::vector<uint8_t> comp_vec = vecFromJSArray<uint8_t>(compressedDataArray);

    if (comp_vec.size() != input_length) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Failed to convert compressed data from JavaScript");
        delete[] image_data;
        delete[] data_ptrs;
        astcenc_context_free(context);
        return result;
    }

    // 6. 执行解压
    astcenc_swizzle swizzle {
        ASTCENC_SWZ_R, ASTCENC_SWZ_G, ASTCENC_SWZ_B, ASTCENC_SWZ_A
    };

    error = astcenc_decompress_image(
        context,
        comp_vec.data(),
        input_length,
        &image,
        &swizzle,
        0
    );

    // 7. 清理资源
    astcenc_context_free(context);
    // comp_vec 会自动析构

    // 8. 返回结果
    if (error != ASTCENC_SUCCESS) {
        delete[] image_data;
        delete[] data_ptrs;
        val result = val::object();
        result.set("success", false);
        result.set("error", "Decompression failed: " + errorToString(error));
        return result;
    }

    // 将解压数据复制到 JavaScript Uint8Array
    val jsArray = val::global("Uint8Array").new_(output_size);
    jsArray.call<void>("set", val(typed_memory_view(output_size, image_data)));

    delete[] image_data;
    delete[] data_ptrs;

    val result = val::object();
    result.set("success", true);
    result.set("data", jsArray);
    result.set("width", width);
    result.set("height", height);

    return result;
}

// 解压 3D 体纹理函数（输出为按 z-slice 紧密排列的 RGBA 体数据）
val decompressVolume(
    val compressedDataArray,
    unsigned int width,
    unsigned int height,
    unsigned int depth,
    const std::string& blockSize
) {
    if (depth == 0) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid depth. Depth must be > 0");
        return result;
    }

    unsigned int block_x, block_y, block_z;
    if (!parseBlockSize(blockSize, block_x, block_y, block_z)) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid block size format");
        return result;
    }

    if (block_z == 1) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "decompressVolume requires a 3D block size (e.g. 4x4x4)");
        return result;
    }

    unsigned int blocks_x = (width + block_x - 1) / block_x;
    unsigned int blocks_y = (height + block_y - 1) / block_y;
    unsigned int blocks_z = (depth + block_z - 1) / block_z;
    unsigned int expected_comp_size = blocks_x * blocks_y * blocks_z * 16;
    unsigned int input_length = compressedDataArray["length"].as<unsigned int>();
    if (input_length != expected_comp_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", std::string("Compressed data size mismatch. Expected: ") +
                            std::to_string(expected_comp_size) + ", Got: " + std::to_string(input_length));
        return result;
    }

    astcenc_config config;
    astcenc_error error = astcenc_config_init(
        ASTCENC_PRF_LDR_SRGB,
        block_x,
        block_y,
        block_z,
        ASTCENC_PRE_MEDIUM,
        ASTCENC_FLG_DECOMPRESS_ONLY,
        &config
    );
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Config init failed: " + errorToString(error));
        return result;
    }

    astcenc_context* context = nullptr;
    error = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Context alloc failed: " + errorToString(error));
        return result;
    }

    astcenc_image image;
    image.dim_x = width;
    image.dim_y = height;
    image.dim_z = depth;
    image.data_type = ASTCENC_TYPE_U8;

    size_t output_size = static_cast<size_t>(width) * height * depth * 4;
    uint8_t* image_data = new uint8_t[output_size];
    size_t slice_size = static_cast<size_t>(width) * height * 4;
    void** data_ptrs = new void*[depth];
    for (unsigned int z = 0; z < depth; z++) {
        data_ptrs[z] = image_data + (slice_size * z);
    }
    image.data = data_ptrs;

    std::vector<uint8_t> comp_vec = vecFromJSArray<uint8_t>(compressedDataArray);
    if (comp_vec.size() != input_length) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Failed to convert compressed data from JavaScript");
        delete[] image_data;
        delete[] data_ptrs;
        astcenc_context_free(context);
        return result;
    }

    astcenc_swizzle swizzle {
        ASTCENC_SWZ_R, ASTCENC_SWZ_G, ASTCENC_SWZ_B, ASTCENC_SWZ_A
    };

    error = astcenc_decompress_image(
        context,
        comp_vec.data(),
        input_length,
        &image,
        &swizzle,
        0
    );

    astcenc_context_free(context);

    if (error != ASTCENC_SUCCESS) {
        delete[] image_data;
        delete[] data_ptrs;
        val result = val::object();
        result.set("success", false);
        result.set("error", "Decompression failed: " + errorToString(error));
        return result;
    }

    val jsArray = val::global("Uint8Array").new_(output_size);
    jsArray.call<void>("set", val(typed_memory_view(output_size, image_data)));

    delete[] image_data;
    delete[] data_ptrs;

    val result = val::object();
    result.set("success", true);
    result.set("data", jsArray);
    result.set("width", width);
    result.set("height", height);
    result.set("depth", depth);
    return result;
}

// 压缩 3D 体纹理函数（RGBA 体数据，按 z-slice 紧密排列）
val compressVolume(
    val imageDataArray,
    unsigned int width,
    unsigned int height,
    unsigned int depth,
    const std::string& blockSize,
    const std::string& quality
) {
    if (depth == 0) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid depth. Depth must be > 0");
        return result;
    }

    unsigned int block_x, block_y, block_z;
    if (!parseBlockSize(blockSize, block_x, block_y, block_z)) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Invalid block size format. Use format like '4x4x4'");
        return result;
    }

    if (block_z == 1) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "compressVolume requires a 3D block size (e.g. 4x4x4)");
        return result;
    }

    float qualityValue = parseQuality(quality);
    size_t expected_size = static_cast<size_t>(width) * height * depth * 4;
    unsigned int input_length = imageDataArray["length"].as<unsigned int>();
    if (input_length != expected_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", std::string("Input data size mismatch. Expected: ") +
                            std::to_string(expected_size) + ", Got: " + std::to_string(input_length));
        return result;
    }

    astcenc_config config;
    astcenc_error error = astcenc_config_init(
        ASTCENC_PRF_LDR_SRGB,
        block_x,
        block_y,
        block_z,
        qualityValue,
        0,
        &config
    );
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Config init failed: " + errorToString(error));
        return result;
    }

    astcenc_context* context = nullptr;
    error = astcenc_context_alloc(&config, 1, &context, nullptr);
    if (error != ASTCENC_SUCCESS) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Context alloc failed: " + errorToString(error));
        return result;
    }

    astcenc_image image;
    image.dim_x = width;
    image.dim_y = height;
    image.dim_z = depth;
    image.data_type = ASTCENC_TYPE_U8;

    std::vector<uint8_t> image_vec = vecFromJSArray<uint8_t>(imageDataArray);
    if (image_vec.size() != expected_size) {
        val result = val::object();
        result.set("success", false);
        result.set("error", "Failed to convert volume data from JavaScript");
        astcenc_context_free(context);
        return result;
    }

    const size_t slice_size = static_cast<size_t>(width) * height * 4;
    void** data_ptrs = new void*[depth];
    for (unsigned int z = 0; z < depth; z++) {
        data_ptrs[z] = image_vec.data() + (slice_size * z);
    }
    image.data = data_ptrs;

    unsigned int blocks_x = (width + block_x - 1) / block_x;
    unsigned int blocks_y = (height + block_y - 1) / block_y;
    unsigned int blocks_z = (depth + block_z - 1) / block_z;
    unsigned int comp_size = blocks_x * blocks_y * blocks_z * 16;
    uint8_t* comp_data = new uint8_t[comp_size];

    astcenc_swizzle swizzle {
        ASTCENC_SWZ_R, ASTCENC_SWZ_G, ASTCENC_SWZ_B, ASTCENC_SWZ_A
    };

    error = astcenc_compress_image(context, &image, &swizzle, comp_data, comp_size, 0);

    delete[] data_ptrs;
    astcenc_context_free(context);

    if (error != ASTCENC_SUCCESS) {
        delete[] comp_data;
        val result = val::object();
        result.set("success", false);
        result.set("error", "Compression failed: " + errorToString(error));
        return result;
    }

    val jsArray = val::global("Uint8Array").new_(comp_size);
    jsArray.call<void>("set", val(typed_memory_view(comp_size, comp_data)));
    delete[] comp_data;

    val result = val::object();
    result.set("success", true);
    result.set("data", jsArray);
    result.set("size", comp_size);
    result.set("depth", depth);
    return result;
}

// 获取版本信息
std::string getVersion() {
    return "ASTC Encoder WASM v1.0.0 (Based on astcenc 5.3.0)";
}

// Emscripten 绑定
EMSCRIPTEN_BINDINGS(astcenc_module) {
    function("compressImage", &compressImage);
    function("compressVolume", &compressVolume);
    function("decompressImage", &decompressImage);
    function("decompressVolume", &decompressVolume);
    function("getCompressedSize", &getCompressedSize);
    function("getVersion", &getVersion);
}
