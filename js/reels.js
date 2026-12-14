/*
 * リールの動きと描画。
 * 位置は「中段にあるコマの番号（小数）」c で表す。リールは下向きに回るので c は時間とともに減る。
 * 押した瞬間の c から floor(c) が「押したコマ」、そこから台がすべらせた先が停止位置。
 * 時刻はすべて performance.now() と同じ基準（タッチの event.timeStamp と比べられる）。
 */
import { N, STRIPS, LINES } from './machine.js';
import { makeSymbols, comet, FONT } from './symbols.js';

const ACCEL = 320; // ms で最高速に
const mod = (a) => ((a % N) + N) % N;

export class Reels {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.rpm = 80;
    this.reels = [0, 1, 2].map((i) => ({ i, state: 'stopped', c: 1 + i * 7, t0: 0, c0: 0, cT: 0, tStop: 0, stopIdx: 1 + i * 7 }));
    this.lamp = 0; // 告知ランプ（0 消灯 / 1 点灯）
    this.lampFlash = 0;
    this.flash = null; // { kind, t0, dur }
    this.lines = null; // { lines, t0 }
    this.nav = null; // { first }
    this.target = null; // ビタ押しの対象リール
    this.targetRow = 0; // 狙う段：-1 上段・0 中段・1 下段・2 枠下
    this.dim = false;
    this.sym = null;
  }

  get speed() { return (this.rpm * N) / 60000; } // コマ / ms

  resize(cssW, cssH, dpr) {
    this.W = cssW; this.H = cssH; this.dpr = dpr;
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    this.navH = 30;
    this.lampW = 54;
    const top = this.navH + 4, bottom = cssH - 6;
    this.rowH = (bottom - top) / 3;
    this.reelTop = top;
    const x0 = this.lampW + 6, x1 = cssW - 8, gap = 8;
    this.reelW = (x1 - x0 - gap * 2) / 3;
    this.reelX = [0, 1, 2].map((i) => x0 + i * (this.reelW + gap));
    const sw = Math.min(this.reelW * 0.92, this.rowH * 1.35), sh = this.rowH * 0.98;
    this.symW = sw; this.symH = sh;
    this.sym = makeSymbols(sw * dpr, sh * dpr);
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
    if (r.state === 'stopping') {
      if (t >= r.tStop) {
        const u = t - r.tStop;
        const b = u < 90 ? Math.sin((u / 90) * Math.PI) * 0.07 : 0; // 止まるときの小さな揺れ
        return r.cT - b;
      }
    }
    return r.c0 - this.dist(r, t);
  }

  startAll(t) {
    for (const r of this.reels) {
      r.c0 = r.stopIdx;
      r.t0 = t;
      r.state = 'spin';
    }
    this.lines = null;
  }

  /** 最高速に達して停止ボタンが有効か */
  ready(i, t) { const r = this.reels[i]; return r.state === 'spin' && t - r.t0 >= ACCEL; }

  /** 時刻 t に中段へ来ていたコマ（押したコマ） */
  baseAt(i, t) { return mod(Math.floor(this.posAt(this.reels[i], t) + 1e-9)); }

  /** 停止。stopIdx は停止制御が決めた位置、tPress は押した時刻 */
  stopAt(i, stopIdx, tPress) {
    const r = this.reels[i];
    const c = this.posAt(r, tPress);
    const fl = Math.floor(c + 1e-9);
    const k = mod(fl - stopIdx);
    r.cT = fl - k;
    // 目標位置に着く時刻（最高速で進む）
    const v = this.speed;
    r.tStop = r.t0 + (r.c0 - r.cT) / v + ACCEL / 2;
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
    this.drawLamp(t);
    this.drawNav(t);
    for (let i = 0; i < 3; i++) this.drawReel(i, t);
    this.drawLines(t);
  }

  drawReel(i, t) {
    const { ctx } = this;
    const r = this.reels[i];
    const x = this.reelX[i], y = this.reelTop, w = this.reelW, h = this.rowH * 3;
    const c = this.posAt(r, t);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.clip();
    // 帯
    let light = 1;
    const f = this.flash;
    if (f && t - f.t0 < f.dur) {
      const u = (t - f.t0) / f.dur;
      if (f.kind === 'flash') light = Math.floor(u * 10) % 2 ? 1.25 : 0.35;
      else if (f.kind === 'black') light = 0.12;
      else if (f.kind === 'rainbow') light = 1.1;
    }
    if (this.dim) light *= 0.45;
    ctx.fillStyle = `hsl(42, 45%, ${Math.min(96, 90 * light)}%)`;
    ctx.fillRect(x, y, w, h);
    if (f && f.kind === 'rainbow' && t - f.t0 < f.dur) {
      ctx.fillStyle = `hsla(${(t / 4 + i * 60) % 360}, 90%, 60%, 0.35)`;
      ctx.fillRect(x, y, w, h);
    }
    // 図柄
    const fl = Math.floor(c);
    const frac = c - fl;
    const blur = r.state === 'spin' || (r.state === 'stopping' && t < r.tStop);
    for (let k = -2; k <= 2; k++) {
      const idx = mod(fl + k);
      const cy = y + this.rowH * 1.5 + (k - frac) * this.rowH;
      const img = this.sym[STRIPS[i][idx]];
      const sx = x + (w - this.symW) / 2, sy = cy - this.symH / 2;
      if (blur) {
        ctx.globalAlpha = 0.55;
        ctx.drawImage(img, sx, sy - this.rowH * 0.12, this.symW, this.symH);
        ctx.globalAlpha = 0.75;
        ctx.drawImage(img, sx, sy, this.symW, this.symH);
        ctx.globalAlpha = 1;
      } else ctx.drawImage(img, sx, sy, this.symW, this.symH);
    }
    // 消灯・暗転
    if (light < 1) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.85, 1 - light)})`;
      ctx.fillRect(x, y, w, h);
    }
    // 円筒の陰
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.18, 'rgba(0,0,0,0.08)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.82, 'rgba(0,0,0,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    // 枠
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1b1b24';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.stroke();
    // ビタ押しの対象
    if (this.target === i) {
      const a = 0.5 + 0.5 * Math.sin(t / 90);
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(255, 220, 60, ${0.4 + a * 0.6})`;
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 8);
      ctx.stroke();
      ctx.shadowBlur = 0;
      // 狙う段の目印（枠下は枠の下の縁に、下向きの矢印）
      ctx.fillStyle = `rgba(255, 220, 60, ${0.5 + a * 0.4})`;
      const row = this.targetRow || 0;
      if (row <= 1) {
        const my = y + this.rowH * (1.5 + row);
        ctx.beginPath(); ctx.moveTo(x - 1, my - 7); ctx.lineTo(x + 9, my); ctx.lineTo(x - 1, my + 7); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x + w + 1, my - 7); ctx.lineTo(x + w - 9, my); ctx.lineTo(x + w + 1, my + 7); ctx.fill();
      } else {
        const by = y + h - 3;
        ctx.fillRect(x + 4, by, w - 8, 3);
        for (const cx of [x + w * 0.22, x + w * 0.78]) {
          ctx.beginPath(); ctx.moveTo(cx - 8, by - 12); ctx.lineTo(cx + 8, by - 12); ctx.lineTo(cx, by - 2); ctx.fill();
        }
        ctx.font = `900 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText('枠下', x + w / 2, by - 2);
        ctx.fillText('枠下', x + w / 2, by - 2);
      }
    }
  }

  drawLines(t) {
    if (!this.lines) return;
    const { ctx } = this;
    const u = t - this.lines.t0;
    if (Math.floor(u / 220) % 2) return;
    ctx.save();
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.lines.color || 'rgba(255,60,60,0.85)';
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = 8;
    for (const li of this.lines.lines) {
      const L = LINES[li];
      ctx.beginPath();
      L.forEach((row, i) => {
        const x = this.reelX[i] + this.reelW / 2, y = this.reelTop + this.rowH * (row + 0.5);
        if (i === 0) ctx.moveTo(x - this.reelW * 0.45, y);
        ctx.lineTo(x, y);
        if (i === 2) ctx.lineTo(x + this.reelW * 0.45, y);
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  drawNav(t) {
    const { ctx } = this;
    if (!this.nav) return;
    const order = this.nav.order;
    for (let i = 0; i < 3; i++) {
      const n = order.indexOf(i) + 1;
      const x = this.reelX[i] + this.reelW / 2, y = this.navH / 2 + 2;
      const first = n === 1;
      const stopped = this.reels[i].state !== 'spin';
      ctx.save();
      ctx.globalAlpha = stopped ? 0.25 : 1;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = first ? `hsl(${(t / 3) % 360}, 90%, 55%)` : '#334';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `900 17px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n), x, y + 1);
      if (first && !stopped) {
        const bob = Math.sin(t / 110) * 3;
        ctx.beginPath();
        ctx.moveTo(x - 9, y + 16 + bob); ctx.lineTo(x + 9, y + 16 + bob); ctx.lineTo(x, y + 24 + bob);
        ctx.fillStyle = '#ffe14d';
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawLamp(t) {
    const { ctx } = this;
    const x = 4, y = this.reelTop, w = this.lampW - 6, h = this.rowH * 3;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fillStyle = '#07070d';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2a2a3a';
    ctx.stroke();
    const on = this.lamp > 0;
    const cx = x + w / 2, cy = y + h / 2;
    const sz = w * 1.05;
    ctx.translate(cx - sz / 2, cy - sz / 2);
    if (on) {
      const pulse = 0.75 + 0.25 * Math.sin(t / 120);
      ctx.globalAlpha = 1;
      const halo = ctx.createRadialGradient(sz / 2, sz / 2, 2, sz / 2, sz / 2, sz);
      halo.addColorStop(0, `rgba(255,230,120,${0.7 * pulse})`);
      halo.addColorStop(1, 'rgba(255,160,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(-sz / 2, -sz / 2, sz * 2, sz * 2);
      comet(ctx, sz, sz, 18);
    } else {
      ctx.globalAlpha = 0.18;
      comet(ctx, sz, sz, 0);
    }
    ctx.restore();
    // 文字
    ctx.save();
    ctx.fillStyle = on ? '#ffe680' : '#3a3a4a';
    ctx.font = `900 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('COMET', x + w / 2, y + h - 10);
    ctx.restore();
  }
}
