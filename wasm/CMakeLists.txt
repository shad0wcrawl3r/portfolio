# Builds public/whisper/whisper-{gpu,cpu}.{js,wasm}. Run scripts/build-wasm.sh,
# which configures this inside an emsdk container.
cmake_minimum_required(VERSION 3.13)
project(whisper-web C CXX)

set(WHISPER_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../whisper.cpp" CACHE PATH "whisper.cpp checkout")
option(WHISPER_WEB_GPU "Build with the ggml WebGPU backend" OFF)

set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS    OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER   OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS      OFF CACHE BOOL "" FORCE)
set(GGML_WEBGPU ${WHISPER_WEB_GPU} CACHE BOOL "" FORCE)

add_subdirectory(${WHISPER_DIR} whisper)

if (WHISPER_WEB_GPU)
    set(TARGET whisper-gpu)
else()
    set(TARGET whisper-cpu)
endif()

add_executable(${TARGET} whisper-web.cpp)
target_link_libraries(${TARGET} PRIVATE whisper)
target_compile_features(${TARGET} PRIVATE cxx_std_17)
if (WHISPER_WEB_GPU)
    target_compile_definitions(${TARGET} PRIVATE WHISPER_WEB_GPU)
endif()

set_target_properties(${TARGET} PROPERTIES LINK_FLAGS " \
    --bind \
    -s USE_PTHREADS=1 \
    -s PTHREAD_POOL_SIZE=16 \
    -s INITIAL_MEMORY=3072MB \
    -s TOTAL_STACK=5MB \
    -s FORCE_FILESYSTEM=1 \
    -s ENVIRONMENT=web,worker \
    -s EXPORTED_RUNTIME_METHODS=\"['FS','HEAPU8']\" \
    --pre-js ${CMAKE_CURRENT_SOURCE_DIR}/worker-pre.js \
    ")
set_target_properties(${TARGET} PROPERTIES LINK_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/worker-pre.js)
