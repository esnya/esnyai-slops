#!/bin/sh
# Rebuild the measured timing-only Chibi ASR v2 relaxed-SIMD artifact.
# Requires a clean official checkout and the pinned preinstalled Rust toolchain.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
src=$(CDPATH= cd -- "$1" && pwd)
out=$2
test "$(git -C "$src" rev-parse HEAD)" = d1bf5361a92555bd36b7c742008b5db85ff577ef
test -z "$(git -C "$src" status --porcelain)"
test -n "${CARGO_HOME:-}"
rustc --version | grep '^rustc 1\.95\.0 '
wasm-bindgen --version | grep '^wasm-bindgen 0\.2\.130$'
git -C "$src" apply "$here/patches/chibi-v2/V2-Stream-Timing.patch"
mkdir "$out"
out=$(CDPATH= cd -- "$out" && pwd)
cd "$src"
export RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd --remap-path-prefix=$CARGO_HOME=/cargo --remap-path-prefix=$src=/chibi-runtime"
cargo build --locked --offline --release --lib --target wasm32-unknown-unknown --target-dir target-timed -j "${JOBS:-2}" -p chibi-asr-v2
wasm-bindgen --target web --remove-name-section --remove-producers-section --out-dir "$out" target-timed/wasm32-unknown-unknown/release/chibi_asr_v2.wasm
python3 - "$out" <<'PY'
import hashlib, pathlib, sys
expected={
 'chibi_asr_v2.js':'9d0200244be969e409bcb86026f0bcb9fd4a6c58a03d28754d4df22a336b7c21',
 'chibi_asr_v2_bg.wasm':'520d86293155f4a9b36d6284302f16dc8bcca523eb46473eaac4d039987029cc'}
for file, digest in expected.items():
    actual=hashlib.sha256((pathlib.Path(sys.argv[1])/file).read_bytes()).hexdigest()
    print(file,actual)
    if actual!=digest:raise SystemExit('new artifact must be qualified independently; expected '+digest)
PY
