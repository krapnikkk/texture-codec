# SPDX-License-Identifier: Apache-2.0

cmake_minimum_required(VERSION 3.15)
project(tco-astc-decoder-wasm VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT DEFINED ASTCENC_SOURCE_DIR)
    message(FATAL_ERROR "ASTCENC_SOURCE_DIR must point at the pinned astc-encoder checkout")
endif()

get_filename_component(ASTCENC_SOURCE_DIR "${ASTCENC_SOURCE_DIR}" ABSOLUTE)

set(ASTCENC_ISA_NONE ON CACHE BOOL "" FORCE)
set(ASTCENC_CLI OFF CACHE BOOL "" FORCE)
set(ASTCENC_SHAREDLIB OFF CACHE BOOL "" FORCE)
set(ASTCENC_DECOMPRESSOR ON CACHE BOOL "" FORCE)
set(ASTCENC_DIAGNOSTICS OFF CACHE BOOL "" FORCE)
set(ASTCENC_INVARIANCE ON CACHE BOOL "" FORCE)
set(ASTCENC_WERROR OFF CACHE BOOL "" FORCE)
set(ASTCENC_UNITTEST OFF CACHE BOOL "" FORCE)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)

add_subdirectory("${ASTCENC_SOURCE_DIR}" upstream)

target_compile_options(astcdec-none-static PRIVATE
    -fno-exceptions
    -fno-rtti
    $<$<CONFIG:Release>:-O3>
    $<$<CONFIG:Release>:-flto>
)

add_executable(astc-decoder
    "${CMAKE_CURRENT_LIST_DIR}/astc_decoder_api.cpp"
)
target_link_libraries(astc-decoder PRIVATE astcdec-none-static)
target_include_directories(astc-decoder PRIVATE "${ASTCENC_SOURCE_DIR}/Source")
target_compile_options(astc-decoder PRIVATE
    -Wall
    -Wextra
    -Wpedantic
    -Wno-unused-parameter
    -fno-exceptions
    -fno-rtti
    $<$<CONFIG:Release>:-O3>
    $<$<CONFIG:Release>:-flto>
)

target_link_options(astc-decoder PRIVATE
    $<$<CONFIG:Release>:-O3>
    $<$<CONFIG:Release>:-flto>
    "SHELL:-sWASM=1"
    "SHELL:-sALLOW_MEMORY_GROWTH=1"
    "SHELL:-sINITIAL_MEMORY=4194304"
    "SHELL:-sMAXIMUM_MEMORY=2147483648"
    "SHELL:-sMODULARIZE=1"
    "SHELL:-sEXPORT_ES6=1"
    "SHELL:-sEXPORT_NAME=createASTCDecoderModule"
    "SHELL:-sENVIRONMENT=web,worker"
    "SHELL:-sMALLOC=emmalloc"
    "SHELL:-sDYNAMIC_EXECUTION=0"
    "SHELL:-sSINGLE_FILE=0"
    "SHELL:-sEXPORTED_FUNCTIONS=['_malloc','_free','_tco_astc_has_hdr_blocks','_tco_astc_decompress_ldr_rgba8','_tco_astc_decompress_hdr_rgba32f','_tco_astc_release_context']"
    "SHELL:-sEXPORTED_RUNTIME_METHODS=['HEAPU8','HEAPF32']"
)

set_target_properties(astc-decoder PROPERTIES OUTPUT_NAME "astc-decoder")
