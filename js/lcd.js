/*
 * 液晶（上の画面）。いまのミッション（どのリールの・どの 7 を・どの段に）を図と文字で出し、
 * 成功数の進み具合を下に並べる。クリアしたときはお祝いの場面。
 */
import { FONT, makeSymbols } from './symbols.js';
import { REEL_NAMES, ROWS, symName, fmtTime } from './challenge.js';

const rand = (a, b) => a + Math.random() * (b - a);
const ease = (u) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
const SYM_COLOR = { 7: '#ff5a5a', U: '#5ab8ff' };

export class LCD {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'play'; // play / clear
    this.modeT = 0;
    this.msgs = [];
    this.meteors = [];
    this.parts = [];
    this.info = {}; // { target, ok, games, best, bestT, speed, auto, time, newBest, first, newBestT, firstT }
    this.mission = null;
    this.missionT = 0;
    this.result = null; // { ok, t0 }
    this.stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.75, r: rand(0.4, 1.6), p: rand(0, 6) }));
  }

  resize(w, h, dpr) {
    this.W = w; this.H = h; this.dpr = dpr;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.cellW = 38; this.cellH = 23;
    this.sym = makeSymbols(this.cellW * 1.1 * dpr, this.cellH * 1.1 * dpr);
  }

  setMode(m) { if (m !== this.mode) { this.mode = m; this.modeT = performance.now(); } }
  setMission(m) { this.mission = m; this.missionT = performance.now(); this.result = null; }
  setResult(ok) { this.result = { ok, t0: performance.now() }; }

  /** 文字を出す。style: pop（中央に大きく）/ small（下に小さく） */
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
    if (this.mode === 'clear') { this.bgClear(t); this.drawMeteors(t); this.hudClear(t); }
    else { this.bgSky(t); this.drawMeteors(t); this.hudPlay(t); }
    this.drawParts(t);
    this.drawMsgs(t);
    // ガラスの反射
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0.07)');
    g.addColorStop(0.4, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------- 背景 ---------- */

  bgSky(t) {
    const { ctx, W, H } = this;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#020617');
    g.addColorStop(0.7, '#0b1e4a');
    g.addColorStop(1, '#1c3768');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    this.starfield(t, 1);
    ctx.fillStyle = '#030a1c';
    ctx.beginPath();
    ctx.moveTo(0, H);
    const pts = [[0, 0.86], [0.12, 0.8], [0.25, 0.85], [0.4, 0.76], [0.55, 0.84], [0.7, 0.78], [0.85, 0.85], [1, 0.8]];
    for (const [x, y] of pts) ctx.lineTo(x * W, y * H);
    ctx.lineTo(W, H);
    ctx.fill();
  }

  bgClear(t) {
    const { ctx, W, H } = this;
    const hue = 38;
    const g = ctx.createRadialGradient(W / 2, H * 0.55, 10, W / 2, H * 0.55, W * 0.8);
    g.addColorStop(0, `hsl(${hue + 20}, 100%, 62%)`);
    g.addColorStop(1, `hsl(${hue - 30}, 90%, 18%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H * 0.55);
    ctx.rotate(t / 2500);
    ctx.fillStyle = 'hsla(55, 100%, 80%, 0.14)';
    for (let k = 0; k < 12; k++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W, -W * 0.12);
      ctx.lineTo(W, W * 0.12);
      ctx.fill();
    }
    ctx.restore();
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

  /* ---------- プレイ中の表示 ---------- */

  hudPlay(t) {
    const { ctx, W, H } = this;
    const i = this.info;
    // 上：チャレンジの種類とベスト
    ctx.textBaseline = 'middle';
    ctx.font = `800 12px ${FONT}`;
    ctx.fillStyle = 'rgba(200,220,255,0.85)';
    ctx.textAlign = 'left';
    if (i.target) ctx.fillText(`${i.target}回チャレンジ・${i.speed || ''}${i.auto ? '・自動' : ''}`, 10, 14);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9a8';
    const bt = i.bestT != null ? fmtTime(i.bestT) : null;
    ctx.fillText(i.best || bt ? `ベスト ${i.best ? `${i.best}G` : '―'}・${bt || '―'}` : 'ベスト ―', W - 10, 14);
    // 下：成功の数
    this.drawProgress(t);
    // まんなか：ミッション
    if (this.mission) this.drawMission(t);
    else if (i.target) {
      ctx.textAlign = 'center';
      const blink = 0.6 + 0.4 * Math.sin(t / 260);
      ctx.globalAlpha = blink;
      ctx.font = `900 26px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText('レバーでスタート', W / 2, H * 0.4);
      ctx.globalAlpha = 1;
      ctx.font = `700 13px ${FONT}`;
      ctx.fillStyle = 'rgba(210,225,255,0.9)';
      ctx.fillText('毎ゲーム出るミッションどおりに 7 をビタ押し！', W / 2, H * 0.4 + 32);
      ctx.fillText(`成功 ${i.target} 回までのゲーム数とタイムを競う`, W / 2, H * 0.4 + 52);
    }
  }

  drawProgress() {
    const { ctx, W, H } = this;
    const { target = 0, ok = 0 } = this.info;
    if (!target) return;
    const y = H - 16;
    ctx.textBaseline = 'middle';
    if (target <= 20) {
      const x0 = 18, x1 = W - 18, step = (x1 - x0) / (target - 1 || 1);
      for (let k = 0; k < target; k++) {
        const x = x0 + k * step, on = k < ok;
        ctx.beginPath();
        ctx.arc(x, y, on ? 6 : 5, 0, Math.PI * 2);
        ctx.fillStyle = on ? '#ffd54a' : 'rgba(255,255,255,0.12)';
        if (on) { ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 8; }
        ctx.fill();
        ctx.shadowBlur = 0;
        if (!on) { ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.stroke(); }
      }
    } else {
      const x0 = 16, gw = W - 32 - 70;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.roundRect(x0, y - 6, gw, 12, 6); ctx.fill();
      ctx.fillStyle = '#ffd54a';
      ctx.beginPath(); ctx.roundRect(x0, y - 6, Math.max(12, (gw * Math.min(ok, target)) / target), 12, 6); ctx.fill();
      ctx.font = `900 14px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff';
      ctx.fillText(`${ok} / ${target}`, W - 14, y);
    }
  }

  /** ミッションの図（左：3 リール × 5 段の窓、右：文字） */
  drawMission(t) {
    const { ctx, W, cellW, cellH } = this;
    const m = this.mission;
    const u = ease((t - this.missionT) / 220);
    const res = this.result;
    ctx.save();
    ctx.globalAlpha = u;
    ctx.translate((1 - u) * 40, 0);
    // 図
    const labW = 30, gx = 14 + labW, gy = 40, gap = 4;
    const colX = (r) => gx + r * (cellW + gap);
    const rowY = (k) => gy + k * cellH; // k = 0..4（枠上〜枠下）
    ctx.textBaseline = 'middle';
    ROWS.forEach((R, k) => {
      const on = R.row === m.row;
      ctx.font = `${on ? 900 : 700} ${on ? 12 : 10}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = on ? '#ffd54a' : 'rgba(200,210,235,0.6)';
      ctx.fillText(R.name, gx - 5, rowY(k) + cellH / 2);
    });
    for (let r = 0; r < 3; r++) {
      const x = colX(r);
      // 窓の外（枠上・枠下）は暗く、窓の中はクリーム色
      ctx.fillStyle = 'rgba(235, 225, 200, 0.16)';
      ctx.fillRect(x, rowY(0), cellW, cellH);
      ctx.fillRect(x, rowY(4), cellW, cellH);
      ctx.fillStyle = r === m.reel ? '#f4ead2' : 'rgba(244, 234, 210, 0.45)';
      ctx.fillRect(x, rowY(1), cellW, cellH * 3);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      for (let k = 2; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(x, rowY(k)); ctx.lineTo(x + cellW, rowY(k)); ctx.stroke(); }
      ctx.font = `800 10px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = r === m.reel ? '#ffd54a' : 'rgba(200,210,235,0.55)';
      ctx.fillText(REEL_NAMES[r], x + cellW / 2, gy - 9);
    }
    // 対象のリールとマス
    const a = res ? 1 : 0.55 + 0.45 * Math.sin(t / 110);
    const tx = colX(m.reel), ty = rowY(m.row + 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `rgba(255, 213, 74, ${0.5 + 0.5 * a})`;
    ctx.strokeRect(tx - 2, rowY(0) - 2, cellW + 4, cellH * 5 + 4);
    const img = this.sym[m.sym];
    ctx.fillStyle = m.sym === '7' ? 'rgba(255, 60, 60, 0.35)' : 'rgba(30, 120, 255, 0.4)';
    ctx.fillRect(tx, ty, cellW, cellH);
    ctx.shadowColor = SYM_COLOR[m.sym];
    ctx.shadowBlur = 10 * a;
    ctx.drawImage(img, tx - cellW * 0.05, ty - cellH * 0.05, cellW * 1.1, cellH * 1.1);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffd54a';
    ctx.lineWidth = 2;
    ctx.strokeRect(tx + 1, ty + 1, cellW - 2, cellH - 2);
    // 文字
    const x0 = colX(3) + 12, x1 = W - 10, cx = (x0 + x1) / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 24px ${FONT}`;
    ctx.fillStyle = '#ffd54a';
    ctx.fillText(`${REEL_NAMES[m.reel]}リールの`, cx, 58, x1 - x0);
    const line = (parts, y) => {
      let w = 0;
      for (const p of parts) { ctx.font = p.font; w += ctx.measureText(p.text).width; }
      let x = cx - w / 2;
      ctx.textAlign = 'left';
      for (const p of parts) {
        ctx.font = p.font;
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(p.text, x, y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, x, y);
        x += ctx.measureText(p.text).width;
      }
      ctx.textAlign = 'center';
    };
    line([{ text: symName(m.sym), font: `900 38px ${FONT}`, color: SYM_COLOR[m.sym] }, { text: ' を', font: `800 20px ${FONT}`, color: '#fff' }], 100);
    const R = ROWS.find((q) => q.row === m.row);
    line([{ text: R.name, font: `900 38px ${FONT}`, color: '#fff' }, { text: ' に！', font: `800 20px ${FONT}`, color: '#fff' }], 144);
    if (R.note) {
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = 'rgba(220,230,255,0.85)';
      ctx.fillText(`（${R.note}）`, cx, 162);
    }
    // 結果のはんこ
    if (res) {
      const v = ease((t - res.t0) / 160);
      ctx.save();
      ctx.translate(colX(1) + cellW / 2, rowY(2) + cellH / 2);
      ctx.rotate(-0.18);
      ctx.scale(1.6 - 0.6 * v, 1.6 - 0.6 * v);
      ctx.globalAlpha = u * v;
      ctx.lineWidth = 5;
      ctx.strokeStyle = res.ok ? '#ffd54a' : '#ff5a5a';
      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `900 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = res.ok ? '#ffd54a' : '#ff5a5a';
      ctx.fillText(res.ok ? '成功' : '失敗', 0, 1);
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- クリア ---------- */

  hudClear(t) {
    const { ctx, W } = this;
    const i = this.info;
    const u = ease((t - this.modeT) / 400);
    const s = 0.6 + 0.4 * u;
    const blink = Math.floor((t - this.modeT) / 300) % 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const big = (text, x, y, size, color, maxW) => {
      ctx.font = `900 ${Math.round(size * s)}px ${FONT}`;
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(80,30,0,0.7)';
      ctx.strokeText(text, x, y, maxW);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y, maxW);
    };
    big('CLEAR!!', W / 2, 44, 36, '#fff');
    ctx.font = `800 14px ${FONT}`;
    ctx.fillStyle = '#fff6d0';
    ctx.fillText(`${i.target}回成功まで`, W / 2, 68);
    // 左：ゲーム数、右：タイム
    const cols = [
      { x: W * 0.26, label: 'ゲーム数', val: `${i.games}G`, size: 52, color: '#ffe14d', nb: i.newBest, first: i.first, best: i.best ? `${i.best}G` : null },
      { x: W * 0.74, label: 'タイム', val: i.time != null ? fmtTime(i.time) : '―', size: 36, color: '#aef3ff', nb: i.newBestT, first: i.firstT, best: i.bestT != null ? fmtTime(i.bestT) : null },
    ];
    for (const c of cols) {
      ctx.font = `800 12px ${FONT}`;
      ctx.fillStyle = 'rgba(255,246,208,0.85)';
      ctx.fillText(c.label, c.x, 92);
      big(c.val, c.x, 138, c.size, c.color, W * 0.46);
      if (c.nb || c.first) {
        ctx.font = `900 15px ${FONT}`;
        ctx.fillStyle = blink ? '#fff' : '#ff5ea8';
        ctx.fillText(c.nb ? 'ベスト更新！' : 'はじめての記録！', c.x, 170);
      } else if (c.best) {
        ctx.font = `800 13px ${FONT}`;
        ctx.fillStyle = '#fff6d0';
        ctx.fillText(`ベスト ${c.best}`, c.x, 170);
      }
    }
    ctx.restore();
  }

  /* ---------- 流れ星・光の粒・文字 ---------- */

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
      if (m.style === 'small') {
        ctx.font = `800 15px ${FONT}`;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        const tw = Math.min(W - 20, ctx.measureText(m.text).width + 24);
        ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H - 46, tw, 28, 14); ctx.fill();
        ctx.fillStyle = m.color;
        ctx.fillText(m.text, W / 2, H - 31, W - 30);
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
