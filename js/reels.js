/*
 * リールの動きと描画。
 * 位置は「中段にあるコマの番号（小数）」c で表す。リールは下向きに回るので c は時間とともに減る。
 * 押した瞬間の c から floor(c) が「押したコマ」。このゲームのリールはすべらないので、そこがそのまま停止位置。
 * 時刻はすべて performance.now() と同じ基準（タッチの event.timeStamp と比べられる）。
 *
 * 見やすさ：スマホの小さな画面でも 7 を追えるように、7（赤・青）は大きく濃く、色の下地つきで描き、
 * ほかの図柄は小さく薄く描く（設定で切りかえ）。窓の上下に「枠上」「枠下」のコマを少しだけ見せる。
 */
import { STRIPS, isSeven, mod } from './strip.js';
import { makeSymbols } from './symbols.js';

const ACCEL = 320; // ms で最高速に
const PEEK = 0.36; // 窓の上下に見せる枠上・枠下（1 コマの高さに対する割合）

export class Reels {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.rpm = 80;
    this.reels = [0, 1, 2].map((i) => ({ i, state: 'stopped', t0: 0, c0: 0, cT: 0, tStop: 0, stopIdx: 4 }));
    this.flash = null; // { kind, t0, dur }
    this.target = null; // ビタ押しの対象リール
    this.targetRow = 0; // 狙う段：-2 枠上・-1 上段・0 中段・1 下段・2 枠下
    this.targetState = null; // null 狙い中 / 'ok' 成功 / 'ng' 失敗
    this.dimOthers = true; // 7 以外の図柄を薄くする
    this.sym = null;
  }

  get speed() { return (this.rpm * STRIPS[0].length) / 60000; } // コマ / ms

  resize(cssW, cssH, dpr) {
    this.W = cssW; this.H = cssH; this.dpr = dpr;
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    const padY = 8;
    this.rowH = (cssH - padY * 2) / (3 + PEEK * 2);
    this.peek = this.rowH * PEEK;
    this.winTop = padY + this.peek;
    const x0 = 16, x1 = cssW - 16, gap = 14;
    this.reelW = (x1 - x0 - gap * 2) / 3;
    this.reelX = [0, 1, 2].map((i) => x0 + i * (this.reelW + gap));
    const sw = Math.min(this.reelW * 0.9, this.rowH * 1.35), sh = this.rowH * 0.96;
    this.symW = sw; this.symH = sh;
    this.sym = makeSymbols(sw * dpr, sh * dpr);
    // 7 以外の図柄の「薄い版」：白黒にしておく（色のある 7 だけが目に入るように）
    this.ghost = {};
    for (const [k, c] of Object.entries(this.sym)) {
      if (isSeven(k)) continue;
      const g = document.createElement('canvas');
      g.width = c.width; g.height = c.height;
      const gx = g.getContext('2d');
      gx.drawImage(c, 0, 0);
      try {
        const d = gx.getImageData(0, 0, g.width, g.height);
        const p = d.data;
        for (let j = 0; j < p.length; j += 4) {
          const y = p[j] * 0.3 + p[j + 1] * 0.59 + p[j + 2] * 0.11;
          p[j] = p[j + 1] = p[j + 2] = 70 + y * 0.45;
        }
        gx.putImageData(d, 0, 0);
      } catch { /* 読めないときは色つきのまま */ }
      this.ghost[k] = g;
    }
  }

  /* ---------- 動き ---------- */

  dist(r, t) {
    const dt = t - r.t0;
    if (dt <= 0) return 0;
    const v = this.speed;
    return dt < ACCEL ? (0.5 * v * dt * dt) / ACCEL : v * (dt - ACCEL / 2);
  }

  posAt(r, t) {
    if (r.state === 'stopped') return r.stopIdx;
    if (r.state === 'stopping' && t >= r.tStop) {
      const u = t - r.tStop;
      const b = u < 90 ? Math.sin((u / 90) * Math.PI) * 0.07 : 0; // 止まるときの小さな揺れ
      return r.cT - b;
    }
    return r.c0 - this.dist(r, t);
  }

  startAll(t) {
    for (const r of this.reels) {
      r.c0 = r.stopIdx;
      r.t0 = t;
      r.state = 'spin';
    }
  }

  /** 最高速に達して停止ボタンが有効か */
  ready(i, t) { const r = this.reels[i]; return r.state === 'spin' && t - r.t0 >= ACCEL; }
  readyAt(i) { return this.reels[i].t0 + ACCEL; }

  /** 時刻 t に中段へ来ていたコマ（押したコマ） */
  baseAt(i, t) { return mod(Math.floor(this.posAt(this.reels[i], t) + 1e-9)); }

  /** 停止。stopIdx は止める位置、tPress は押した時刻 */
  stopAt(i, stopIdx, tPress) {
    const r = this.reels[i];
    const c = this.posAt(r, tPress);
    const fl = Math.floor(c + 1e-9);
    const k = mod(fl - stopIdx);
    r.cT = fl - k;
    // 目標位置に着く時刻（最高速で進む）
    r.tStop = r.t0 + (r.c0 - r.cT) / this.speed + ACCEL / 2;
    r.state = 'stopping';
    r.stopIdx = mod(stopIdx);
    return { slip: k, at: r.tStop };
  }

  update(t) {
    for (const r of this.reels) {
      if (r.state === 'stopping' && t >= r.tStop + 100) r.state = 'stopped';
    }
  }

  isStopped(i) { return this.reels[i].state === 'stopped'; }
  isSpinning(i) { return this.reels[i].state === 'spin'; }

  /* ---------- 描画 ---------- */

  draw(t) {
    const { ctx, dpr, W, H } = this;
    if (!this.sym) return;
    this.update(t);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // リールの奥の黒い枠
    ctx.fillStyle = '#07060d';
    ctx.beginPath();
    ctx.roundRect(6, this.winTop - this.peek - 5, W - 12, this.rowH * 3 + this.peek * 2 + 10, 12);
    ctx.fill();
    for (let i = 0; i < 3; i++) this.drawReel(i, t);
  }

  drawReel(i, t) {
    const { ctx, rowH, peek } = this;
    const r = this.reels[i];
    const x = this.reelX[i], w = this.reelW, y = this.winTop, h = rowH * 3;
    const top = y - peek, full = h + peek * 2;
    const c = this.posAt(r, t);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, top, w, full, 8);
    ctx.clip();
    // 帯
    let light = 1;
    const f = this.flash;
    const flashing = f && t - f.t0 < f.dur;
    if (flashing && f.kind === 'flash') light = Math.floor(((t - f.t0) / f.dur) * 10) % 2 ? 1.25 : 0.35;
    ctx.fillStyle = `hsl(42, 45%, ${Math.min(96, 90 * light)}%)`;
    ctx.fillRect(x, top, w, full);
    if (flashing && f.kind === 'rainbow') {
      ctx.fillStyle = `hsla(${(t / 4 + i * 60) % 360}, 90%, 60%, 0.35)`;
      ctx.fillRect(x, top, w, full);
    }
    // 図柄
    const fl = Math.floor(c);
    const frac = c - fl;
    const blur = r.state === 'spin' || (r.state === 'stopping' && t < r.tStop);
    for (let k = -3; k <= 3; k++) {
      const key = STRIPS[i][mod(fl + k)];
      const cy = y + rowH * 1.5 + (k - frac) * rowH;
      if (cy < top - rowH / 2 || cy > top + full + rowH / 2) continue;
      const seven = isSeven(key);
      const faded = this.dimOthers && !seven;
      if (seven) {
        // 7 の下地（赤 7 は赤、青 7 は青）。回っていても色で見分けられるように
        ctx.fillStyle = key === '7' ? 'rgba(255, 60, 60, 0.24)' : 'rgba(30, 120, 255, 0.26)';
        ctx.fillRect(x, cy - rowH / 2 + 1, w, rowH - 2);
      }
      const sc = faded ? 0.66 : 1;
      const sw = this.symW * sc, sh = this.symH * sc;
      const sx = x + (w - sw) / 2, sy = cy - sh / 2;
      const img = faded ? this.ghost[key] : this.sym[key];
      const a = faded ? 0.42 : 1;
      if (blur) {
        ctx.globalAlpha = a * 0.5;
        ctx.drawImage(img, sx, sy - rowH * 0.12, sw, sh);
        ctx.globalAlpha = a * (seven ? 0.95 : 0.75);
        ctx.drawImage(img, sx, sy, sw, sh);
      } else {
        ctx.globalAlpha = a;
        ctx.drawImage(img, sx, sy, sw, sh);
      }
      ctx.globalAlpha = 1;
    }
    // 窓の外（枠上・枠下）は少し暗く
    ctx.fillStyle = 'rgba(12, 10, 24, 0.42)';
    ctx.fillRect(x, top, w, peek);
    ctx.fillRect(x, y + h, w, peek);
    if (light < 1) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.85, 1 - light)})`;
      ctx.fillRect(x, top, w, full);
    }
    // 円筒の陰
    const g = ctx.createLinearGradient(0, top, 0, top + full);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(0.16, 'rgba(0,0,0,0.06)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.84, 'rgba(0,0,0,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(x, top, w, full);
    ctx.restore();
    // 枠と窓の上下の線
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1b1b24';
    ctx.beginPath();
    ctx.roundRect(x, top, w, full, 8);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20, 16, 36, 0.85)';
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + w, y);
    ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h);
    ctx.stroke();
    if (this.target === i) this.drawTarget(i, t);
  }

  /** ビタ押しの対象リールと、狙う段の目印 */
  drawTarget(i, t) {
    const { ctx, rowH, peek } = this;
    const x = this.reelX[i], w = this.reelW, y = this.winTop, h = rowH * 3;
    const top = y - peek, full = h + peek * 2;
    const st = this.targetState;
    const a = st ? 1 : 0.5 + 0.5 * Math.sin(t / 90);
    const col = st === 'ok' ? [255, 214, 50] : st === 'ng' ? [150, 150, 170] : [255, 220, 60];
    const rgba = (al) => `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${al})`;
    ctx.save();
    if (!st) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = rgba(0.4 + a * 0.6);
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.roundRect(x - 3, top - 3, w + 6, full + 6, 10);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // 狙う段のマス
    const row = this.targetRow;
    const ry = row === -2 ? top : row === 2 ? y + h : y + rowH * (1 + row);
    const rh = Math.abs(row) === 2 ? peek : rowH;
    ctx.lineWidth = 3;
    ctx.strokeStyle = st === 'ng' ? 'rgba(255, 90, 90, 0.95)' : rgba(0.55 + a * 0.45);
    ctx.beginPath();
    ctx.roundRect(x + 2, ry + 1.5, w - 4, rh - 3, 6);
    ctx.stroke();
    // 左右の矢印
    if (!st) {
      const my = ry + rh / 2;
      ctx.fillStyle = rgba(0.6 + a * 0.4);
      ctx.beginPath(); ctx.moveTo(x - 1, my); ctx.lineTo(x - 11, my - 8); ctx.lineTo(x - 11, my + 8); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + w + 1, my); ctx.lineTo(x + w + 11, my - 8); ctx.lineTo(x + w + 11, my + 8); ctx.fill();
    }
    ctx.restore();
  }
}
