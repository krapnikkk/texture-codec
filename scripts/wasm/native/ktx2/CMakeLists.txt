# SPDX-License-Identifier: Apache-2.0

cmake_minimum_required(VERSION 3.15)
project(tco-ktx2-wasm VERSION 1.0.0 LANGUAGES C CXX)

if(NOT DEFINED KTX_SOURCE_DIR)
    message(FATAL_ERROR "KTX_SOURCE_DIR must point at the pinned KTX-Software checkout")
endif()

get_filename_component(KTX_SOURCE_DIR "${KTX_SOURCE_DIR}" ABSOLUTE)

set(KTX_FEATURE_JS OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_TESTS OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_TOOLS OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_LOADTEST_APPS OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_DOC OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_PY OFF CACHE BOOL "" FORCE)
set(KTX_FEATURE_JNI OFF CACHE BOOL "" FORCE)
set(LIBKTX_FEATURE_ETC_UNPACK OFF CACHE BOOL "" FORCE)
set(LIBKTX_VERSION_READ_ONLY OFF CACHE BOOL "" FORCE)

add_subdirectory("${KTX_SOURCE_DIR}" upstream)

add_executable(ktx_js
    "${KTX_SOURCE_DIR}/interface/js_binding/ktx_wrapper.cpp"
    "${KTX_SOURCE_DIR}/interface/js_binding/vk_format.inl"
)
target_compile_definitions(ktx_js PUBLIC KTX_FEATURE_WRITE)
target_link_libraries(ktx_js PRIVATE ktx)
target_include_directories(ktx_js PRIVATE
    "${KTX_SOURCE_DIR}/other_include"
    "${KTX_SOURCE_DIR}/lib/src"
    $<TARGET_PROPERTY:ktx,INTERFACE_INCLUDE_DIRECTORIES>
)
target_link_options(ktx_js PRIVATE
    --pre-js "${KTX_SOURCE_DIR}/interface/js_binding/class_compat.js"
    --bind
    "SHELL:-s DYNAMIC_EXECUTION=0"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s EXPORT_NAME=createKtxModule"
    "SHELL:-s ENVIRONMENT=web,worker"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['GL','HEAP8']"
    "SHELL:-s GL_PREINITIALIZED_CONTEXT=1"
)
set_target_properties(ktx_js PROPERTIES OUTPUT_NAME "libktx")
