#!/usr/bin/env python3
"""
record.cjs で撮ったコマを、つなぐ（mp4mp3 の動画エディタ）で読める WebM（VP9 + Opus）にする。
効果音は events.json の時刻どおりに audio/ の MP3 を重ねて、映像に入れる（BGM は PV のほうで付ける）。

  python3 tools/pv/encode.py 撮影フォルダ 素材フォルダ
"""
import json, os, subprocess, sys

REC, OUT = sys.argv[1], sys.argv[2]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUDIO = os.path.join(ROOT, 'audio')
SKIP = {'se_fanfare_big', 'se_best'}  # PV の音楽とぶつかるので入れない
SE_VOL = 0.9  # ゲームの「効果音の音量」の初期値

os.makedirs(OUT, exist_ok=True)
info = json.load(open(os.path.join(REC, 'events.json')))
gains = json.load(open(os.path.join(AUDIO, 'sounds.json')))

for take in info['takes']:
    name, dur = take['name'], take['duration']
    sounds = [s for s in take['sounds'] if s['name'] not in SKIP]
    wav = os.path.join(OUT, f'{name}_se.wav')
    if sounds:
        args = ['ffmpeg', '-v', 'error', '-y']
        for s in sounds:
            args += ['-i', os.path.join(AUDIO, gains[s['name']]['file'])]
        parts = []
        for i, s in enumerate(sounds):
            ms = max(0, round(s['t'] * 1000))
            g = gains[s['name']].get('gain', 1) * SE_VOL
            parts.append(f'[{i}:a]aresample=48000,aformat=channel_layouts=stereo,volume={g:.3f},adelay={ms}|{ms}[a{i}]')
        mix = ''.join(f'[a{i}]' for i in range(len(sounds)))
        parts.append(f'{mix}amix=inputs={len(sounds)}:normalize=0:dropout_transition=0,apad,atrim=0:{dur:.3f}[out]')
        args += ['-filter_complex', ';'.join(parts), '-map', '[out]', '-ar', '48000', '-ac', '2', wav]
        subprocess.run(args, check=True)
    else:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', f'{dur:.3f}', wav], check=True)
    out = os.path.join(OUT, f'{name}.webm')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(info['fps']), '-i', os.path.join(REC, name, '%05d.jpg'), '-i', wav,
                    '-c:v', 'libvpx-vp9', '-crf', '16', '-b:v', '0', '-row-mt', '1', '-cpu-used', '4', '-tile-columns', '2', '-threads', '4',
                    '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '160k', '-shortest', out], check=True)
    os.remove(wav)
    print(f'{out}  {dur:.2f}s  効果音 {len(sounds)} 個')
