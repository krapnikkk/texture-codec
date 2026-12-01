# SPDX-License-Identifier: Apache-2.0

cmake_minimum_required(VERSION 3.15)
project(tco-astc-wasm VERSION 1.0.0 LANGUAGES CXX)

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
set(ASTCENC_DECOMPRESSOR OFF CACHE BOOL "" FORCE)
set(ASTCENC_DIAGNOSTICS OFF CACHE BOOL "" FORCE)
set(ASTCENC_INVARIANCE ON CACHE BOOL "" FORCE)
set(ASTCENC_WERROR OFF CACHE BOOL "" FORCE)
set(ASTCENC_UNITTEST OFF CACHE BOOL "" FORCE)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)

add_subdirectory("${ASTCENC_SOURCE_DIR}" upstream)

add_executable(astcenc
    "${CMAKE_CURRENT_LIST_DIR}/astcenc_wasm.cpp"
    "${CMAKE_CURRENT_LIST_DIR}/../astc_hdr_api.cpp")
target_link_libraries(astcenc PRIVATE astcenc-none-static)
target_include_directories(astcenc PRIVATE "${ASTCENC_SOURCE_DIR}/Source")
target_compile_options(astcenc PRIVATE -Wall -Wextra -Wpedantic -Wno-unused-parameter)

set_target_properties(astcenc PROPERTIES
    OUTPUT_NAME "astcenc"
    LINK_FLAGS "-O3 -s WASM=1 -s ALLOW_MEMORY_GROWTH=1 -s EXPORTED_FUNCTIONS=['_tco_astc_compress_hdr_rgba32f','_tco_astc_decompress_hdr_rgba32f','_malloc','_free'] -s EXPORTED_RUNTIME_METHODS=['cwrap','ccall','HEAPU8','HEAPF32'] -s MODULARIZE=1 -s EXPORT_NAME=createASTCModule -s ENVIRONMENT=web,worker -s MALLOC=emmalloc -s INITIAL_MEMORY=33554432 -s MAXIMUM_MEMORY=2147483648 --bind -s DYNAMIC_EXECUTION=0 -s DISABLE_EXCEPTION_CATCHING=0 -s EXPORT_ES6=1 -s SINGLE_FILE=0")
