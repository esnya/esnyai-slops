# Full-Duplex Talkbot

日本語のリアルタイム音声会話をブラウザ内で動かす実験。CPUで動き、マイク入力、合成音声、割り込み・相槌、AI同士の会話に対応します。

## GitHub Pages

ブラウザ版はボタンで配布元からモデルを取得します（最大3.17 GB）。Gemmaは固定版のwllamaキャッシュを再利用します。自動取得するGemmaはGoogle Gemma 4 E2B-itをUnslothがQ4_K_Mに変換した[固定版](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)です。以前の実験の重みと同一バイト・品質かは未確認です。手元に用意した下記5ファイルの一部または全部を選択して取得を省略することもできます。ページにモデルは同梱せず、ファイルはブラウザ内で使用します。ChromeまたはEdge推奨。Pagesの通常配備はcross-origin isolationが無いためCPU 1スレッドで動作し、ローカル版より遅くなります（実モデルでのPagesの速度・会話は未検証）。Voskはブラウザ内にモデルをキャッシュするため、不要ならサイトデータを消去してください。

## ローカル版の起動

1. Python 3.11以上で `python setup.py`。固定版のブラウザ実行ライブラリを取得します。
2. 各モデルを自身で配布元から入手し、次の名前で `site/models/` に置きます。

| ファイル | モデル |
|---|---|
| `gemma4.gguf` | Gemma 4 E2B Q4_K_M GGUF（[Gemma 4ライセンス（Apache-2.0）](https://ai.google.dev/gemma/docs/gemma_4_license)） |
| `japanese.tar.gz` | [Vosk small Japanese 0.22](https://alphacephei.com/vosk/models) を [vosk-browser用モデル構造](https://github.com/ccoreilly/vosk-browser) でtar.gz化 |
| `yomi.gguf`、`words.tsv` | [chibi-yomi 0.4.0対応版](https://huggingface.co/simulacra-inc/chibi-yomi/tree/d76d99c3c193db5bdd3086cb1723e80fb70749fd) の `chibi-runtime/chibi-yomi-int4.gguf` と `words.tsv` |
| `tts.gguf` | [chibi-tts 0.4.0対応版](https://huggingface.co/simulacra-inc/chibi-tts/tree/f1d97065f3bd87586e2af41aef24e9acc8569c95) の `chibi-runtime/chibi-tts-int4.gguf` |

chibiの上記GGUFは同ランタイムのカタログ掲載版です。元の実験で使ったF32とは異なるため、音質・速度は未比較です。変換方法は[公式ランタイム](https://github.com/simulacra-inc/chibi-runtime)を参照してください。モデルは同梱しません。

3. Node.js 22以上で `npm start`。表示されたlocalhostのURLを開きます。

独自の学習済みターン判定モデルは含めず、従来のルールベース判定で動きます。公開版の会話相手は架空の4キャラクター（ルルカ、鉄丸、しおり、ひびき）です。既存のモデル取得・会話実装を維持し、立ち絵をv4表示に更新しています。キャラ設定はブラウザ内に保存され、次回読み込みに反映されます。設定や立ち絵は利用者のブラウザ外へ送信しません。利用できる外部操作は時刻確認のみです。会話内部の聞き取り判定・相槌・割込は従来のままです。過去の会話・録音・実験リプレイはありません。

自作部分はMIT。第三者の配布条件は [NOTICE.md](NOTICE.md) を参照。

Pages生成：`python build_pages.py --out dist-pages`（出力先は新規ディレクトリ）。モデル以外の静的ファイルと固定版ランタイムだけを生成します。
