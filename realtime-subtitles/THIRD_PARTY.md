# 第三者ライセンス

独自部分は MIT。第三者ソース・重み・WASM は各行のライセンスを維持します。
修正済みの MPL ファイル（`src/{english,hybrid}/app.mjs`、
`src/vendor/bergamot-worker.js`）は対応するソースです。
`src/vendor/ort-prefix.js` は ONNX Runtime Web の MIT 配布 JS、
`src/vendor/chibi-worker.js` は Chibi runtime 由来の Apache-2.0 コードと接着処理です。
完全な元配布のライセンスと通知は `notices/` を参照してください。

| 利用素材 | 版 / ライセンス | 元ソース |
|---|---|---|
| Zipformer English streaming 20M INT8 | revision d42f2d9f… / Apache-2.0 | https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17 |
| Whisper tiny ONNX Q8 | revision ff417702… / ONNX配布元の固定版に個別ライセンス表示なし。OpenAI元コードはMIT、HF元モデルcardはApache-2.0。再配布前に確認 | https://huggingface.co/onnx-community/whisper-tiny/tree/ff4177021cc41f7db950912b73ea4fdf7d01d8e7 ・ https://huggingface.co/openai/whisper-tiny ・ https://github.com/openai/whisper |
| Chibi-ASR INT8, chibi-runtime | revision bee9f64… / runtime 0.4.0 / Apache-2.0 | https://huggingface.co/simulacra-inc/chibi-asr ・ https://github.com/simulacra-inc/chibi-asr ・ https://github.com/simulacra-inc/chibi-runtime |
| ONNX Runtime Web | 1.23.2 / MIT、同梱第三者通知 | https://github.com/microsoft/onnxruntime |
| Bergamot | npm 0.4.9、内包WASMのversion v0.4.5+4917c11 / MPL-2.0 | https://github.com/browsermt/bergamot-translator ・ https://www.npmjs.com/package/@browsermt/bergamot-translator |
| Firefox Translations en→ja 2.3、ko→en 2.1モデル | MPL-2.0 | https://github.com/mozilla/translations ・ https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records |

配布物の全部を MIT と扱わないでください。モデル重みを含むローカル生成HTMLの第三者への再配布は、ONNX変換版のライセンス確認後に行います。Pages はモデルを配布せず、利用者のブラウザが固定された元配布URLから取得します（手動指定も可）。Pages に配布するブラウザ実行ライブラリは上記のライセンスに従います。対応するソースは source/ および上記 npm 元配布元（各固定版）を参照してください。取得元・SHA-256・npm integrity は
`assets.lock.json` に固定。PLaMo、FLEURS、試験音声、測定ログ、画像、リプレイは同梱しません。
