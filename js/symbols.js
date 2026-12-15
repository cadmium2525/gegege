/*
 * 図柄の絵（すべてオリジナル、Canvas のパスで描く）。
 * 画面の解像度に合わせて一度だけ描いて、オフスクリーンの Canvas として使い回す。
 */

const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", system-ui, sans-serif';

function path(ctx, pts, w, h) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
  ctx.closePath();
}

const RED7 = { edge: '#3a0508', rim: '#ffd54a', fill: ['#ff6b6b', '#e0101e', '#8c0010'] };
const BLUE7 = { edge: '#06173d', rim: '#e8f6ff', fill: ['#8fdcff', '#1a7fe0', '#0a2f86'] };

function seven(ctx, w, h, col = RED7) {
  const pts = [[0.2, 0.13], [0.82, 0.13], [0.82, 0.29], [0.53, 0.88], [0.31, 0.88], [0.6, 0.31], [0.2, 0.31]];
  ctx.lineJoin = 'round';
  path(ctx, pts, w, h);
  ctx.lineWidth = w * 0.11;
  ctx.strokeStyle = col.edge;
  ctx.stroke();
  ctx.lineWidth = w * 0.06;
  ctx.strokeStyle = col.rim;
  ctx.stroke();
  const g = ctx.createLinearGradient(0, h * 0.13, 0, h * 0.88);
  g.addColorStop(0, col.fill[0]);
  g.addColorStop(0.45, col.fill[1]);
  g.addColorStop(1, col.fill[2]);
  ctx.fillStyle = g;
  ctx.fill();
  // つや
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, h * 0.13, w, h * 0.07);
  ctx.restore();
}

function bar(ctx, w, h) {
  const x = w * 0.1, y = h * 0.28, bw = w * 0.8, bh = h * 0.44, r = h * 0.07;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, r);
  ctx.fillStyle = '#111';
  ctx.fill();
  ctx.lineWidth = w * 0.04;
  ctx.strokeStyle = '#d9d9d9';
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x + w * 0.05, y + h * 0.05, bw - w * 0.1, bh - h * 0.1, r * 0.6);
  ctx.lineWidth = w * 0.015;
  ctx.strokeStyle = '#777';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `900 ${h * 0.27}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BAR', w / 2, h * 0.51);
}

function bell(ctx, w, h) {
  const cx = w / 2;
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.16);
  ctx.bezierCurveTo(w * 0.72, h * 0.16, w * 0.72, h * 0.4, w * 0.74, h * 0.58);
  ctx.quadraticCurveTo(w * 0.76, h * 0.68, w * 0.86, h * 0.74);
  ctx.lineTo(w * 0.14, h * 0.74);
  ctx.quadraticCurveTo(w * 0.24, h * 0.68, w * 0.26, h * 0.58);
  ctx.bezierCurveTo(w * 0.28, h * 0.4, w * 0.28, h * 0.16, cx, h * 0.16);
  ctx.closePath();
  const g = ctx.createLinearGradient(w * 0.2, 0, w * 0.8, 0);
  g.addColorStop(0, '#b97a00');
  g.addColorStop(0.35, '#ffe680');
  g.addColorStop(0.6, '#ffc400');
  g.addColorStop(1, '#a86b00');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = w * 0.035;
  ctx.strokeStyle = '#5c3a00';
  ctx.stroke();
  // ふち
  ctx.beginPath();
  ctx.roundRect(w * 0.12, h * 0.72, w * 0.76, h * 0.07, h * 0.03);
  ctx.fillStyle = '#e0a800';
  ctx.fill();
  ctx.stroke();
  // つまみと舌
  ctx.beginPath();
  ctx.arc(cx, h * 0.13, w * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, h * 0.84, w * 0.065, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd34d';
  ctx.fill();
  ctx.stroke();
}

function replay(ctx, w, h) {
  const x = w * 0.08, y = h * 0.27, bw = w * 0.84, bh = h * 0.46;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, h * 0.1);
  const g = ctx.createLinearGradient(0, y, 0, y + bh);
  g.addColorStop(0, '#4fb3ff');
  g.addColorStop(1, '#0a4fb5');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = w * 0.035;
  ctx.strokeStyle = '#06265a';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `900 ${h * 0.2}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPLAY', w / 2, h * 0.51, bw * 0.9);
}

function suika(ctx, w, h) {
  const cx = w / 2, cy = h * 0.52, r = Math.min(w, h) * 0.34;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#7fe07a');
  g.addColorStop(1, '#1d7a1f');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = '#0b3d0c';
  ctx.lineWidth = r * 0.16;
  for (let k = -2; k <= 2; k++) {
    ctx.beginPath();
    const x = cx + k * r * 0.42;
    ctx.moveTo(x, cy - r);
    ctx.bezierCurveTo(x + r * 0.25, cy - r * 0.4, x - r * 0.25, cy + r * 0.4, x, cy + r);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = w * 0.03;
  ctx.strokeStyle = '#08320a';
  ctx.stroke();
  // へた
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.1, cy - r * 1.25, cx + r * 0.35, cy - r * 1.3);
  ctx.lineWidth = w * 0.035;
  ctx.strokeStyle = '#5a3a10';
  ctx.stroke();
}

function cherry(ctx, w, h) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2f7d1c';
  ctx.lineWidth = w * 0.04;
  ctx.beginPath();
  ctx.moveTo(w * 0.33, h * 0.62);
  ctx.quadraticCurveTo(w * 0.38, h * 0.3, w * 0.6, h * 0.17);
  ctx.moveTo(w * 0.66, h * 0.66);
  ctx.quadraticCurveTo(w * 0.62, h * 0.35, w * 0.6, h * 0.17);
  ctx.stroke();
  // 葉
  ctx.beginPath();
  ctx.ellipse(w * 0.72, h * 0.2, w * 0.13, h * 0.06, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = '#46b02b';
  ctx.fill();
  for (const [x, y] of [[0.32, 0.7], [0.67, 0.73]]) {
    const r = w * 0.15;
    ctx.beginPath();
    ctx.arc(x * w, y * h, r, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(x * w - r * 0.4, y * h - r * 0.4, r * 0.1, x * w, y * h, r);
    g.addColorStop(0, '#ff8a8a');
    g.addColorStop(0.5, '#e3001b');
    g.addColorStop(1, '#7a0010');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = w * 0.025;
    ctx.strokeStyle = '#4a0008';
    ctx.stroke();
  }
}

/** 彗星（このゲームのシンボル）。ビタ押しの目印 */
export function comet(ctx, w, h, glow = 0) {
  const cx = w * 0.62, cy = h * 0.58, r = Math.min(w, h) * 0.24;
  // 尾
  ctx.save();
  const tg = ctx.createLinearGradient(w * 0.08, h * 0.12, cx, cy);
  tg.addColorStop(0, 'rgba(80,180,255,0)');
  tg.addColorStop(0.6, 'rgba(120,200,255,0.7)');
  tg.addColorStop(1, 'rgba(255,255,255,0.95)');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h * 0.1);
  ctx.lineTo(cx - r * 0.2, cy - r * 0.95);
  ctx.lineTo(cx + r * 0.6, cy - r * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // 星
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, '#fff176');
  g.addColorStop(1, '#ff9800');
  ctx.fillStyle = g;
  if (glow) { ctx.shadowColor = '#ffe066'; ctx.shadowBlur = glow; }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = w * 0.03;
  ctx.strokeStyle = '#8a4b00';
  ctx.stroke();
}

const blueSeven = (ctx, w, h) => seven(ctx, w, h, BLUE7);

const DRAW = { 7: seven, U: blueSeven, B: bar, L: bell, P: replay, S: suika, C: cherry, M: comet };

/** 図柄の画像（Canvas）を作る */
export function makeSymbols(w, h) {
  const out = {};
  for (const [k, fn] of Object.entries(DRAW)) {
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    const ctx = c.getContext('2d');
    const pad = 0.06;
    ctx.translate(w * pad, h * pad);
    fn(ctx, w * (1 - 2 * pad), h * (1 - 2 * pad));
    out[k] = c;
  }
  return out;
}

export { FONT };
