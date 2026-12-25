# そら字幕

英語・英日混合の音声をブラウザ内で日本語字幕にするローカル通訳です。

Python 3.12+、Chrome または Edge を使用します。

```sh
python build.py
python serve.py
```

初回のみモデルを取得し、SHA-256を照合します。ブラウザでマイクまたは音声ファイルを選んでください。
入力音声は外部の推論サービスに送信しません。OSC は任意のローカルブリッジを使用します。

独自部分 MIT、第三者ライセンスは [THIRD_PARTY.md](THIRD_PARTY.md)。
