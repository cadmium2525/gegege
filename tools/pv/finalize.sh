#!/usr/bin/env bash
# つなぐで書き出した MP4 を X に上げられる形にそろえる。
#   映像：H.264 High / yuv420p（テレビ範囲）/ 30fps 固定
#   音声：AAC 192kbps 48kHz ステレオ、ラウドネス -14 LUFS・ピーク -1.5 dBTP（2 パス）
#   先頭に moov を置く（faststart）
#
#   bash tools/pv/finalize.sh 入力.mp4 出力.mp4
set -euo pipefail
IN=$1 OUT=$2
read -r II TP LRA TH OFF < <(ffmpeg -hide_banner -i "$IN" -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 \
  | sed -n '/^{/,/^}/p' \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['input_i'], d['input_tp'], d['input_lra'], d['input_thresh'], d['target_offset'])")
echo "元の音量: ${II} LUFS / ピーク ${TP} dBTP"
ffmpeg -v error -y -i "$IN" \
  -vf "scale=in_range=full:out_range=tv,format=yuv420p" -r 30 -g 60 \
  -c:v libx264 -preset slow -crf 17 -profile:v high -level 4.2 -pix_fmt yuv420p \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$II:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$TH:offset=$OFF:linear=true,aresample=48000" \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -shortest -movflags +faststart "$OUT"
ffprobe -v error -show_entries stream=codec_name,profile,width,height,r_frame_rate,pix_fmt:format=duration,size -of compact "$OUT"
