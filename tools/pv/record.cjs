/*
 * PV 用のゲーム映像を撮る（本物のゲームをそのまま動かし、ブラウザの時計を止めて 1 コマずつ撮る）。
 *
 *   python3 -m http.server 8765 &      # リポジトリの一番上で
 *   node tools/pv/record.cjs 出力フォルダ [http://localhost:8765/]
 *
 * 出力：
 *   出力フォルダ/title/00000.jpg …  タイトル画面の登場アニメーション（寄っても粗くならないよう、ほかより細かく撮る）→ スタートを押す
 *   出力フォルダ/play/00000.jpg …   遊んでいるところ（チャレンジ開始 → ビタ押し → 失敗 → 早送り用 → クリア）
 *   出力フォルダ/rank/00000.jpg …   グローバルランキング（本物のデータを読むだけ。記録は送らない）
 *   出力フォルダ/events.json        効果音の時刻（撮った映像の中の秒）と、場面の目印
 *
 * CSS のアニメーションは止めた時計では止まらないので、タイトル画面を撮るあいだは Web Animations API で
 * 1 コマずつ時刻を合わせる（星空の canvas は requestAnimationFrame なので、止めた時計どおりに動く）。
 * 押すタイミングはリールの位置から計算する（ビタ押しは窓のまんなか、失敗はわざと 1 コマ早く）。
 * ミッションは見せたいものを決めて出す（早送りの部分は決まった乱数）。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.resolve(process.argv[2] || 'pv-out');
const URL = process.argv[3] || 'http://localhost:8765/';
const W = 400, H = 820, DSF = 2.7, FPS = 30; // 1080 × 2214 で撮る（PV で寄っても粗くならないように）
const TITLE_DSF = 3.6;                         // タイトル画面は 1440 × 2952（ロゴに大きく寄るので）
const TITLE_SEC = 3.6;                         // タイトル画面を撮る長さ（秒）
const TAP_START = 3.0;                         // スタートを押す時刻（タイトルを撮りはじめてから・秒）

const SYM = { '7': 0, U: 1 };
const M = (reel, sym, row) => ({ reel, sym, row }); // row：-2 枠上 / -1 上段 / 0 中段 / 1 下段 / 2 枠下

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {};
  const browser = await chromium.launch(proxy);
  let ctx = null, page = null;

  let vt = 0; // 進めた時間（ms）
  let take = null;
  let cssSync = false; // CSS のアニメーションを 1 コマずつ合わせるか（タイトル画面を撮るあいだ）
  const marks = [];
  const pressed = []; // { sel, until }
  const taps = []; // { x, y, t, el }

  /** ページを開いて時計を止める（解像度を変えるときは開き直す） */
  async function open(dsf) {
    if (ctx) await ctx.close();
    ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dsf });
    page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('pageerror', e.message));
    await page.clock.install({ time: new Date('2026-12-16T21:00:00+09:00') });
    await page.goto(URL);
    await page.waitForTimeout(1500); // 音・フォントの読み込み（本当の時間）
    // ここで時計を止める（install だけでは本当の時間で進み続ける）。以後は runFor で進めたぶんだけ進む
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50));
    await page.clock.runFor(500);
    vt = 0;

    // 押した見た目（レバー・スタートのへこみ、指の波紋）と、効果音の記録
    await page.addStyleTag({ content: `
      .lever.pressed { transform: translateY(4px); box-shadow: 0 2px 0 #0c0c10; }
      #splash .start.pressed { transform: translateY(4px) scale(0.98); filter: brightness(1.12); }
      .pvTap { position: fixed; width: 70px; height: 70px; margin: -35px 0 0 -35px; border-radius: 50%; pointer-events: none; z-index: 99;
        border: 3px solid rgba(255,255,255,0.95); background: radial-gradient(circle, rgba(255,255,255,0.55), rgba(255,255,255,0.12) 70%); }` });
    await page.evaluate(() => {
      const C = window.__comet;
      window.__ev = [];
      const play = C.sound.play.bind(C.sound);
      C.sound.play = (name, o = {}) => { window.__ev.push({ name, t: performance.now() + (o.delay || 0) * 1000 }); return play(name, o); };
      // CSS のアニメーションを止めて、進めた時間（ms）どおりの時刻に置く。はじめて見つけたものはそこから数える
      const seen = new Map();
      window.__cssSync = (v) => {
        for (const a of document.getAnimations()) {
          let e = seen.get(a);
          if (!e) { a.pause(); e = { base: a.currentTime || 0, v0: v }; seen.set(a, e); }
          a.currentTime = e.base + (v - e.v0);
        }
      };
      window.__cssRelease = () => { for (const a of seen.keys()) if (a.playState === 'paused') a.play(); seen.clear(); };
    });
  }

  /** 押した見た目を、いまの時刻に合わせる（CSS のアニメーションは止めた時計では動かないので、ここで描く） */
  async function decorate() {
    const st = taps.map((p) => ({ id: p.id, u: (vt - p.t) / 380 }));
    const un = pressed.filter((p) => vt >= p.until).map((p) => p.sel);
    for (const p of [...pressed]) if (vt >= p.until) pressed.splice(pressed.indexOf(p), 1);
    await page.evaluate(([st, un]) => {
      for (const s of un) document.querySelector(s)?.classList.remove('pressed');
      for (const { id, u } of st) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (u >= 1) { el.remove(); continue; }
        el.style.opacity = String(Math.max(0, 1 - u) * 0.9);
        el.style.transform = `scale(${0.55 + 0.75 * u})`;
      }
    }, [st, un]);
    for (const { id, u } of st) if (u >= 1) taps.splice(taps.findIndex((p) => p.id === id), 1);
  }

  const frameAt = (k) => take.t0 + Math.round((k * 1000) / FPS);
  async function shot() {
    await decorate();
    if (cssSync) await page.evaluate((v) => window.__cssSync(v), vt);
    await page.screenshot({ path: path.join(take.dir, `${String(take.n).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 94 });
    take.n++;
    if (take.n % 60 === 0) process.stdout.write(`\r${take.name} ${(take.n / FPS).toFixed(1)}s   `);
  }
  /** 時計を ms 進める（撮っている間は 1/30 秒ごとに撮る） */
  async function adv(ms) {
    const end = vt + Math.max(0, Math.round(ms));
    while (take && frameAt(take.n) <= end) {
      const ft = frameAt(take.n);
      if (ft > vt) { await page.clock.runFor(ft - vt); vt = ft; }
      await shot();
    }
    if (end > vt) { await page.clock.runFor(end - vt); vt = end; }
  }
  async function startTake(name) {
    const dir = path.join(OUT, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const p0 = await page.evaluate(() => performance.now());
    take = { name, dir, n: 0, t0: vt, p0, marks: [] };
  }
  async function endTake() {
    const ev = await page.evaluate((p0) => window.__ev.filter((e) => e.t >= p0).map((e) => ({ ...e, t: e.t - p0 })), take.p0);
    await page.evaluate(() => { window.__ev = []; });
    const dsf = await page.evaluate(() => devicePixelRatio);
    const info = { name: take.name, frames: take.n, duration: take.n / FPS, width: Math.round(W * dsf), height: Math.round(H * dsf),
      sounds: ev.map((e) => ({ name: e.name, t: +(e.t / 1000).toFixed(4) })), marks: take.marks };
    marks.push(info);
    process.stdout.write(`\r${take.name}: ${info.duration.toFixed(2)}s ${take.n} コマ        \n`);
    take = null;
  }
  const mark = (name, extra = {}) => { if (take) take.marks.push({ name, t: +((vt - take.t0) / 1000).toFixed(4), ...extra }); };

  /** 押す（ボタンがへこみ、指の波紋が出る） */
  let tapId = 0;
  async function tap(sel) {
    const id = `pvTap${tapId++}`;
    await page.evaluate(([sel, id]) => {
      const el = document.querySelector(sel);
      const b = el.getBoundingClientRect();
      const d = document.createElement('div');
      d.className = 'pvTap';
      d.id = id;
      d.style.left = `${b.left + b.width / 2}px`;
      d.style.top = `${b.top + b.height * (el.id === 'bLever' ? 0.3 : 0.5)}px`;
      d.style.opacity = '0.9';
      d.style.transform = 'scale(0.55)';
      document.body.appendChild(d);
      el.classList.add('pressed');
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }, [sel, id]);
    taps.push({ id, t: vt });
    pressed.push({ sel, until: vt + 110 });
  }

  /** 次のミッションを決める（null なら決まった乱数） */
  async function setMission(m) {
    await page.evaluate((m) => {
      const C = window.__comet;
      let seed = (window.__seed ||= 20261216);
      const lcg = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), (window.__seed = seed), seed / 2147483648);
      const q = m ? [(m.reel + 0.5) / 3, (({ '7': 0, U: 1 })[m.sym] + 0.5) / 2, (m.row + 2 + 0.5) / 5] : [];
      C.run.rng = () => (q.length ? q.shift() : lcg());
    }, m);
  }

  /** 狙いのリールを止める時刻まで（ms）。off：0 ならビタ、1 なら 1 コマ早い、-1 なら 1 コマ遅い */
  async function untilHit(off, minWait) {
    return page.evaluate(async ([off, minWait]) => {
      const { STRIPS, N } = await import('./js/strip.js');
      const C = window.__comet;
      const m = C.run.game.mission;
      const lag = C.D.settings.lag || 0;
      const mod = (a) => ((a % N) + N) % N;
      const s = mod(STRIPS[m.reel].indexOf(m.sym) - m.row + off);
      const now = performance.now();
      let t = Math.max(now + minWait, C.reels.readyAt(m.reel) + 15);
      for (let k = 0; k < 4000 && C.reels.baseAt(m.reel, t - lag) !== s; k++) t += 1;
      let t2 = t;
      while (C.reels.baseAt(m.reel, t2 + 1 - lag) === s) t2 += 1;
      return { wait: (t + t2) / 2 - now, reel: m.reel, mission: m };
    }, [off, minWait]);
  }

  /** 1 ゲーム遊ぶ */
  async function game(m, { off = 0, think = 350, rest = 420, name = '' } = {}) {
    const okBefore = await page.evaluate(() => window.__comet.run.ok);
    await setMission(m);
    await tap('#bLever');
    mark(`lever${name}`);
    const h = await untilHit(off, think);
    await adv(h.wait);
    await tap(`.stop[data-r="${h.reel}"]`);
    mark(`hit${name}`, { mission: h.mission, off });
    const others = [0, 1, 2].filter((r) => r !== h.reel);
    await adv(330);
    await tap(`.stop[data-r="${others[0]}"]`);
    await adv(210);
    await tap(`.stop[data-r="${others[1]}"]`);
    await adv(rest);
    const st = await page.evaluate(() => { const r = window.__comet.run; return { games: r.games, ok: r.ok, phase: window.__comet.G.phase }; });
    if (st.ok !== okBefore + (off === 0 ? 1 : 0)) console.warn(`\n思ったとおりにならなかった（${name}）`, st);
    return st;
  }

  /* ---------------- 撮影 ---------------- */

  // タイトル画面：開くところ（登場アニメーション）から撮り、最後にスタートを押す（押した見た目だけ。ゲームは始めない）
  await open(TITLE_DSF);
  await page.evaluate(() => {
    const C = window.__comet;
    C.D.settings.target = 10; C.D.settings.rpm = 80;
    window.__cssSync(0); // いま動いているもの（読み込み時の登場アニメーションなど）を止める
    document.querySelector('#splash').classList.add('gone'); // ゲームから戻ったときと同じにして、登場アニメーションから
  });
  await startTake('title');
  cssSync = true;
  await page.evaluate((v) => { window.__comet.showTitle(); window.__cssSync(v); }, vt);
  mark('intro');
  await adv(TAP_START * 1000);
  // ロゴとスタートの位置（画面の高さ・幅に対する割合。登場アニメーションが終わったあとの形）
  const rects = await page.evaluate(() => Object.fromEntries(['.spLogo', '.spSub', '.spMenu', '#bNew'].map((q) => {
    const r = document.querySelector(q).getBoundingClientRect();
    return [q, { fx: (r.left + r.width / 2) / innerWidth, fy: (r.top + r.height / 2) / innerHeight, fw: r.width / innerWidth, fh: r.height / innerHeight }];
  })));
  await tap('#bNew');
  mark('tapStart', { rects });
  await adv((TITLE_SEC - TAP_START) * 1000);
  cssSync = false;
  await page.evaluate(() => window.__cssRelease());
  await endTake();

  // ゲーム：10 回・標準でスタート
  await open(DSF);
  await page.evaluate(() => { const C = window.__comet; C.D.settings.target = 10; C.D.settings.rpm = 80; });
  await startTake('play');
  await adv(300);
  await page.evaluate(() => document.querySelector('#bNew').click());
  mark('start');
  await adv(1700);

  // 見せる 3 ゲーム：ビタ押し成功 2 回・1 コマ早くて失敗 1 回
  let r = await game(M(1, '7', 0), { name: '1', think: 450, rest: 900 });
  console.log('\nG1', r);
  r = await game(M(2, 'U', 2), { name: '2', think: 380, rest: 900 });
  console.log('G2', r);
  r = await game(M(0, 'U', -1), { name: '3', off: 1, think: 380, rest: 700 });
  console.log('G3', r);

  // 早送りで見せる分（成功が 9 回になるまで。ときどき失敗）
  mark('ff');
  const plan = [0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0];
  for (let i = 0; r.ok < 9 && i < 40; i++) {
    const off = plan[i] ?? 0;
    r = await game(null, { name: `f${i}`, off, think: 150 + (i % 3) * 60, rest: 300 });
  }
  console.log('FF', r);
  mark('ffEnd');
  await adv(400);

  // 最後の 1 回 → クリア
  r = await game(M(0, '7', -2), { name: 'Last', think: 420, rest: 0 });
  console.log('Last', r);
  mark('clear');
  await adv(2400);
  await endTake();

  // グローバルランキング（本物のデータ。読むだけ）
  await adv(600); // 結果の画面が開く
  await page.evaluate(() => window.__comet.world.board('20_80', { fresh: true })); // 先に読んでおく（本当の時間で待つ）
  await page.evaluate(() => { document.querySelector('#sheet').classList.add('hidden'); });
  await startTake('rank');
  await adv(500);
  await tap('#bRank');
  await page.evaluate(() => window.__comet.openRanking(20, 80));
  for (let k = 0; k < 50; k++) {
    if (await page.evaluate(() => !!document.querySelector('#rkList table, #rkList p'))) break;
    await new Promise((res) => setTimeout(res, 200));
  }
  mark('rankOpen');
  await adv(3500);
  await endTake();

  const res = await page.evaluate(() => { const r = window.__comet.run; return { games: r.games, ok: r.ok, time: r.time }; });
  fs.writeFileSync(path.join(OUT, 'events.json'), JSON.stringify({ fps: FPS, width: W * DSF, height: H * DSF, result: res, takes: marks }, null, 1));
  console.log('結果', res);
  await browser.close();
})();
