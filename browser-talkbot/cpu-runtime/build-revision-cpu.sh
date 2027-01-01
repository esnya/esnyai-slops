#!/bin/sh
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
target=$PWD/wllama-revision-build
mkdir "$target"
cd "$target"
checkout() {
    git init -q "$1"
    git -C "$1" -c core.autocrlf=false fetch --depth=1 "$2" "$3"
    git -C "$1" -c core.autocrlf=false checkout -q --detach FETCH_HEAD
    test "$(git -C "$1" rev-parse HEAD)" = "$3"
}
checkout . https://github.com/ngxson/wllama.git 334dd6b449006215d73f6597d35143a486aac088
checkout llama.cpp https://github.com/ggml-org/llama.cpp.git 08c00f2becc85024ef5cb4d705e402bf9a65b0a0
git apply "$here/patches/01-wllama.patch"
git -C llama.cpp apply "$here/patches/02-llama.cpp.patch"
# These ordered source diffs cross the separately checked-out llama.cpp tree.
for p in Wasm-LowLevel-Revision.patch Wasm-LowLevel-Voice.patch Wasm-LowLevel-Dynamic.patch Wasm-Dynamic-Tile2.patch Wasm-Multirole.patch Wasm-Role-Logits.patch; do
    patch --batch --fuzz=0 --dry-run -p1 < "$here/patches/revision/$p"
    patch --batch --fuzz=0 -p1 < "$here/patches/revision/$p"
done
image=emscripten/emsdk@sha256:460fff8f8ac87e11b16447fbd66538a686eafa0e4fb977aa0989ed19fe2079f7
docker run --rm --platform linux/amd64 --network none -e JOBS="${JOBS:-2}" -v "$target:/source" -v "$here/build-inside.sh:/build-inside.sh:ro" "$image" sh /build-inside.sh
python3 "$here/prepare-revision-runtime.py" --wasm build-cpu/wllama-packed.wasm --tarball "$here/wllama-4.1.0.tgz" --output "$target/runtime"
