#!/usr/bin/env python3
"""
X（旧 Twitter）向け PV の「つなぐ」プロジェクト（JSON）を作る。

  python3 tools/pv/build.py 撮影フォルダ 素材フォルダ pv.json

撮影フォルダの events.json（record.cjs が書く。効果音の時刻・目印）から、
・ゲーム映像のカット割り（当たりの瞬間を BGM の拍に合わせる。必要なら少しだけ速さを変える）
・カメラワーク（重ねた映像の拡大・移動をキーフレームで）
・ゲームの効果音（映像の時刻どおりに、元の高さで鳴らす）
・テロップ / エフェクト / 背景
を組み立てる。素材フォルダには audio/ の効果音と BGM をコピーする。

画面は 1080×1920（9:16）。X の全画面表示では上下に操作ボタンや本文が重なるので、
読ませたい文字は y = 0.06〜0.88 に置く。
"""
import json, os, shutil, sys

REC, MEDIA, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = 'cadmium2525.github.io/gegege'

info = json.load(open(os.path.join(REC, 'events.json')))
takes = {t['name']: t for t in info['takes']}
play, rank = takes['play'], takes['rank']
M = {m['name']: m['t'] for m in play['marks']}
gains = json.load(open(os.path.join(ROOT, 'audio', 'sounds.json')))

# ---------- 拍 ----------
OFF, BEAT = 0.12, 0.4          # BGM は 150 BPM。最初の当たりを 0.12 秒に置き、そこを 1 拍目にする
TITLE = 8                      # タイトルの長さ（拍）。4 拍目から始まる
def K(k):
    """k 拍目の時刻。8 拍目（1 ゲーム目）より後は、タイトルを 4 拍より長くしたぶん後ろへずらす"""
    return round(OFF + (k + (TITLE - 4 if k >= 8 else 0)) * BEAT, 4)
def TT(b): return round(K(4) + b * BEAT, 4)   # タイトルの中の b 拍目
END = K(64)

# ---------- カメラ（筐体のどこを画面のどこに置くか） ----------
CAB = 2214 / 1080              # 筐体の縦横比
HR = CAB * 1080 / 1920         # w=1 のときの高さ（画面の高さに対する割合）

def frame(w, fy, Y, fx=0.5, X=0.5, **extra):
    """筐体の (fx, fy) を画面の (X, Y) に置く。w は筐体の幅（画面の幅に対する割合）"""
    return dict(w=round(w, 4), x=round(X + (0.5 - fx) * w, 4), y=round(Y + (0.5 - fy) * w * HR, 4), **extra)

def at(fr, cx, cy):
    """筐体の (cx, cy) が画面のどこに来るか"""
    return fr['x'] + (cx - 0.5) * fr['w'], fr['y'] + (cy - 0.5) * fr['w'] * HR

FULL = frame(0.64, 0.5, 0.535)                 # 全体
MAIN = frame(1.0, 0.35, 0.555)                 # 液晶＋リール（上に字幕の帯）
REELS = frame(1.1, 0.4, 0.57)                  # リールに寄る（液晶のミッション文は字幕の帯にかからない）
LCDZ = frame(1.2, 0.17, 0.38)                  # 液晶に寄る
RANKF = frame(1.0, 0.715, 0.572)               # ランキングのシート全体（画面の 0.24〜0.90）

EASE = {
    'linear': lambda p: p,
    'ease': lambda p: 4 * p ** 3 if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2,
    'out': lambda p: 1 - (1 - p) ** 3,
    'in': lambda p: p ** 3,
    'back': lambda p: 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
}
PROPS = ['x', 'y', 'w', 'ry', 'rotation', 'opacity']

cam = []
def key(t, fr, ease='ease', **extra):
    cam.append(dict(t=round(t, 4), v={**fr, **extra}, ease=ease))

def punch(t, fr, amt=0.07, back=0.55):
    """当たりの瞬間にドンと寄って戻る"""
    big = frame(fr['w'] * (1 + amt), *focus(fr))
    key(t, fr, 'linear'); key(t + 0.07, big, 'out'); key(t + back, fr, 'ease')

def focus(fr):
    # frame() の逆：画面中央 (0.5, Y) に来ている筐体の点 fy と Y を返す（X=0.5, fx=0.5 前提）
    fy = 0.5 - (fr['y'] - 0.55) / (fr['w'] * HR)
    return fy, 0.55

def cam_at(t):
    ks = sorted(cam, key=lambda k: k['t'])
    a = ks[0]; b = None
    for k in ks:
        if k['t'] <= t: a = k
        else: b = k; break
    if b is None: return dict(a['v'])
    e = EASE[b['ease']]((t - a['t']) / (b['t'] - a['t']))
    out = {}
    for p in set(a['v']) | set(b['v']):
        v0, v1 = a['v'].get(p, b['v'].get(p)), b['v'].get(p, a['v'].get(p))
        out[p] = v0 + (v1 - v0) * e
    return out

def cam_keys(t0, t1):
    """t0〜t1 に表示する重ね映像のキーフレーム（カメラの動きが区切りをまたがないこと）"""
    ks = sorted(cam, key=lambda k: k['t'])
    for T in (t0, t1):
        prev = [k for k in ks if k['t'] < T - 1e-6]
        nxt = [k for k in ks if k['t'] > T + 1e-6]
        if prev and nxt and not any(abs(k['t'] - T) <= 1e-6 for k in ks) and prev[-1]['v'] != nxt[0]['v']:
            print(f'警告: {T:.2f} 秒（映像の区切り）でカメラが動いている途中', file=sys.stderr)
    out = [dict(t=0, **{p: round(v, 4) for p, v in cam_at(t0).items()})]
    for k in ks:
        if t0 + 1e-6 < k['t'] <= t1 + 1e-6:
            out.append(dict(t=round(min(k['t'] - t0, t1 - t0 - 0.002), 4), ease=k['ease'], **k['v']))
    return out

# ---------- ゲーム映像のカット割り ----------
# (素材の時刻, 画面の時刻) の組を並べる。続けて並べた組の間は 1 本につながり、
# 速さ = 素材の長さ / 画面の長さ。None で区切ると、そこでカットが変わる。
segs = []          # dict(media, a, b, T0, T1, speed, sel)
def chain(media, pts, sel=None):
    for (a, T0), (b, T1) in zip(pts, pts[1:]):
        segs.append(dict(media=media, a=a, b=b, T0=T0, T1=T1, speed=(b - a) / (T1 - T0), sel=sel))

H = M  # 目印
# つかみ：倍速パートの当たりを 4 つ、拍ごとにつなぐ
hooks = [('hitf0', 0), ('hitf1', 2), ('hitf3', 1), ('hitf4', 2)]   # (当たりの目印, 狙ったリール)
for i, (h, _) in enumerate(hooks):
    t = H[h]
    pre = OFF
    chain('play', [(t - pre, K(i) - pre), (t + BEAT - pre, K(i + 1) - pre)], sel='hook')
segs[-1]['b'] += OFF; segs[-1]['T1'] = K(4)
segs[-1]['speed'] = (segs[-1]['b'] - segs[-1]['a']) / (segs[-1]['T1'] - segs[-1]['T0'])

G1_IN = H['hit1'] - 3 * BEAT
chain('play', [(G1_IN, K(8)), (H['hit1'], K(11)), (H['hit1'] + 3 * BEAT, K(14)),   # 1 ゲーム目
               (H['hit2'], K(16)), (H['hit2'] + BEAT, K(17)),                       # 2 ゲーム目
               (H['hit3'], K(21)), (H['hit3'] + 3 * BEAT, K(24))])                  # 3 ゲーム目（1 コマ早い）
FF_IN = H['leverLast'] - 8 * BEAT * 4
chain('play', [(FF_IN, K(24)), (H['leverLast'], K(32))], sel='ff')                # 早送り（4 倍）
chain('play', [(H['leverLast'], K(32)), (H['hitLast'], K(35)), (H['clear'], K(36)),
               (min(H['clear'] + 2.4, play['duration'] - 0.01), K(44))])           # ラスト・クリア
R0 = next(m['t'] for m in rank['marks'] if m['name'] == 'rankOpen') - 0.05
chain('rank', [(R0, K(44)), (R0 + 8 * BEAT, K(52))])

merged = []
for s in segs:                       # 同じ速さで続いている区間は 1 本にまとめる
    p = merged[-1] if merged else None
    if p and p['media'] == s['media'] and p['sel'] == s['sel'] and abs(p['b'] - s['a']) < 1e-6 \
            and abs(p['T1'] - s['T0']) < 1e-6 and abs(p['speed'] - s['speed']) < 1e-6:
        p['b'], p['T1'] = s['b'], s['T1']
    else:
        merged.append(dict(s))
segs = merged
for s in segs:
    assert 0.25 <= s['speed'] <= 4.0001, s

# ---------- カメラワーク ----------
# つかみ（各カットごとに少し寄った絵から戻す）は個別に作るので、ここは 1 ゲーム目から
key(K(8), FULL, 'linear', ry=38, opacity=0)
key(K(8) + 0.35, FULL, 'out', ry=0, opacity=1)
key(K(9) + 0.2, FULL, 'linear', ry=0, opacity=1)
key(K(10), MAIN, 'ease')
punch(K(11), MAIN)
key(K(14), MAIN, 'linear')
punch(K(16), MAIN, 0.06)
key(K(17), MAIN, 'linear')
key(K(21), MAIN, 'linear')
key(K(21) + 0.5, LCDZ, 'out')                  # ミス → 液晶の「1コマ早い」に寄る
key(K(24), LCDZ, 'linear')
key(K(24) + 0.3, MAIN, 'out')                  # 早送り
key(K(32), MAIN, 'linear')
key(K(35), REELS, 'in')                        # ラスト：じわじわ寄る
punch(K(35), REELS, 0.08, back=0.4)
key(K(36) + 0.3, LCDZ, 'out')                  # クリア：液晶へ
key(K(44), frame(1.26, 0.17, 0.38), 'linear')
key(K(44) + 0.35, RANKF, 'out')                # ランキング
key(K(52), frame(1.03, 0.715, 0.572), 'linear')

BASE_OV = dict(volume=0, mask='round', radius=0.03, border=0.004, borderColor='#ffd36b', shadow=True, anim='none')
overlays = []
for s in segs:
    ov = dict(media=s['media'], start=round(s['T0'], 4), **{'in': round(s['a'], 4), 'out': round(s['b'], 4)},
              speed=round(s['speed'], 5), **BASE_OV)
    if s['sel'] == 'hook':
        i = len(overlays)
        # 少し大きく傾けた絵から戻す。上端は MAIN と同じ高さに留めて、字幕の帯にかからないように
        a = dict(MAIN); top = MAIN['y'] - MAIN['w'] * HR / 2
        z = dict(w=1.12, x=0.5, y=round(top + 1.12 * HR / 2, 4), rotation=(-1.5 if i % 2 else 1.5))
        ov.update(x=z['x'], y=z['y'], w=z['w'], rotation=z['rotation'],
                  keys=[dict(t=0, **z), dict(t=0.3, ease='out', rotation=0, **a)])
    else:
        ks = cam_keys(s['T0'], s['T1'])
        ov.update({p: ks[0][p] for p in ks[0] if p != 't'})
        if len(ks) > 1: ov['keys'] = ks
    overlays.append(ov)

# ---------- 音 ----------
SKIP = {'se_fanfare_big', 'se_best'}
audios = []
def sfx(t, preset, vol=0.45, **p):
    audios.append(dict(start=round(t, 4), sfx=dict(preset=preset, **p), volume=vol))

media = {'play': {'name': 'play.webm'}, 'rank': {'name': 'rank.webm'}, 'bgm': {'name': 'bgm_big.mp3'}}
os.makedirs(MEDIA, exist_ok=True)
shutil.copy(os.path.join(ROOT, 'audio', 'bgm_big.mp3'), MEDIA)
SE_VOL = 0.85
for s in segs:
    tk = takes[s['media']]
    for e in tk['sounds']:
        if e['name'] in SKIP or not (s['a'] - 1e-6 <= e['t'] < s['b'] - 1e-6): continue
        if s['sel'] == 'ff' and e['name'] not in ('se_bita_ok', 'se_bita_ng'): continue
        T = s['T0'] + (e['t'] - s['a']) / s['speed']
        vol = gains[e['name']].get('gain', 1) * SE_VOL * (0.4 if s['sel'] == 'ff' else 1)
        if e['name'] not in media:
            media[e['name']] = {'name': gains[e['name']]['file']}
            shutil.copy(os.path.join(ROOT, 'audio', gains[e['name']]['file']), MEDIA)
        audios.append(dict(media=e['name'], start=round(T, 4), volume=round(vol, 3), fadeOut=0))

# BGM：最初からラスト 1 回の前まで → クリアの余韻 → ランキングで再開
audios.append(dict(media='bgm', start=OFF, **{'in': 0, 'out': K(32) - OFF}, volume=0.5, fadeIn=0, fadeOut=0.15))
audios.append(dict(media='bgm', start=K(44), **{'in': 0, 'out': END - K(44)}, volume=0.5, fadeIn=0.03, fadeOut=1.6))

sfx(K(4) - 0.32, 'whoosh', 0.35, length=0.6)
sfx(K(8) - 0.12, 'whooshheavy', 0.35, length=0.7)
sfx(K(21), 'glitch', 0.35, length=0.6)
sfx(K(24), 'swipe', 0.35)
sfx(K(29), 'riser', 0.35, length=1.2)
sfx(K(32), 'heartbeat', 0.6)
sfx(K(34), 'heartbeat', 0.6)
sfx(K(36), 'boom', 0.5, length=1.2)
sfx(K(42), 'revswell', 0.35, length=0.8)
sfx(K(44), 'swipe', 0.35)
sfx(K(52), 'impact', 0.5)
sfx(K(52), 'shakin', 0.3)
sfx(K(54) + 0.2, 'kiran', 0.35)

# ---------- テロップ ----------
CAP = dict(size=0.064, color='#ffffff', stroke='#1a0b36', strokeWidth=0.2, glow=dict(color='#9b4dff', size=0.4), anim='pop')
GOLD = dict(color='gradient:gold', stroke='#3a1800', strokeWidth=0.18, strokes=[dict(color='#ffffff', width=0.3)],
            glow=dict(color='#ffb300', size=0.45), anim='pop')
TOP = 0.1
texts = []
def cap(text, k0, k1, y=TOP, **kw):
    texts.append(dict(text=text, start=round(K(k0) if isinstance(k0, (int, float)) else k0, 4),
                      end=round(K(k1), 4), x=kw.pop('x', 0.5), y=y, **{**CAP, **kw}))
def gold(text, k0, k1, y=TOP, **kw):
    texts.append(dict(text=text, start=round(K(k0), 4), end=round(K(k1), 4), x=kw.pop('x', 0.5), y=y,
                      **{**CAP, **GOLD, **kw}))

# つかみ
cap('ビタ押し、できる？', -0.3, 4, size=0.07, anim='none')   # 最初のコマ（サムネイル）から出しておく
for i, (h, reel) in enumerate(hooks):
    rx = [0.18, 0.5, 0.82][reel]
    px, py = at(MAIN, rx + (0.2 if reel < 2 else -0.2), 0.58)
    texts.append(dict(text='ビタッ', start=round(K(i), 4), end=round(K(i + 1) - 0.02, 4), x=round(px, 3), y=round(py, 3),
                      **{**CAP, **GOLD, 'size': 0.085, 'rotation': -10 if i % 2 == 0 else 8}))
# 1〜3 ゲーム目
cap('ミッションが出たら', 8.6, 11)
gold('指定の段に ビタ押し！', 11, 14, size=0.07)
cap('7の色も段も 毎回ランダム', 14, 17, size=0.06)
cap('1コマでもズレたら…', 17, 21)
texts.append(dict(text='失敗！', start=K(21), end=K(24), x=0.5, y=0.67, size=0.13, color='#ff3b5c', stroke='#2a0010',
                  strokeWidth=0.16, strokes=[dict(color='#ffffff', width=0.26)], glow=dict(color='#ff0040', size=0.5),
                  anim='pop', rotation=-6))
# 早送り
cap('10回成功するまでの', 24, 28)
gold('ゲーム数とタイムで勝負！', 28, 32, size=0.066)
texts.append(dict(text='▶▶ ×4', start=K(24), end=K(32), x=0.5, y=0.905, size=0.05, style='label', anim='pop'))
# ラスト・クリア
cap('ラスト1回…！', 32, 34.4, size=0.07)        # 寄り切る前に消す（筐体の上端とかぶらないように）
gold('あなたの記録は？', 38, 44, y=0.085, size=0.075)
# ランキング
cap('全国ランキングで', 44.3, 52, y=0.075, size=0.056)
gold('1位をめざせ！', 45.5, 52, y=0.165, size=0.095)
# エンドカード
gold('ビタ押しチャレンジ', 53, 64, y=0.475, size=0.078)
cap('ブラウザで今すぐ遊べる！', 54, 64, y=0.6, size=0.05, glow=None, strokeWidth=0.16)
texts.append(dict(text=URL, start=K(54.5), end=END, x=0.5, y=0.68, size=0.048, font='mono', color='#ffe27a',
                  bg='rgba(25,10,60,0.85)', stroke=None, anim='fade'))
cap('無料・インストール不要', 55, 64, y=0.755, size=0.034, color='#d9d2ff', glow=None, strokeWidth=0.14, anim='fade')

# ---------- 背景・エフェクト ----------
gens = [
    dict(type='aurora', start=0, end=END, z='back', opacity=0.6, params=dict(dark=0.85, soft=1.2),
         colors=['#0a0620', '#2a1260', '#5a1f8a', '#13306a']),
    dict(type='stars', start=0, end=END, z='back', opacity=0.9, params=dict(count=2200, warp=0.35)),
    dict(type='stars', start=K(24), end=K(32), z='back', opacity=0.9, params=dict(count=1800, warp=2.6), anim='fade'),
    dict(type='particletext', start=K(52) - 0.5, end=END, z='top', blend='add', y=0.37,
         params=dict(text='COMET RUSH', size=0.16, count=11000, inDur=1.0, outDur=0, glow=0.9, mode='burst'),
         colors=['#ffffff', '#ffe9a8', '#ffc43d', '#ff8a3d']),
    dict(type='stars', start=K(52), end=END, z='back', opacity=1, params=dict(count=2600, warp=1.4), anim='fade'),
]

effects = [
    dict(type='bloom', start=K(4) - 0.3, end=K(8), intensity=0.18, params=dict(threshold=0.8)),    # 光らせるのはタイトルとエンドだけ
    dict(type='bloom', start=K(52) - 0.3, end=END, intensity=0.22, params=dict(threshold=0.72)),
    dict(type='grade', start=0, end=END, intensity=0.18, params=dict(preset='vivid')),
    dict(type='vignette', start=0, end=END, intensity=0.32),
    dict(type='grain', start=0, end=END, intensity=0.06),
]
def fx(type, t0, t1, intensity, on=None, **params):
    e = dict(type=type, start=round(t0, 4), end=round(t1, 4), intensity=intensity)
    if on or type == 'shockwave': e['on'] = on or 'video'      # ゆがみは映像だけ（字幕は崩さない）
    if e.get('on') == 'all': del e['on']
    if params: e['params'] = params
    effects.append(e)

for i, (h, reel) in enumerate(hooks):                       # つかみ：当たりごとに光る
    cx, cy = at(MAIN, [0.18, 0.5, 0.82][reel], 0.47)
    fx('flash', K(i), K(i) + 0.22, 0.22)
    fx('shockwave', K(i), K(i) + 0.5, 0.5, cx=round(cx, 3), cy=round(cy, 3))
fx('zoomblur', K(4) - 0.2, K(4) + 0.25, 0.9)                # つかみ → タイトル
fx('flash', K(4), K(4) + 0.3, 0.35)
fx('zoomblur', K(8) - 0.15, K(8) + 0.25, 0.8)              # タイトル → 1 ゲーム目
for k, reel, fr in [(11, 1, MAIN), (16, 2, MAIN)]:            # 成功
    cx, cy = at(fr, [0.18, 0.5, 0.82][reel], 0.47)
    fx('flash', K(k), K(k) + 0.3, 0.3)
    fx('shockwave', K(k), K(k) + 0.8, 0.7, cx=round(cx, 3), cy=round(cy, 3))
fx('glitch', K(21), K(21) + 0.55, 0.8)                     # 失敗
fx('rgbsplit', K(21), K(21) + 0.7, 0.7)
fx('shake', K(21), K(21) + 0.45, 0.6)
fx('zoomblur', K(24) - 0.1, K(24) + 0.3, 0.7)               # 早送り
fx('vignette', K(32), K(36), 0.5)                          # ラスト：周りを暗く
cx, cy = at(REELS, 0.18, 0.30)
fx('flash', K(35), K(35) + 0.3, 0.35)
fx('shockwave', K(35), K(35) + 0.8, 0.8, cx=round(cx, 3), cy=round(cy, 3))
fx('flash', K(36), K(36) + 0.5, 0.5)                       # クリア
fx('zoomblur', K(36) - 0.05, K(36) + 0.35, 0.8)
fx('confetti', K(36), K(42), 0.75)
fx('zoomblur', K(44) - 0.1, K(44) + 0.3, 0.7)               # ランキング
fx('sparkle', K(45.5), K(52), 0.5)
fx('flash', K(52), K(52) + 0.45, 0.55)                     # エンド
fx('zoomblur', K(52) - 0.2, K(52) + 0.3, 0.8)
fx('sparkle', K(53), END, 0.45)


# ---------- タイトル（2 小節）：ゲームのタイトル画面をそのまま撮ったもの ----------
# 彗星が横切って COMET が 1 文字ずつ灯り、RUSH が落ちてくる（ゲームの登場アニメーション）。
# ロゴに寄った絵で始めて、RUSH の着地を 2 拍目に合わせる → 引いてタイトル画面全体（メニューがせり上がる）
# → スタートに寄って押す → 1 ゲーム目へ。
title = takes['title']
TMK = {m['name']: m for m in title['marks']}
RECT = TMK['tapStart']['rects']
assert abs(title['width'] / title['height'] - 1080 / 2214) < 0.002, 'タイトル画面もゲームと同じ縦横比で撮る'
# 登場アニメーションの時刻（css の .intro と合わせる。撮りはじめ＝登場アニメーションの始まり）
I0 = TMK['intro']['t']
SLAM = I0 + 0.74 + 0.36 * 0.45                 # RUSH が着地（spSlam：0.74 秒から 0.36 秒、45% で着地）
COMET0 = I0 + 0.15                             # 彗星が飛びはじめる
POPS = [I0 + 0.32 + i * 0.075 + 0.05 for i in range(5)]   # COMET の文字が灯る
SUB, SEVEN = I0 + 0.98 + 0.08, I0 + 1.08 + 0.15            # サブタイトル・赤7 青7
T_IN = round(SLAM - 2 * BEAT, 4)               # 2 拍目に RUSH が着地するように、ここから使う
TAP = next(m['t'] for m in title['marks'] if m['name'] == 'tapStart')
def tt(t): return round(TT(0) + t - T_IN, 4)   # タイトル映像の時刻 → PV の時刻
assert T_IN >= 0 and tt(TAP) < TT(TITLE) - 0.3, (T_IN, tt(TAP))

def cover(fr):
    """重ねた映像が画面からはみ出さない（端に背景が見えない）ように位置を寄せる"""
    w, h = fr['w'], fr['w'] * HR
    fr = dict(fr)
    fr['x'] = round(min(max(fr['x'], 1 - w / 2), w / 2), 4)
    fr['y'] = round(min(max(fr['y'], 1 - h / 2), h / 2), 4)
    return fr

LG, BT = RECT['.spLogo'], RECT['#bNew']
RUSH_FY = LG['fy'] + 0.218 * LG['fh']           # RUSH の行のまんなか（ロゴの高さの 72% のところ）
T_LOGO = cover(frame(1.3, LG['fy'], 0.37))
T_LOGO2 = cover(frame(1.36, LG['fy'], 0.37))
T_FULL = cover(frame(1.0, 0.5, 0.5))
T_FULL2 = cover(frame(1.04, 0.5, 0.5))
T_BTN = cover(frame(1.16, BT['fy'], 0.6))
tk = []
def tkey(t, fr, ease='ease'): tk.append(dict(t=round(t - TT(0), 4), ease=ease, **{p: fr[p] for p in ('x', 'y', 'w')}))
tkey(TT(0), T_LOGO)
tkey(TT(2), T_LOGO2, 'linear')                                 # じわじわ寄って
tkey(TT(2) + 0.07, cover(frame(1.36 * 1.06, LG['fy'], 0.37)), 'out')   # RUSH の着地でドン
tkey(TT(2) + 0.5, T_LOGO2)
tkey(tt(SUB) + 0.25, T_LOGO2, 'linear')
tkey(TT(4.3), T_FULL)                                          # 引いて全体（メニューがせり上がる）
tkey(TT(5.8), T_FULL2, 'linear')
tkey(tt(TAP) - 0.05, T_BTN)                                    # スタートに寄って押す
tkey(TT(TITLE) - 0.002, cover(frame(1.2, BT['fy'], 0.6)), 'linear')
media['title'] = {'name': 'title.webm'}
overlays.append(dict(media='title', start=TT(0), **{'in': T_IN, 'out': round(T_IN + TITLE * BEAT, 4)}, speed=1,
                     volume=0, mask='none', border=0, shadow=False, anim='none', **{p: tk[0][p] for p in ('x', 'y', 'w')}, keys=tk))

_, rush_y = at(T_LOGO2, 0.5, RUSH_FY)
fx('shockwave', TT(2), TT(2) + 0.9, 0.5, cx=0.5, cy=round(rush_y, 3))   # RUSH を叩きつける（光るのはゲームの画面のほう）
fx('zoomblur', TT(2) - 0.05, TT(2) + 0.2, 0.45, on='video')
fx('lightleak', TT(2), TT(4), 0.25)
fx('sparkle', TT(3), TT(TITLE), 0.35)

sfx(tt(COMET0) - 0.05, 'whooshheavy', 0.5, length=0.9)
for i, t in enumerate(POPS):
    sfx(tt(t), 'blip', 0.28, pitch=[0, 2, 4, 7, 9][i])
sfx(TT(2), 'impact', 0.6)
sfx(TT(2), 'braam', 0.45, length=0.9)
sfx(tt(SUB), 'kiran', 0.35)
sfx(tt(SEVEN), 'shakin', 0.3)
sfx(tt(TAP), 'kettei', 0.45)

project = dict(version=1, name='COMET RUSH PV（X 用）', width=1080, height=1920, fps=30, background='#07041a',
               fadeOut=0.9, media=media, clips=[], overlays=overlays, texts=texts, shapes=shapes, gens=gens, effects=effects,
               audios=audios)
json.dump(project, open(OUT, 'w'), ensure_ascii=False, indent=1)
print(f'{OUT}: {END:.2f} 秒, 映像 {len(overlays)} 本, テロップ {len(texts)}, 音 {len(audios)}')
for s in segs:
    print(f"  {s['media']:4} {s['a']:6.2f}–{s['b']:6.2f} → {s['T0']:5.2f}–{s['T1']:5.2f}  ×{s['speed']:.2f} {s['sel'] or ''}")
