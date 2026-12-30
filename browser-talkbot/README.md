# Full-Duplex Talkbot

日本語のリアルタイム音声会話をブラウザ内で動かす実験。CPUで動き、マイク入力、合成音声、割り込み・相槌、AI同士の会話に対応します。

## GitHub Pages

ブラウザ版はボタンで配布元からモデルを取得します（最大3.17 GB）。Gemmaは固定版のwllamaキャッシュを再利用します。自動取得するGemmaはGoogle Gemma 4 E2B-itをUnslothがQ4_K_Mに変換した[固定版](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)です。以前の実験の重みと同一バイト・品質かは未確認です。手元に用意した下記5ファイルの一部または全部を選択して取得を省略することもできます。ページにモデルは同梱せず、ファイルはブラウザ内で使用します。ChromeまたはEdge推奨。

## ブラウザでの使い方

1. 静的サイトで「CPU 並列処理を有効化して再読み込み」が出た場合は、モデル選択前にクリックできます。このアプリの範囲にのみ Service Worker を登録し、文書と同じサイトの Worker に分離ヘッダーを設定します。自動で繰り返し再読み込みしたり、モデル通信を中継・保存したりしません。解除も同じ画面から行えます。HTTPS またはループバックが必要です。分離できない場合は CPU 1 スレッドで動きます。
2. 次の5ファイルを選ぶか、利用条件を確認して取得を開始します。全ファイルを選択すればモデル取得は発生しません。サイトの保存データにはモデルキャッシュや設定が残る場合があります。
3. 「待機中」になったらキャラを選んで、マイクまたは文字で話しかけます。キャラ設定から名前・人格・声・フィラー・立ち絵を変更できます。音声の回り込みを防ぐにはヘッドホンを使います。
4. 2人の対話は接続方法で音声を選び、開始話題を入力します。合成音声を互いの認識器につなぐため、誤認識や反復が起きることがあります。会話で有効なツールは端末の現在時刻のみです。テキストとマイクの通常の1対1入力は同じ出力形式を使います。

| ファイル | モデル |
|---|---|
| `gemma4.gguf` | Gemma 4 E2B Q4_K_M GGUF（[Gemma 4ライセンス（Apache-2.0）](https://ai.google.dev/gemma/docs/gemma_4_license)） |
| `japanese.tar.gz` | [Vosk small Japanese 0.22](https://alphacephei.com/vosk/models) を [vosk-browser用モデル構造](https://github.com/ccoreilly/vosk-browser) でtar.gz化 |
| `yomi.gguf`、`words.tsv` | [chibi-yomi 0.6.0対応版](https://huggingface.co/simulacra-inc/chibi-yomi/tree/d76d99c3c193db5bdd3086cb1723e80fb70749fd) の `chibi-runtime/chibi-yomi-int4.gguf` と `words.tsv` |
| `tts.gguf` | [chibi-tts 0.6.0対応版](https://huggingface.co/simulacra-inc/chibi-tts/tree/f1d97065f3bd87586e2af41aef24e9acc8569c95) の `chibi-runtime/chibi-tts-int4.gguf` |

自動取得する読み推定・音声合成モデルは chibi-runtime 0.6.0 の公式カタログにある INT4 版です。2ファイルで計9,865,056バイト、別途 words.tsv が必要です。以前の F32 版を手動指定している場合、この3ファイルを選択から外すと INT4 版と辞書が取得されます。変換方法は[公式ランタイム](https://github.com/simulacra-inc/chibi-runtime)を参照してください。モデルは同梱しません。

## 静的サイトのビルド

Python 3.10 以上、Node.js 22 以上を使用します。出力先は新規ディレクトリにしてください。標準ビルドと Pages は同じ検証済み CPU ランタイムを使います。

    python build_pages.py --out dist
    npm start

表示された localhost を開きます。このサーバーは分離ヘッダーを付けます。通常の静的配信に近い確認には、.mjs を JavaScript として返すサーバーを使用します。

    python -m http.server 18740 --bind 127.0.0.1 --directory dist

配信先に分離ヘッダーがなければ最初は 1 スレッドです。ページ上の切替はサブディレクトリ配信と localhost 向けです。公開ドメイン全体のスコープには登録しません。スレッド数は画面の WASM 表示で確認できます。

### 改修した CPU ランタイム

cpu-runtime/lib に同梱した改修版は、会話が進む間に確かな入力部分を先に処理します。比較用の固定 npm 版を使う場合はビルドに --stock を指定します。改修版の再ビルドには Linux x86-64、Git、npm、Docker と Python で次を実行します。ビルドには上流ソースと emsdk イメージの取得が必要です。

    cd cpu-runtime
    npm pack @wllama/wllama@4.1.0 --ignore-scripts
    JOBS=2 sh build-cpu.sh
    cd ..
    python build_pages.py --out dist --cpu-runtime cpu-runtime/wllama-cpu-build/runtime/lib
    TALKBOT_ASSETS="$PWD/dist" node --test "test/*.mjs"

既に検証した engine.js と wllama.wasm があればその2ファイルがあるディレクトリを指定できます。両方の SHA-256 が一致しなければビルドは失敗します。指定先の他のファイルを配布物へコピーしません。コンパイルと静的サイト生成は別工程です。差し替え時は上記の引数または環境変数 TALKBOT_CPU_RUNTIME を使います。ブラウザの window.report.patched と window.report.threads で実効構成を確認できます。

### 配布境界

配布用のファイル一覧は build_pages.py で限定しています。モデル重み、録音、個人設定、研究用 VAP 変換物は含めません。VAP 入力が無い場合の既存の音声終端判定を使い、人工音声を使う ASR の事前準備を省きます。会話履歴、発話単位、ツール処理、発声、キャラ描画のソースは共通です。発話の区切りや応答速度が研究環境と同じになる保証はありません。短い表現の読みが得られない場合、合成エラーで対話が止まることがあります。

自作部分は MIT。第三者の配布条件は [NOTICE.md](NOTICE.md) を参照してください。
