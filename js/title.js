/*
 * タイトル画面の演出。
 *  - 背景の星空（またたく星・ときどき流れ星）と、ロゴの後ろでゆっくり回る光の筋を canvas に描く
 *  - 開いたときの登場アニメーション（彗星が横切って COMET が 1 文字ずつ灯り、RUSH が落ちてくる）は CSS。
 *    ここでは #splash に intro クラスを付け外しするだけ（画面をタップすると飛ばせる）
 * タイトル画面が出ているあいだだけ動かす。端末の「視差効果を減らす」がオンなら、星は止めて登場アニメーションもしない。
 */
import { makeSymbols } from './symbols.js';

const INTRO_MS = 1700;     // 登場アニメーションの長さ（css の .intro と合わせる）
const RAYS_AT = 780;       // RUSH が落ちて、光の筋が出はじめる時刻（ms）
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

export class TitleScreen {
  constructor(root) {
    this.root = root;
    this.cv = root.querySelector('#spSky');
    this.ctx = this.cv.getContext('2d');
    this.logo = root.querySelector('.spLogo');
    this.stars = [];
    this.shoots = [];
    this.nextShoot = 0;
    this.raf = 0;
    this.last = 0;
    this.t0 = -1e9;        // 登場アニメーションを始めた時刻
    this.on = false;
    this.symbols();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.on && this.start()));
    // 登場アニメーションの途中でタップしたら、最後の状態にする
    root.addEventListener('pointerdown', () => this.skip(), { capture: true });
  }

  /** 赤7・青7（サブタイトルの両わき）と、登場で飛ぶ彗星を、ゲームの図柄の描き方で作る */
  symbols() {
    const dpr = Math.min(3, devicePixelRatio || 1);
    for (const el of this.root.querySelectorAll('.s7')) {
      const c = makeSymbols(34 * dpr, 24 * dpr)[el.dataset.k];
      el.append(c);
    }
    const head = this.root.querySelector('.spComet .hd');
    if (head) head.append(makeSymbols(96 * dpr, 66 * dpr).M);
  }

  /** タイトル画面を出す。intro が true なら登場アニメーションから */
  show(intro) {
    this.on = true;
    this.resize();
    if (intro && !reduce.matches) {
      this.root.classList.remove('intro');
      void this.root.offsetWidth; // アニメーションを最初からやり直す
      this.root.classList.add('intro');
      this.t0 = performance.now();
      clearTimeout(this.introT);
      this.introT = setTimeout(() => this.root.classList.remove('intro'), INTRO_MS + 100);
    }
    this.start();
  }

  hide() {
    this.on = false;
    this.skip();
    this.stop();
  }

  skip() {
    if (!this.root.classList.contains('intro')) return;
    clearTimeout(this.introT);
    this.root.classList.remove('intro');
    this.t0 = -1e9;
  }

  start() {
    if (this.raf || !this.on) return;
    if (reduce.matches) { this.draw(performance.now(), 0); return; } // 止まった星空を 1 回だけ描く
    this.last = performance.now();
    const loop = (t) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.draw(t, dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    if (this.cv.width === Math.round(w * dpr) && this.cv.height === Math.round(h * dpr)) return;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.W = w;
    this.H = h;
    const n = Math.round(Math.min(260, Math.max(90, (w * h) / 2400)));
    this.stars = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      z: 0.3 + Math.random() * 0.7,                       // 近さ（大きさ・明るさ・流れる速さ）
      tw: 0.6 + Math.random() * 2.2, ph: Math.random() * 6.28,
      col: Math.random() < 0.12 ? '255,226,150' : Math.random() < 0.25 ? '170,205,255' : '255,255,255',
    }));
    if (!this.raf) this.draw(performance.now(), 0);
  }

  draw(t, dt) {
    const { ctx, W, H } = this;
    if (!W) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const s = t / 1000;

    // ロゴの後ろの光の筋（ゆっくり回る）
    const r = this.logo.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.55;
    const k = Math.min(1, Math.max(0, (t - this.t0 - RAYS_AT) / 500));
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.55);
    glow.addColorStop(0, `rgba(150, 90, 255, ${0.32 * k})`);
    glow.addColorStop(0.45, `rgba(70, 40, 160, ${0.14 * k})`);
    glow.addColorStop(1, 'rgba(40, 20, 90, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    if (k > 0) {
      const R = Math.hypot(W, H) * 0.7, n = 16;
      const g = ctx.createRadialGradient(0, 0, R * 0.04, 0, 0, R);
      g.addColorStop(0, `rgba(255, 220, 150, ${0.26 * k})`);
      g.addColorStop(0.35, `rgba(255, 200, 140, ${0.09 * k})`);
      g.addColorStop(1, 'rgba(255, 200, 140, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s * 0.06);
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, a, a + (Math.PI * 2 / n) * 0.4);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }

    // 星（少しずつ左へ流れて、またたく）
    for (const st of this.stars) {
      st.x -= st.z * 7 * dt;
      if (st.x < -2) { st.x = W + 2; st.y = Math.random() * H; }
      const a = (0.35 + 0.65 * st.z) * (0.55 + 0.45 * Math.sin(s * st.tw + st.ph));
      ctx.fillStyle = `rgba(${st.col}, ${a.toFixed(3)})`;
      const d = 0.6 + st.z * 1.3;
      ctx.fillRect(st.x - d / 2, st.y - d / 2, d, d);
    }

    // 流れ星（左上から右下へ。ゲームの彗星と同じ向き）
    if (dt > 0 && t > this.nextShoot) {
      this.nextShoot = t + 1400 + Math.random() * 2600;
      const ang = (18 + Math.random() * 18) * Math.PI / 180;
      this.shoots.push({ x: -0.1 * W + Math.random() * W * 0.8, y: -0.05 * H + Math.random() * H * 0.45,
        vx: Math.cos(ang), vy: Math.sin(ang), sp: 650 + Math.random() * 500, len: 110 + Math.random() * 150, age: 0, life: 0.7 + Math.random() * 0.5 });
    }
    ctx.lineCap = 'round';
    this.shoots = this.shoots.filter((m) => {
      m.age += dt;
      m.x += m.vx * m.sp * dt;
      m.y += m.vy * m.sp * dt;
      const a = Math.sin(Math.min(1, m.age / m.life) * Math.PI);
      const tx = m.x - m.vx * m.len, ty = m.y - m.vy * m.len;
      const g = ctx.createLinearGradient(tx, ty, m.x, m.y);
      g.addColorStop(0, 'rgba(120, 180, 255, 0)');
      g.addColorStop(0.7, `rgba(170, 215, 255, ${0.5 * a})`);
      g.addColorStop(1, `rgba(255, 255, 255, ${0.95 * a})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(m.x, m.y);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 250, 230, ${a})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      return m.age < m.life;
    });
  }
}
