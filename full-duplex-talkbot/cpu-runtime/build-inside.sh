#!/bin/sh
set -eu
cd /source
emcc --version
emcmake cmake -S /source -B /source/build-cpu -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm -DLLAMA_WASM_MEM64=OFF -DWLLAMA_COMPAT=OFF -DGGML_RPC=ON -DGGML_WEBGPU=OFF -DGGML_OPENMP=OFF -DWLLAMA_TEST_BACKEND=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_BUILD_SERVER=OFF -DLLAMA_CURL=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build /source/build-cpu --parallel "$JOBS" --target wllama
node scripts/pack_wasm.js build-cpu/wllama.wasm build-cpu/wllama-packed.wasm
