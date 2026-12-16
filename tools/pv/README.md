# PV（X 投稿用）の作り方

本物のゲームを動かして撮った映像を、[mp4mp3](https://github.com/cadmium2525/mp4mp3) の動画エディタ「つなぐ」で編集する。

- 画面：1080×1920（9:16 縦長）・30fps・H.264 / AAC の MP4、約 27 秒
- X の全画面表示では上下にボタンや本文が重なるので、読ませたい文字は画面の y = 0.06〜0.88 に置いている
- 最初のコマ（サムネイル・音なしの自動再生）から字幕「ビタ押し、できる？」が出る

## 手順

```sh
# 1. 撮影（リポジトリの一番上で。ランキングは読むだけで、記録は送らない）
python3 -m http.server 8765 &
node tools/pv/record.cjs /tmp/pv/rec

# 2. つなぐで読める WebM（VP9）にする。タイトルで使う図柄（彗星・赤7・青7）も透過 PNG で書き出す
python3 tools/pv/encode.py /tmp/pv/rec /tmp/pv/media
node tools/pv/symbols.cjs /tmp/pv/media

# 3. つなぐのプロジェクト（JSON）を作る。効果音・BGM も素材フォルダへコピーされる
python3 tools/pv/build.py /tmp/pv/rec /tmp/pv/media /tmp/pv/pv.json

# 4. 書き出し（mp4mp3 を別の場所に clone しておく）
node ../mp4mp3/editor/tools/validate.mjs /tmp/pv/pv.json
node ../mp4mp3/editor/tools/render.mjs /tmp/pv/pv.json /tmp/pv/media /tmp/pv/sheet.png --sheet 24   # コマ一覧で確認
node ../mp4mp3/editor/tools/render.mjs /tmp/pv/pv.json /tmp/pv/media /tmp/pv/pv_raw.mp4 --short 1080 --quality high

# 5. X 向けに仕上げる（音声を AAC に、音量を -14 LUFS に、映像は H.264 High / yuv420p）
bash tools/pv/finalize.sh /tmp/pv/pv_raw.mp4 /tmp/pv/cometrush_pv_x.mp4
```

書き出す環境によっては音声が Opus のまま MP4 に入る（X は AAC が必要）ので、5 は必ず通す。

`pv.json` はつなぐのアプリの「JSONを貼り付け」でも開けるので、テロップや動きはアプリで直してもよい
（素材フォルダの play.webm / rank.webm / sym_*.png / bgm_big.mp3 / se_*.mp3 を読み込んでおく）。

## 構成（BGM 150 BPM の拍に合わせてある）

| 秒 | 場面 |
| --- | --- |
| 0〜1.7 | つかみ：ビタ押し成功を 4 連発（拍ごとにカット）「ビタ押し、できる？」 |
| 1.7〜4.9 | タイトル：彗星が横切ると COMET の文字が 1 つずつ灯り、RUSH を叩きつける → ビタ押しチャレンジ・赤7/青7 |
| 4.9〜11.3 | 1〜2 ゲーム目の成功、3 ゲーム目は 1 コマ早くて失敗 |
| 11.3〜14.5 | 早送り（4 倍）「10回成功するまでの ゲーム数とタイムで勝負！」 |
| 14.5〜19.3 | ラスト 1 回 → CLEAR!!（BGM を止めて心音） |
| 19.3〜22.5 | グローバルランキング |
| 22.5〜27.3 | エンドカード（URL） |

つなぐの「カメラ」エフェクト（camera）は、この環境では絵が上下さかさまになったので使っていない。
