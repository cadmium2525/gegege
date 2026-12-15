/*
 * 液晶（上の画面）の演出。背景の場面（通常・前兆・ボーナス確定・ART・BIG・REG）に、
 * 文字のカットイン・流れ星・光の粒を重ねて描く。
 */
import { FONT } from './symbols.js';

const rand = (a, b) => a + Math.random() * (b - a);

export class LCD {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'normal';
    this.modeT = 0;
    this.msgs = [];
    this.meteors = [];
    this.parts = [];
    this.info = {};
    this.stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.75, r: rand(0.4, 1.6), p: rand(0, 6) }));
  }

  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = dpr;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
  }

  setMode(m) { if (m !== this.mode) { this.mode = m; this.modeT = performance.now(); } }

  /** 文字を出す。style: pop（中央に大きく）/ band（帯のカットイン）/ small（下に小さく） */
  say(text, o = {}) {
    const t = performance.now();
    if (o.replace !== false) this.msgs = this.msgs.filter((m) => m.style !== (o.style || 'pop'));
    this.msgs.push({ text, sub: o.sub || '', color: o.color || '#fff', dur: o.dur ?? 1600, size: o.size || 44, style: o.style || 'pop', t0: t + (o.delay || 0) });
  }

  clear() { this.msgs = []; }

  meteor(n = 1, color = '#bfe6ff') {
    const t = performance.now();
    for (let k = 0; k < n; k++) this.meteors.push({ t0: t + k * 160, x: rand(0.3, 1.1), y: rand(-0.1, 0.3), color, len: rand(0.18, 0.3) });
  }

  burst(color = '#ffe066', n = 60) {
    const t = performance.now();
    for (let k = 0; k < n; k++) {
      const a = rand(0, Math.PI * 2), v = rand(0.15, 0.6);
      this.parts.push({ t0: t, x: 0.5, y: 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7, color, r: rand(1.5, 4), life: rand(600, 1300) });
    }
  }

  draw(t) {
    const { ctx, dpr, W, H } = this;
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.bg(t);
    this.drawMeteors(t);
    this.hud(t);
    this.drawParts(t);
    this.drawMsgs(t);
    // ガラスの反射
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0.07)');
    g.addColorStop(0.4, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  bg(t) {
    const { ctx, W, H } = this;
    const m = this.mode;
    if (m === 'big' || m === 'reg' || m === 'kakutei') {
      const hue = m === 'big' ? 8 : m === 'reg' ? 215 : 45;
      const g = ctx.createRadialGradient(W / 2, H * 0.55, 10, W / 2, H * 0.55, W * 0.8);
      g.addColorStop(0, `hsl(${hue + 30}, 100%, 60%)`);
      g.addColorStop(1, `hsl(${hue}, 90%, ${m === 'kakutei' ? 22 : 16}%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // 回る光
      ctx.save();
      ctx.translate(W / 2, H * 0.55);
      ctx.rotate(t / 2500);
      ctx.fillStyle = `hsla(${hue + 40}, 100%, 75%, 0.13)`;
      for (let k = 0; k < 12; k++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(W, -W * 0.12);
        ctx.lineTo(W, W * 0.12);
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    if (m === 'art') {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#05021a');
      g.addColorStop(0.55, '#2a0b4d');
      g.addColorStop(1, '#0a2a4a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      this.starfield(t, 0.8);
      // 地平線と流れる床
      const hy = H * 0.58;
      ctx.strokeStyle = 'rgba(0,240,255,0.55)';
      ctx.lineWidth = 1;
      for (let k = -10; k <= 10; k++) {
        ctx.beginPath();
        ctx.moveTo(W / 2 + k * 8, hy);
        ctx.lineTo(W / 2 + k * 60, H);
        ctx.stroke();
      }
      const sp = (t / 900) % 1;
      for (let k = 0; k < 8; k++) {
        const u = (k + sp) / 8;
        const y = hy + (H - hy) * u * u;
        ctx.globalAlpha = u;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 太陽
      const sg = ctx.createLinearGradient(0, hy - 70, 0, hy);
      sg.addColorStop(0, '#ffde59');
      sg.addColorStop(1, '#ff3d8b');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(W / 2, hy, 62, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#2a0b4d';
      for (let k = 0; k < 5; k++) ctx.fillRect(W / 2 - 70, hy - 8 - k * 11, 140, 2 + k * 0.6);
      return;
    }
    // 通常・前兆：夜空
    const zen = m === 'zencho';
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, zen ? '#1a0016' : '#020617');
    g.addColorStop(0.7, zen ? '#5a0a3c' : '#0b1e4a');
    g.addColorStop(1, zen ? '#a8325a' : '#1f3f73');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    this.starfield(t, 1);
    // 山なみ
    ctx.fillStyle = zen ? '#1a0412' : '#030a1c';
    ctx.beginPath();
    ctx.moveTo(0, H);
    const pts = [[0, 0.82], [0.12, 0.74], [0.25, 0.8], [0.4, 0.68], [0.55, 0.78], [0.7, 0.7], [0.85, 0.79], [1, 0.73]];
    for (const [x, y] of pts) ctx.lineTo(x * W, y * H);
    ctx.lineTo(W, H);
    ctx.fill();
    if (!zen && !this.msgs.length) {
      ctx.fillStyle = 'rgba(190,220,255,0.18)';
      ctx.font = `900 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('COMET RUSH', W / 2, H * 0.42);
    }
  }

  starfield(t, a) {
    const { ctx, W, H } = this;
    for (const s of this.stars) {
      ctx.globalAlpha = a * (0.35 + 0.65 * Math.abs(Math.sin(t / 900 + s.p)));
      ctx.fillStyle = '#fff';
      ctx.fillRect(s.x * W, s.y * H, s.r, s.r);
    }
    ctx.globalAlpha = 1;
  }

  drawMeteors(t) {
    const { ctx, W, H } = this;
    this.meteors = this.meteors.filter((m) => t - m.t0 < 900);
    for (const m of this.meteors) {
      const u = (t - m.t0) / 900;
      if (u < 0) continue;
      const x = (m.x - u * 0.7) * W, y = (m.y + u * 0.5) * H;
      const tx = x + m.len * W * 0.8, ty = y - m.len * H * 0.6;
      const g = ctx.createLinearGradient(x, y, tx, ty);
      g.addColorStop(0, m.color);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 1 - u * 0.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  drawParts(t) {
    const { ctx, W, H } = this;
    this.parts = this.parts.filter((p) => t - p.t0 < p.life);
    for (const p of this.parts) {
      const u = (t - p.t0) / 1000;
      const x = (p.x + p.vx * u) * W, y = (p.y + p.vy * u + 0.25 * u * u) * H;
      ctx.globalAlpha = 1 - (t - p.t0) / p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** 場面ごとの数字（ART 残り・ボーナスの払い出しなど） */
  hud(t) {
    const { ctx, W, H } = this;
    const i = this.info;
    ctx.textBaseline = 'alphabetic';
    if (this.mode === 'art') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#00eaff';
      ctx.shadowBlur = 12;
      ctx.font = `900 24px ${FONT}`;
      ctx.fillText('COMET RUSH', W / 2, 32);
      ctx.shadowBlur = 0;
      ctx.textAlign = 'right';
      ctx.font = `800 13px ${FONT}`;
      ctx.fillStyle = '#9ff';
      ctx.fillText('残り', W - 92, H - 18);
      ctx.font = `900 40px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i.artLeft ?? 0), W - 30, H - 14);
      ctx.font = `800 16px ${FONT}`;
      ctx.fillText('G', W - 12, H - 16);
      if (i.artGot != null) {
        ctx.textAlign = 'left';
        ctx.font = `800 13px ${FONT}`;
        ctx.fillStyle = '#9ff';
        ctx.fillText(`純増 ${i.artGot > 0 ? '+' : ''}${i.artGot}枚`, 12, H - 18);
      }
    } else if (this.mode === 'big' || this.mode === 'reg') {
      const big = this.mode === 'big';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = big ? '#ff2a2a' : '#2a7bff';
      ctx.shadowBlur = 14;
      ctx.font = `900 ${big ? 34 : 28}px ${FONT}`;
      ctx.fillText(big ? 'BIG BONUS' : 'REGULAR BONUS', W / 2, 44);
      ctx.shadowBlur = 0;
      // ゲージ
      const max = i.bonusMax || 1, paid = Math.min(max, i.bonusPaid || 0);
      const gx = 30, gy = H - 34, gw = W - 60, gh = 14;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 7); ctx.fill();
      ctx.fillStyle = big ? '#ffd54a' : '#7fd3ff';
      ctx.beginPath(); ctx.roundRect(gx, gy, (gw * paid) / max, gh, 7); ctx.fill();
      ctx.font = `800 14px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(`${paid} / ${max} 枚`, W / 2, gy - 6);
      if (i.stock) {
        ctx.textAlign = 'right';
        ctx.font = `900 15px ${FONT}`;
        ctx.fillStyle = '#9ff';
        ctx.fillText(`RUSH ${i.stock}G`, W - 12, 22);
      }
      // BIG ビタ押しモード：この BIG のゲーム数とビタ押し成功数
      if (i.bita) {
        ctx.font = `800 14px ${FONT}`;
        ctx.fillStyle = '#ffe9b0';
        ctx.textAlign = 'left';
        ctx.fillText(`${i.bita.games}G`, 12, 22);
        ctx.textAlign = 'right';
        ctx.fillText(`ビタ ${i.bita.ok}/${i.bita.n}`, W - 12, 22);
      }
    } else if (this.mode === 'kakutei' && !this.msgs.some((m) => m.style === 'band' && t >= m.t0)) {
      ctx.textAlign = 'center';
      const blink = Math.floor((t - this.modeT) / 260) % 2;
      ctx.fillStyle = blink ? '#fff' : '#ffe14d';
      ctx.shadowColor = '#ff8a00';
      ctx.shadowBlur = 18;
      ctx.font = `900 46px ${FONT}`;
      ctx.fillText('BONUS!!', W / 2, H * 0.48);
      ctx.shadowBlur = 0;
      ctx.font = `900 17px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(i.aim || '赤7 か BAR を狙え！', W / 2, H * 0.72);
    }
    if (i.games != null && (this.mode === 'normal' || this.mode === 'zencho')) {
      ctx.textAlign = 'left';
      ctx.font = `700 12px ${FONT}`;
      ctx.fillStyle = 'rgba(200,220,255,0.75)';
      ctx.fillText(`${i.games} G`, 10, 18);
    }
  }

  drawMsgs(t) {
    const { ctx, W, H } = this;
    this.msgs = this.msgs.filter((m) => t - m.t0 < m.dur);
    for (const m of this.msgs) {
      const u = t - m.t0;
      if (u < 0) continue;
      const k = Math.min(1, u / 140);
      const out = Math.max(0, (u - (m.dur - 200)) / 200);
      ctx.save();
      ctx.globalAlpha = 1 - out;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (m.style === 'band') {
        const bh = m.sub ? 74 : 56;
        const x = (1 - k) * W;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(x, H / 2 - bh / 2, W, bh);
        ctx.fillStyle = m.color;
        ctx.fillRect(x, H / 2 - bh / 2, W, 3);
        ctx.fillRect(x, H / 2 + bh / 2 - 3, W, 3);
        ctx.font = `900 ${m.size * 0.62}px ${FONT}`;
        ctx.fillStyle = m.color;
        ctx.fillText(m.text, x + W / 2, H / 2 - (m.sub ? 11 : 0), W - 20);
        if (m.sub) {
          ctx.font = `800 15px ${FONT}`;
          ctx.fillStyle = '#fff';
          ctx.fillText(m.sub, x + W / 2, H / 2 + 20, W - 20);
        }
      } else if (m.style === 'small') {
        ctx.font = `800 15px ${FONT}`;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        const tw = Math.min(W - 20, ctx.measureText(m.text).width + 24);
        ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H - 40, tw, 28, 14); ctx.fill();
        ctx.fillStyle = m.color;
        ctx.fillText(m.text, W / 2, H - 25, W - 30);
      } else {
        const s = 0.6 + 0.4 * k + (u < 260 ? Math.sin((u / 260) * Math.PI) * 0.12 : 0);
        ctx.translate(W / 2, H * 0.45);
        ctx.scale(s, s);
        ctx.font = `900 ${m.size}px ${FONT}`;
        ctx.lineWidth = 7;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(m.text, 0, 0, W * 0.95);
        ctx.fillStyle = m.color;
        ctx.fillText(m.text, 0, 0, W * 0.95);
        if (m.sub) {
          ctx.font = `800 17px ${FONT}`;
          ctx.lineWidth = 4;
          ctx.strokeText(m.sub, 0, m.size * 0.75, W * 0.95);
          ctx.fillStyle = '#fff';
          ctx.fillText(m.sub, 0, m.size * 0.75, W * 0.95);
        }
      }
      ctx.restore();
    }
  }
}
