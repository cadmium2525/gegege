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


# ---------- タイトル（2 小節）----------
# 彗星（ゲームの図柄）が左から右へ横切り、通ったところから COMET の文字が 1 つずつ灯る。
# 抜けた瞬間に RUSH を叩きつけ、サブタイトル → 赤7・青7 がくるっと出る。ゆっくり寄りながら光を回す。
import math
shapes = []
for k in ('7', 'U', 'M'):
    f = f'sym_{k}.png'
    if not os.path.exists(os.path.join(MEDIA, f)):
        print(f'注意: {f} がない（node tools/pv/symbols.cjs {MEDIA} で書き出す）', file=sys.stderr)
    media[f'sym{k}'] = {'name': f}

ADV = {'C': 0.667, 'O': 0.786, 'M': 0.877, 'E': 0.630, 'T': 0.640}   # Noto Sans CJK Black の字幅（em）
LOGO_Y, LOGO_S, SP = 0.335, 0.215, 0.035                              # COMET の行・大きさ・字間（em）
RUSH_Y, RUSH_S = 0.478, 0.265
total = sum(ADV.values()) + SP * 4
letters, cx = [], 0.5 - total * LOGO_S / 2
for ch in 'COMET':
    letters.append((ch, cx + ADV[ch] * LOGO_S / 2)); cx += (ADV[ch] + SP) * LOGO_S

# 彗星の通り道（星の中心）。直線・等速で、文字の真ん中を通ったときにその文字が灯る
FLY = TT(2) - TT(0)
P0, P1 = (-0.14, LOGO_Y - 0.045), (1.16, LOGO_Y - 0.085)   # 文字の上端をかすめる（尾が文字に隠れない）
ang = math.degrees(math.atan2((P1[1] - P0[1]) * 1920, (P1[0] - P0[0]) * 1080))   # 進む向き（画面の上で、度）
CW = 0.68                                                    # 彗星の画像の幅（画面の幅に対する割合。星が文字と同じくらいの大きさ）
dw, dh = CW * 1080, CW * 1080 * 640 / 920
rot = ang + 180 - math.degrees(math.atan2(-0.48 * 0.88 * 640, -0.56 * 0.88 * 920))  # 尾が後ろを向くように回す
ox, oy = (0.6056 - 0.5) * dw, (0.5704 - 0.5) * dh            # 画像の中心から星の中心まで（px）
r = math.radians(rot)
ox, oy = ox * math.cos(r) - oy * math.sin(r), ox * math.sin(r) + oy * math.cos(r)
def comet_center(p): return round(p[0] - ox / 1080, 4), round(p[1] - oy / 1920, 4)
c0, c1 = comet_center(P0), comet_center(P1)
overlays.append(dict(media='symM', start=TT(0), **{'in': 0, 'out': FLY}, x=c0[0], y=c0[1], w=CW, rotation=round(rot, 2),
                     mask='none', border=0, shadow=False, anim='none', keys=[dict(t=0), dict(t=FLY, x=c1[0], y=c1[1], ease='linear')]))
# 長い光の尾（図形。星の少し後ろで終わるようにして、星の上には重ねない）
ux, uy = math.cos(math.radians(ang)), math.sin(math.radians(ang))
star_r = 0.2112 * dh                                          # 星の半径（px）
for L, Hh, op, cols in [(1.0, 0.075, 0.35, ['rgba(90,150,255,0)', 'rgba(110,170,255,0.45)', 'rgba(255,236,190,0.9)']),
                        (0.85, 0.022, 0.95, ['rgba(140,210,255,0)', 'rgba(170,225,255,0.7)', '#ffffff'])]:
    def tail(p):
        bx, by = p[0] * 1080 - ux * star_r * 0.5, p[1] * 1920 - uy * star_r * 0.5      # 尾の先（星側）
        return round((bx - ux * L * 1080 / 2) / 1080, 4), round((by - uy * L * 1080 / 2) / 1920, 4)
    a0, a1 = tail(P0), tail(P1)
    shapes.append(dict(kind='round', start=TT(0), end=TT(0) + FLY, x=a0[0], y=a0[1], w=L, h=Hh, radius=0.5,
                       rotation=round(ang, 2), fill=dict(colors=cols, angle=0), opacity=op, anim='none',
                       keys=[dict(t=0), dict(t=FLY, x=a1[0], y=a1[1], ease='linear')]))

LOGO = dict(font='gothic', color='gradient:gold', stroke='#4a2a00', strokeWidth=0.07, strokes=[dict(color='#ffffff', width=0.16)],
            extrude=dict(depth=0.09, color='#7a3d00', angle=120), glow=dict(color='#ff9d00', size=0.2), anim='none')
LEAD = 0.07          # 星が文字を少し追い越してから灯す（星が文字の下に隠れないように）
HOLD = TT(TITLE) - TT(2)
def grow(t0):        # 出たあと、タイトルの終わりまでゆっくり大きくなる（寄っていく感じ）
    return dict(t=round(TT(TITLE) - t0, 4), scale=1.045, ease='linear')
pops = []
for i, (ch, x) in enumerate(letters):
    t = TT(0) + (x + LEAD - P0[0]) / (P1[0] - P0[0]) * FLY
    pops.append(t)
    texts.append(dict(text=ch, start=round(t, 4), end=TT(TITLE) + 0.1, x=round(x, 4), y=LOGO_Y, size=LOGO_S, **LOGO,
                      keys=[dict(t=0, scale=0.2, opacity=0), dict(t=0.08, scale=1.28, opacity=1, ease='out'),
                            dict(t=0.26, scale=1, ease='ease'), grow(t)]))
texts.append(dict(text='RUSH', start=TT(2), end=TT(TITLE) + 0.1, x=0.5, y=RUSH_Y, size=RUSH_S, font='gothic',
                  color=dict(colors=['#ffffff', '#bfe8ff', '#3f9dff', '#1b4fd8'], angle=90), stroke='#06173d', strokeWidth=0.07,
                  strokes=[dict(color='#ffffff', width=0.16)], extrude=dict(depth=0.1, color='#0a2a7a', angle=120),
                  glow=dict(color='#3aa8ff', size=0.22), anim='none',
                  keys=[dict(t=0, scale=3.4, opacity=0, rotation=-7), dict(t=0.12, scale=0.93, opacity=1, rotation=0, ease='in'),
                        dict(t=0.3, scale=1, ease='out'), grow(TT(2))]))
texts.append(dict(text='ビタ押しチャレンジ', start=TT(3), end=TT(TITLE) + 0.1, x=0.5, y=0.598, **{**CAP, **GOLD, 'size': 0.074,
                  'anim': 'none', 'glow': dict(color='#ffb300', size=0.22)}, keys=[dict(t=0, scale=1.7, opacity=0), dict(t=0.16, scale=1, opacity=1, ease='out'), grow(TT(3))]))
texts.append(dict(text='狙った1コマに、7を止めろ。', start=TT(4.5), end=TT(TITLE) + 0.1, x=0.5, y=0.664, size=0.04,
                  color='#ffffff', stroke='#1a0b36', strokeWidth=0.16, anim='typewriter', typeSpeed=22))
for i, (k, x) in enumerate([('7', 0.3), ('U', 0.7)]):
    overlays.append(dict(media=f'sym{k}', start=TT(4) + i * 0.1, **{'in': 0, 'out': TT(TITLE) - TT(4) - i * 0.1 + 0.1},
                         x=x, y=0.775, w=0.3, mask='none', border=0, shadow=False, anim='none', loop='float',
                         keys=[dict(t=0, ry=90, scale=0.5, opacity=0), dict(t=0.4, ry=0, scale=1, opacity=1, ease='back')]))
# 光の帯がロゴを横切る（キラッ）
shapes.append(dict(kind='rect', start=TT(5.5), end=TT(5.5) + 0.5, x=-0.1, y=0.42, w=0.09, h=0.62, rotation=18,
                   fill=dict(colors=['rgba(255,255,255,0)', 'rgba(255,250,225,0.5)', 'rgba(255,255,255,0)'], angle=0),
                   anim='none', keys=[dict(t=0), dict(t=0.5, x=1.1, ease='ease')]))

stars_title = dict(type='stars', start=TT(0), end=TT(2.5), z='back', opacity=1, params=dict(count=2600, warp=3.2), anim='fade')
gens.append(stars_title)
fx('dirblur', TT(0), TT(0) + FLY, 0.35, on='video', angle=round(ang, 1))   # 彗星の速さ（文字はぼかさない）
fx('flash', TT(2), TT(2) + 0.25, 0.4)                                # RUSH を叩きつける
fx('shockwave', TT(2), TT(2) + 0.9, 0.55, on='all', cx=0.5, cy=RUSH_Y)
fx('zoomblur', TT(2) - 0.05, TT(2) + 0.2, 0.5, on='video')
fx('godrays', TT(2), TT(TITLE), 0.32, cx=0.5, cy=0.4)
fx('lightleak', TT(2), TT(4), 0.3)
fx('sparkle', TT(3), TT(TITLE), 0.45)

sfx(TT(0), 'whooshheavy', 0.5, length=1.1)
for i, t in enumerate(pops):
    sfx(t, 'blip', 0.28, pitch=[0, 2, 4, 7, 9][i])
sfx(TT(2), 'impact', 0.6)
sfx(TT(2), 'braam', 0.45, length=0.9)
sfx(TT(3), 'kiran', 0.35)
sfx(TT(4), 'shakin', 0.3)
sfx(TT(5.5), 'sparkle', 0.25)

project = dict(version=1, name='COMET RUSH PV（X 用）', width=1080, height=1920, fps=30, background='#07041a',
               fadeOut=0.9, media=media, clips=[], overlays=overlays, texts=texts, shapes=shapes, gens=gens, effects=effects,
               audios=audios)
json.dump(project, open(OUT, 'w'), ensure_ascii=False, indent=1)
print(f'{OUT}: {END:.2f} 秒, 映像 {len(overlays)} 本, テロップ {len(texts)}, 音 {len(audios)}')
for s in segs:
    print(f"  {s['media']:4} {s['a']:6.2f}–{s['b']:6.2f} → {s['T0']:5.2f}–{s['T1']:5.2f}  ×{s['speed']:.2f} {s['sel'] or ''}")
