# SPDX-License-Identifier: Apache-2.0

cmake_minimum_required(VERSION 3.15)
project(tco-basis-transcoder-wasm VERSION 1.0.0 LANGUAGES C CXX)

if(NOT DEFINED BASIS_SOURCE_DIR)
    message(FATAL_ERROR "BASIS_SOURCE_DIR must point at the pinned basis_universal checkout")
endif()

get_filename_component(BASIS_SOURCE_DIR "${BASIS_SOURCE_DIR}" ABSOLUTE)

add_subdirectory("${BASIS_SOURCE_DIR}/webgl/transcoder" upstream)

set_target_properties(
    basis_transcoder.js
    PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}"
)
set_property(
    TARGET basis_transcoder.js
    APPEND_STRING
    PROPERTY LINK_FLAGS " -s EXPORT_ES6=1 -s EXPORT_NAME=createBasisTranscoderModule -s ENVIRONMENT=web,worker -s DYNAMIC_EXECUTION=0 -s INITIAL_MEMORY=4194304"
)
