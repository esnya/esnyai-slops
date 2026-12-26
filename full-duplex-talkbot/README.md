# Full-Duplex Talkbot

日本語のリアルタイム音声会話をブラウザ内で動かす実験。CPUで動き、マイク入力、合成音声、割り込み・相槌、AI同士の会話に対応します。

## GitHub Pages

ブラウザ版は手元に用意した下記5ファイルをまとめて選択して読み込みます。ページにモデルは同梱せず、ファイルはブラウザ内で使用します。ChromeまたはEdge推奨。Pagesの通常配備はcross-origin isolationが無いためCPU 1スレッドで動作し、ローカル版より遅くなります（実モデルでのPagesの速度・会話は未検証）。Voskはブラウザ内にモデルをキャッシュするため、不要ならサイトデータを消去してください。

## ローカル版の起動

1. Python 3.11以上で `python setup.py`。固定版のブラウザ実行ライブラリを取得します。
2. 各モデルを自身で配布元から入手し、次の名前で `site/models/` に置きます。

| ファイル | モデル |
|---|---|
| `gemma4.gguf` | Gemma 4 E2B Q4_K_M GGUF（[Gemma利用条件](https://ai.google.dev/gemma/terms)） |
| `japanese.tar.gz` | [Vosk small Japanese 0.22](https://alphacephei.com/vosk/models) を [vosk-browser用モデル構造](https://github.com/ccoreilly/vosk-browser) でtar.gz化 |
| `yomi.gguf`、`words.tsv` | [chibi-yomi 0.4.0対応版](https://huggingface.co/simulacra-inc/chibi-yomi/tree/d76d99c3c193db5bdd3086cb1723e80fb70749fd) の `chibi-runtime/chibi-yomi-int4.gguf` と `words.tsv` |
| `tts.gguf` | [chibi-tts 0.4.0対応版](https://huggingface.co/simulacra-inc/chibi-tts/tree/f1d97065f3bd87586e2af41aef24e9acc8569c95) の `chibi-runtime/chibi-tts-int4.gguf` |

chibiの上記GGUFは同ランタイムのカタログ掲載版です。元の実験で使ったF32とは異なるため、音質・速度は未比較です。変換方法は[公式ランタイム](https://github.com/simulacra-inc/chibi-runtime)を参照してください。モデルは同梱しません。

3. Node.js 22以上で `npm start`。表示されたlocalhostのURLを開きます。

独自の学習済みターン判定モデルは含めず、従来のルールベース判定で動きます。公開用の会話相手設定は汎用例です。過去の会話・録音・実験リプレイはありません。

自作部分はMIT。第三者の配布条件は [NOTICE.md](NOTICE.md) を参照。

Pages生成：`python build_pages.py --out dist-pages`（出力先は新規ディレクトリ）。モデル以外の静的ファイルと固定版ランタイムだけを生成します。
