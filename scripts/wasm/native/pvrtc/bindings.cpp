#include <emscripten/bind.h>
#include <emscripten/val.h>
#include "PvrTcEncoder.h"
#include "PvrTcDecoder.h"
#include "RgbaBitmap.h"
#include "RgbBitmap.h"
#include "AlphaBitmap.h"
#include <stdexcept>

using namespace emscripten;
using namespace Javelin;

// Encode RGBA 4BPP
val EncodeRgba4Bpp(int width, int height, const val& dataArray) {
    // Create bitmap from input data
    RgbaBitmap bitmap(width, height);

    // Copy data with proper RGB->BGR conversion
    ColorRgba<unsigned char>* bitmapData = bitmap.GetData();
    unsigned int pixelCount = width * height;

    for (unsigned int i = 0; i < pixelCount; i++) {
        unsigned int srcIdx = i * 4;
        bitmapData[i].r = dataArray[srcIdx + 0].as<unsigned char>();  // R
        bitmapData[i].g = dataArray[srcIdx + 1].as<unsigned char>();  // G
        bitmapData[i].b = dataArray[srcIdx + 2].as<unsigned char>();  // B
        bitmapData[i].a = dataArray[srcIdx + 3].as<unsigned char>();  // A
    }

    // Allocate output buffer (compressed data is width*height/2 bytes for 4BPP)
    unsigned int outputSize = width * height / 2;
    unsigned char* outputBuffer = new unsigned char[outputSize];

    // Encode
    PvrTcEncoder::EncodeRgba4Bpp(outputBuffer, bitmap);

    // Create JavaScript Uint8Array from result
    val result = val::global("Uint8Array").new_(outputSize);
    for (unsigned int i = 0; i < outputSize; i++) {
        result.set(i, outputBuffer[i]);
    }

    delete[] outputBuffer;
    return result;
}

// Encode RGB 4BPP
val EncodeRgb4Bpp(int width, int height, const val& dataArray) {
    RgbBitmap bitmap(width, height);

    // Copy data with proper RGB->BGR conversion
    ColorRgb<unsigned char>* bitmapData = bitmap.GetData();
    unsigned int pixelCount = width * height;

    for (unsigned int i = 0; i < pixelCount; i++) {
        unsigned int srcIdx = i * 3;
        bitmapData[i].r = dataArray[srcIdx + 0].as<unsigned char>();  // R
        bitmapData[i].g = dataArray[srcIdx + 1].as<unsigned char>();  // G
        bitmapData[i].b = dataArray[srcIdx + 2].as<unsigned char>();  // B
    }

    unsigned int outputSize = width * height / 2;
    unsigned char* outputBuffer = new unsigned char[outputSize];

    PvrTcEncoder::EncodeRgb4Bpp(outputBuffer, bitmap);

    val result = val::global("Uint8Array").new_(outputSize);
    for (unsigned int i = 0; i < outputSize; i++) {
        result.set(i, outputBuffer[i]);
    }

    delete[] outputBuffer;
    return result;
}

// Encode RGB 2BPP
val EncodeRgb2Bpp(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("EncodeRgb2Bpp is not supported in current pvrtc-compressor core.");
}

// Encode RGBA 2BPP
val EncodeRgba2Bpp(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("EncodeRgba2Bpp is not supported in current pvrtc-compressor core.");
}

// Encode Alpha 2BPP
val EncodeAlpha2Bpp(int width, int height, const val& dataArray) {
    AlphaBitmap bitmap(width, height);

    unsigned char* bitmapData = bitmap.GetData();
    unsigned int inputSize = width * height;

    for (unsigned int i = 0; i < inputSize; i++) {
        bitmapData[i] = dataArray[i].as<unsigned char>();
    }

    unsigned int outputSize = width * height / 4;
    unsigned char* outputBuffer = new unsigned char[outputSize];

    PvrTcEncoder::EncodeAlpha2Bpp(outputBuffer, bitmap);

    val result = val::global("Uint8Array").new_(outputSize);
    for (unsigned int i = 0; i < outputSize; i++) {
        result.set(i, outputBuffer[i]);
    }

    delete[] outputBuffer;
    return result;
}

// Encode Alpha 4BPP
val EncodeAlpha4Bpp(int width, int height, const val& dataArray) {
    AlphaBitmap bitmap(width, height);

    unsigned char* bitmapData = bitmap.GetData();
    unsigned int inputSize = width * height;

    for (unsigned int i = 0; i < inputSize; i++) {
        bitmapData[i] = dataArray[i].as<unsigned char>();
    }

    unsigned int outputSize = width * height / 2;
    unsigned char* outputBuffer = new unsigned char[outputSize];

    PvrTcEncoder::EncodeAlpha4Bpp(outputBuffer, bitmap);

    val result = val::global("Uint8Array").new_(outputSize);
    for (unsigned int i = 0; i < outputSize; i++) {
        result.set(i, outputBuffer[i]);
    }

    delete[] outputBuffer;
    return result;
}

// Decode RGB 2BPP
val DecodeRgb2Bpp(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("DecodeRgb2Bpp is not supported in current pvrtc-compressor core.");
}

// Decode RGBA 2BPP
val DecodeRgba2Bpp(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("DecodeRgba2Bpp is not supported in current pvrtc-compressor core.");
}

// Decode RGBA 4BPP
val DecodeRgba4Bpp(int width, int height, const val& dataArray) {
    unsigned int inputSize = width * height / 2;
    unsigned char* inputBuffer = new unsigned char[inputSize];

    for (unsigned int i = 0; i < inputSize; i++) {
        inputBuffer[i] = dataArray[i].as<unsigned char>();
    }

    unsigned int outputSize = width * height * 4;
    ColorRgba<unsigned char>* outputBuffer = new ColorRgba<unsigned char>[width * height];

    PvrTcDecoder::DecodeRgba4Bpp(outputBuffer, Point2<int>(width, height), inputBuffer);

    // Convert BGR output to RGB for JavaScript
    val result = val::global("Uint8Array").new_(outputSize);
    unsigned int pixelCount = width * height;
    for (unsigned int i = 0; i < pixelCount; i++) {
        unsigned int dstIdx = i * 4;
        result.set(dstIdx + 0, outputBuffer[i].r);  // R
        result.set(dstIdx + 1, outputBuffer[i].g);  // G
        result.set(dstIdx + 2, outputBuffer[i].b);  // B
        result.set(dstIdx + 3, outputBuffer[i].a);  // A
    }

    delete[] inputBuffer;
    delete[] outputBuffer;
    return result;
}

// Decode RGB 4BPP
val DecodeRgb4Bpp(int width, int height, const val& dataArray) {
    unsigned int inputSize = width * height / 2;
    unsigned char* inputBuffer = new unsigned char[inputSize];

    for (unsigned int i = 0; i < inputSize; i++) {
        inputBuffer[i] = dataArray[i].as<unsigned char>();
    }

    unsigned int outputSize = width * height * 3;
    ColorRgb<unsigned char>* outputBuffer = new ColorRgb<unsigned char>[width * height];

    PvrTcDecoder::DecodeRgb4Bpp(outputBuffer, Point2<int>(width, height), inputBuffer);

    // Convert BGR output to RGB for JavaScript
    val result = val::global("Uint8Array").new_(outputSize);
    unsigned int pixelCount = width * height;
    for (unsigned int i = 0; i < pixelCount; i++) {
        unsigned int dstIdx = i * 3;
        result.set(dstIdx + 0, outputBuffer[i].r);  // R
        result.set(dstIdx + 1, outputBuffer[i].g);  // G
        result.set(dstIdx + 2, outputBuffer[i].b);  // B
    }

    delete[] inputBuffer;
    delete[] outputBuffer;
    return result;
}

// Encode PVRTC2 RGBA 2BPP
val EncodeRgba2BppV2(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("EncodeRgba2BppV2 is not supported in current pvrtc-compressor core.");
}

// Encode PVRTC2 RGBA 4BPP
val EncodeRgba4BppV2(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("EncodeRgba4BppV2 is not supported in current pvrtc-compressor core.");
}

// Decode PVRTC2 RGBA 2BPP
val DecodeRgba2BppV2(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("DecodeRgba2BppV2 is not supported in current pvrtc-compressor core.");
}

// Decode PVRTC2 RGBA 4BPP
val DecodeRgba4BppV2(int width, int height, const val& dataArray) {
    (void)width;
    (void)height;
    (void)dataArray;
    throw std::runtime_error("DecodeRgba4BppV2 is not supported in current pvrtc-compressor core.");
}

// Embind bindings
EMSCRIPTEN_BINDINGS(pvrtc_module) {
    function("EncodeRgb2Bpp", &EncodeRgb2Bpp);
    function("EncodeRgba2Bpp", &EncodeRgba2Bpp);
    function("EncodeRgba4Bpp", &EncodeRgba4Bpp);
    function("EncodeRgb4Bpp", &EncodeRgb4Bpp);
    function("EncodeAlpha2Bpp", &EncodeAlpha2Bpp);
    function("EncodeAlpha4Bpp", &EncodeAlpha4Bpp);
    function("EncodeRgba2BppV2", &EncodeRgba2BppV2);
    function("EncodeRgba4BppV2", &EncodeRgba4BppV2);
    function("DecodeRgb2Bpp", &DecodeRgb2Bpp);
    function("DecodeRgba2Bpp", &DecodeRgba2Bpp);
    function("DecodeRgba4Bpp", &DecodeRgba4Bpp);
    function("DecodeRgb4Bpp", &DecodeRgb4Bpp);
    function("DecodeRgba2BppV2", &DecodeRgba2BppV2);
    function("DecodeRgba4BppV2", &DecodeRgba4BppV2);
}
