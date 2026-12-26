# Third-party notices

- wllama 4.1.0 — MIT, Xuan Son NGUYEN. [配布元](https://github.com/ngxson/wllama)、[ライセンス](licenses/wllama-MIT.txt)。
- vosk-browser 0.0.8 — Apache-2.0. [配布元](https://github.com/ccoreilly/vosk-browser)。
- chibi-runtime 0.4.0、chibi-yomi、chibi-tts — Apache-2.0. [ランタイム](https://github.com/simulacra-inc/chibi-runtime)、[yomi](https://huggingface.co/simulacra-inc/chibi-yomi)、[tts](https://huggingface.co/simulacra-inc/chibi-tts)。
- Vosk Japanese 0.22 — Apache-2.0. [公式モデル一覧](https://alphacephei.com/vosk/models)。
- Gemma 4 — Apache-2.0、Google DeepMind。[ライセンス](https://ai.google.dev/gemma/docs/gemma_4_license)、[Unsloth Q4_K_M固定版取得元](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)。MITの対象ではありません。

[Apache License 2.0](licenses/Apache-2.0.txt)。モデル、実験用のデータ、配布済みランタイムのバイナリを本リポジトリに含めません。setup.pyは各npmの元配布物を取得し、SHA-512で確認してローカルに展開します。Pagesにはブラウザ実行ライブラリのみを、各ライセンスとともに配布します。モデルは利用者のブラウザが固定URLから直接取得します。公式Vosk ZIPはCORS非対応のため、同じサイズ・中央ディレクトリを確認した[Rhasspyミラー](https://huggingface.co/rhasspy/vosk-models/tree/8e5f85a35b402c35022b5af62c101dd6a06d0219/ja)を使用し、取得ZIPをSHA-256照合した後にブラウザ内でtar.gzへ変換します。Chibiモデルと辞書もSHA-256を照合します。Gemmaは固定revisionのLFSメタデータとキャッシュサイズを照合（全バイトのSHA-256再計算ではありません）。
