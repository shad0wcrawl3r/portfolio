#!/usr/bin/env bash
# Build the /whisper engine (both variants) into public/whisper/.
#
# Needs a whisper.cpp checkout at ./whisper.cpp (not tracked) and Apple's
# `container` CLI with an emsdk image (see whisper.cpp/Dockerfile; tagged
# `tester` locally). Override with IMAGE=... or RUNNER=docker.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=${IMAGE:-tester:latest}
RUNNER=${RUNNER:-container}

# Every object needs -pthread (shared memory). The GPU variant also needs wasm
# exceptions for the Dawn WebGPU port. CMake's implicit link libraries are
# cleared so em++ picks the C++ runtime matching those flags itself; otherwise
# it pins the variants it probed at configure time and the link fails.
build() {
  local variant=$1 gpu=$2 flags=$3 extra_link=$4
  rm -rf "wasm/build-$variant"
  "$RUNNER" run --rm -v "$PWD":/src -w /src "$IMAGE" bash -c "
    set -e
    emcmake cmake -S wasm -B wasm/build-$variant \
      -DCMAKE_BUILD_TYPE=Release \
      -DWHISPER_WEB_GPU=$gpu \
      -DCMAKE_C_FLAGS='$flags' -DCMAKE_CXX_FLAGS='$flags' \
      -DCMAKE_EXE_LINKER_FLAGS='$flags $extra_link' \
      -DCMAKE_C_IMPLICIT_LINK_LIBRARIES= -DCMAKE_CXX_IMPLICIT_LINK_LIBRARIES=
    cmake --build wasm/build-$variant --target whisper-$variant -j 6
  "
  cp "wasm/build-$variant/whisper-$variant.js" "wasm/build-$variant/whisper-$variant.wasm" public/whisper/
}

case "${1:-all}" in
  gpu) build gpu ON '-pthread -fwasm-exceptions' '-sJSPI -sEXCEPTION_STACK_TRACES=1' ;;
  cpu) build cpu OFF '-pthread' '' ;;
  all)
    build cpu OFF '-pthread' ''
    build gpu ON '-pthread -fwasm-exceptions' '-sJSPI -sEXCEPTION_STACK_TRACES=1'
    ;;
esac
ls -la public/whisper/
