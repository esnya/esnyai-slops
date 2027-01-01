# Full-Duplex Talkbot

日本語のリアルタイム音声会話をブラウザ内で動かす実験。CPUで動き、マイク入力、合成音声、割り込み・相槌、AI同士の会話に対応します。

## GitHub Pages

ブラウザ版はボタンで配布元からモデルを取得します（最大3.17 GB）。Gemmaは固定版のwllamaキャッシュを再利用します。自動取得するGemmaはGoogle Gemma 4 E2B-itをUnslothがQ4_K_Mに変換した[固定版](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)です。以前の実験の重みと同一バイト・品質かは未確認です。手元に用意した下記5ファイルの一部または全部を選択して取得を省略することもできます。ページにモデルは同梱せず、ファイルはブラウザ内で使用します。ChromeまたはEdge推奨。

## ブラウザでの使い方

通常の音声会話では、ASRの途中版からGemmaの入力を更新し、古い生成をtoken境界で取消し、発音可能な文節のPCMを私的に準備します。発声許可は旧版と同じターン／FLOOR制御と分離し、相手が再び話した場合にまだ発声していない候補は取消します。音声認識の既定はChibi ASR v2 INT8（29.27 MB）です。起動時と設定の「音声認識モデル」でVoskも選択でき、選んだモデルは正常起動・切替時に限り端末内へ記憶します。ASR変更のためにGemmaを再取得する必要はありません。AI同士音声は2つの独立実行workerでCPU thread予算を分け、テキスト連結・名前呼出限定の従来プロトコルは互換モードを維持します。

設定の「リプレイHTML保存」は、完了または停止した会話の合成音声スケジュール、字幕、認識・発話判定、対応する実LLM tokenを旧UX v4形式の単一HTMLに保存します。マイクの生音声は録音せず、他者へのアップロードはありません。合成音声はスピーカー実録ではなく再生予定PCMの記録です。

1. 初回はモデル選択前に、このアプリの範囲で Service Worker を登録し、一度だけ再読み込みして CPU 並列処理を有効にします。対応する環境では手動の切り替えは不要です。HTTPS またはループバックで開いてください。
2. 利用条件と取得量を確認して開始します。開始ボタンを押す前にモデル取得は始まりません。手元のファイルを選んだ場合はそちらを優先し、コピーを保存しません。次回も同じファイルを選んでください。
3. 「待機中」になったらキャラを選んで、マイクまたは文字で話しかけます。キャラ設定から名前・人格・声・フィラー・立ち絵を変更できます。音声の回り込みを防ぐにはヘッドホンを使います。
4. 2人の対話は接続方法で音声を選び、開始話題を入力します。合成音声を互いの認識器につなぐため、誤認識や反復が起きることがあります。会話で有効なツールは端末の現在時刻のみです。テキストとマイクの通常の1対1入力は同じ出力形式を使います。

| ファイル | モデル |
|---|---|
| `gemma4.gguf` | Gemma 4 E2B Q4_K_M GGUF（[Gemma 4ライセンス（Apache-2.0）](https://ai.google.dev/gemma/docs/gemma_4_license)） |
| `japanese.tar.gz` | [Vosk small Japanese 0.22](https://alphacephei.com/vosk/models) を [vosk-browser用モデル構造](https://github.com/ccoreilly/vosk-browser) でtar.gz化 |
| `asr-v2.gguf` または `chibi-asr-v2-int8.gguf` | [Chibi ASR v2 INT8](https://huggingface.co/simulacra-inc/chibi-asr-v2/tree/b5cf8b5720f7027f63cd4c2f6a670cb41dd10be0)（29.27MB、Apache-2.0） |
| `yomi.gguf`、`words.tsv` | [chibi-yomi 0.6.0対応版](https://huggingface.co/simulacra-inc/chibi-yomi/tree/d76d99c3c193db5bdd3086cb1723e80fb70749fd) の `chibi-runtime/chibi-yomi-int4.gguf` と `words.tsv` |
| `tts.gguf` | [chibi-tts 0.6.0対応版](https://huggingface.co/simulacra-inc/chibi-tts/tree/f1d97065f3bd87586e2af41aef24e9acc8569c95) の `chibi-runtime/chibi-tts-int4.gguf` |

自動取得する読み推定・音声合成モデルは chibi-runtime 0.6.0 の公式カタログにある INT4 版です。2ファイルで計9,865,056バイト、別途 words.tsv が必要です。以前の F32 版を手動指定している場合、この3ファイルを選択から外すと INT4 版と辞書が取得されます。変換方法は[公式ランタイム](https://github.com/simulacra-inc/chibi-runtime)を参照してください。モデルは同梱しません。

## 静的サイトのビルド

Python 3.10 以上、Node.js 22 以上を使用します。出力先は新規ディレクトリにしてください。標準ビルドと Pages は同じ検証済み CPU ランタイムを使います。

    python build_pages.py --out dist
    npm start

表示された localhost を開きます。このサーバーは分離ヘッダーを付けます。通常の静的配信に近い確認には、.mjs を JavaScript として返すサーバーを使用します。

    python -m http.server 18740 --bind 127.0.0.1 --directory dist

公開ドメインのルートや他の Service Worker の範囲には登録しません。共有メモリを使えない環境や CPU 数が少ない端末では互換動作として1スレッドを使います。実際のスレッド数は画面の WASM 表示で確認できます。

## 再訪とオフライン

同じブラウザの同じサイトで起動してください。アプリが使った JS・WASM・画像などは配信ディレクトリ別に、取得した音声モデルと辞書は配布元の固定 URL 別に Cache Storage へ保存します。SHA-256 が合わないファイルは再取得します。Vosk は保存した ZIP を起動時に変換します。Gemma は Wllama の保存領域だけを使い、固定 URL・サイズ・配布元ハッシュの記録を照合します。全量の再ハッシュはしません。音声の録音や会話履歴はこのキャッシュに保存しません。

一度オンラインで使った構成は、必要なファイルが残っていればオフラインでも使えます。ブラウザの保存制限や空き容量、サイトデータの消去で再取得が必要になることがあります。中断時は再度開始してください。完了済みファイルを再利用し、Gemma の途中再開は Wllama と配布元の対応に従います。更新確認の通信は残ります。更新を受け取ったらアプリのタブをすべて閉じて開き直してください。

### 改修した CPU ランタイム

通常音声用のrevision runtimeは `cpu-runtime/revision-lib/` の実測済みWASM・JSをSHA検証して配置します。再製造入口は `cpu-runtime/build-revision-cpu.sh`、公式sourceと依存pin・差分・artifactの対応は `cpu-runtime/revision-lock.json` です。Chibi v2の計時付relaxed WASMは同lockの公式0.8.0 sourceと差分、標準SIMDは公式配布物を保持し、計時が無い内部段を推定しません。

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
