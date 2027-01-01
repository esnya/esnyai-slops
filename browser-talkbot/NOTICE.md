# Third-party notices

- wllama 4.1.0 — MIT, Xuan Son NGUYEN. [配布元](https://github.com/ngxson/wllama)、[ライセンス](licenses/wllama-MIT.txt)。
- vosk-browser 0.0.8 — Apache-2.0. [配布元](https://github.com/ccoreilly/vosk-browser)。
- chibi-runtime 0.6.0、chibi-yomi、chibi-tts — Apache-2.0. [ランタイム](https://github.com/simulacra-inc/chibi-runtime)、[yomi](https://huggingface.co/simulacra-inc/chibi-yomi)、[tts](https://huggingface.co/simulacra-inc/chibi-tts)。
- chibi-runtime 0.8.0 / Chibi ASR v2 — Apache-2.0. [公式source d1bf536](https://github.com/simulacra-inc/chibi-runtime/tree/d1bf5361a92555bd36b7c742008b5db85ff577ef)、[公式モデル](https://huggingface.co/simulacra-inc/chibi-asr-v2)、[ライセンス](licenses/chibi-asr-v2/LICENSE)。relaxed WASMに計測差分のみを追加、標準SIMDは公式配布物。対応source/patchは `cpu-runtime/revision-lock.json`。
- Vosk Japanese 0.22 — Apache-2.0. [公式モデル一覧](https://alphacephei.com/vosk/models)。
- Gemma 4 — Apache-2.0、Google DeepMind。[ライセンス](https://ai.google.dev/gemma/docs/gemma_4_license)、[Unsloth Q4_K_M固定版取得元](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)。MITの対象ではありません。

[Apache License 2.0](licenses/Apache-2.0.txt)。モデルと実験用のデータは本リポジトリに含めません。改修した CPU ランタイムの engine.js と wllama.wasm は、ソース差分、再ビルド手順、ライセンスとともに cpu-runtime/ に収録します。setup.pyは各npmの元配布物を取得し、SHA-512で確認してローカルに展開します。Pagesにはブラウザ実行ライブラリのみを、各ライセンスとともに配布します。モデルは利用者のブラウザが固定URLから直接取得します。公式Vosk ZIPはCORS非対応のため、同じサイズ・中央ディレクトリを確認した[Rhasspyミラー](https://huggingface.co/rhasspy/vosk-models/tree/8e5f85a35b402c35022b5af62c101dd6a06d0219/ja)を使用し、取得ZIPをSHA-256照合した後にブラウザ内でtar.gzへ変換します。Chibiモデルと辞書もSHA-256を照合します。Gemmaは固定revisionのLFSメタデータとキャッシュサイズを照合（全バイトのSHA-256再計算ではありません）。

## CPU runtime

The default Pages build modifies wllama 4.1.0 (334dd6b449006215d73f6597d35143a486aac088) and [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/08c00f2becc85024ef5cb4d705e402bf9a65b0a0) for zero-token prefill, request cancellation and idle slot retention. See the three patches in cpu-runtime/patches. Their upstream notices, including the JSON library notice, are in cpu-runtime/licenses in source and in licenses/cpu-runtime in the default build. The JS wrapper is derived from the 4.1.0 npm distribution with patch 03; the packed WASM uses patches 01 and 02 and the pinned Emscripten toolchain in build-cpu.sh. Both outputs are verified by SHA-256 in build_pages.py.
