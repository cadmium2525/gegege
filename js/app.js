/*
 * コメットラッシュ・ビタ押しチャレンジ：画面と操作。
 * ミッションと成功の判定は challenge.js、リール配列は strip.js、絵は reels.js / lcd.js、音は audio.js。
 */
import { N, STRIPS, SYMBOL_NAMES, stripNo, isSeven } from './strip.js';
import { Run, REEL_NAMES, ROWS, MISSION_SYMS, TARGETS, SPEEDS, speedName, rowName, symName, missionText, offsetText } from './challenge.js';
import { Reels } from './reels.js';
import { LCD } from './lcd.js';
import { Sound } from './audio.js';
import { Store, newStats, recordKey, ROW_KEYS } from './store.js';
import { makeSymbols } from './symbols.js';

const $ = (s) => document.querySelector(s);
const now = () => performance.now();
const AUTO_GAP = 150; // 残りのリールを自動で止める間隔（ms）

const store = new Store();
const D = store.data;
const sound = new Sound();
const reels = new Reels($('#reels'));
const lcd = new LCD($('#lcd'));

let run = D.run ? new Run({ snapshot: D.run }) : null;

// 進行中の 1 ゲーム
const G = {
  phase: 'title', // title / idle / spin / settle / clear
  game: null,
  stopsDone: 0,
  revealed: false, // このゲームの成否を表示した（成功の数をすぐ 1 増やして見せる）
  autoTimers: [],
  last: null, // 直前にクリアした記録（結果画面用）
};

/* ---------------- 画面サイズ ---------------- */

function fit() {
  const cab = $('#cab');
  const vw = window.innerWidth, vh = window.innerHeight;
  const k = Math.min(vw / 400, vh / 820);
  cab.style.transform = `scale(${k})`;
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * k);
  reels.resize(400, 300, dpr);
  lcd.resize(384, 196, dpr);
}
window.addEventListener('resize', fit);
fit();

/* ---------------- 記録 ---------------- */

const bestOf = (target, rpm) => { const l = D.records[recordKey(target, rpm)]; return l && l.length ? l[0].g : null; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
const saveRun = () => { D.run = run && !run.finished ? run.snapshot() : null; store.save(); };

/** 1 ゲームの結果を通算のデータに足す */
function addStats(res) {
  const st = D.stats;
  const m = res.mission;
  st.games++;
  if (res.success) st.ok++;
  if (res.orderMiss) { st.miss++; return; }
  const rs = st.reel[m.reel];
  rs.n++;
  if (res.success) rs.ok++;
  else if (res.offset != null && !res.unfinished) rs.off[res.offset] = (rs.off[res.offset] || 0) + 1;
  for (const o of [st.row[m.row], st.sym[m.sym]]) { o.n++; if (res.success) o.ok++; }
}

/* ---------------- 表示 ---------------- */

function updatePanel() {
  const okNow = run ? run.ok + (G.game && G.revealed && G.game.success ? 1 : 0) : 0;
  $('#dGame').textContent = String(run ? run.games : 0);
  $('#dOk').textContent = String(okNow);
  $('#dTarget').textContent = `/${run ? run.target : D.settings.target}`;
  const best = run ? bestOf(run.target, run.rpm) : null;
  $('#dBest').textContent = best ? String(best) : '---';
  const idle = G.phase === 'idle';
  $('#bLever').classList.toggle('ready', idle);
  const t = now();
  const g = G.game;
  document.querySelectorAll('.stop').forEach((b) => {
    const r = Number(b.dataset.r);
    const on = G.phase === 'spin' && reels.isSpinning(r) && reels.ready(r, t);
    b.classList.toggle('on', on);
    b.classList.toggle('target', !!(g && g.success === null && g.mission.reel === r));
  });
  if (run) Object.assign(lcd.info, { target: run.target, ok: okNow, games: run.games, best, speed: speedName(run.rpm) });
}

/* ---------------- チャレンジの始まりと終わり ---------------- */

function startRun(target, rpm) {
  clearAuto();
  run = new Run({ target, rpm });
  G.phase = 'idle';
  G.game = null;
  reels.rpm = rpm;
  reels.target = null;
  lcd.setMode('play');
  lcd.setMission(null);
  lcd.clear();
  lcd.info.newBest = false;
  lcd.info.first = false;
  saveRun();
  updatePanel();
  intro();
}

function resumeRun() {
  G.phase = 'idle';
  reels.rpm = run.rpm;
  lcd.setMode('play');
  lcd.setMission(null);
  updatePanel();
  sound.bgm('bgm_big', { fade: 0.4 });
}

function intro() {
  reels.flash = { kind: 'rainbow', t0: now(), dur: 1400 };
  lcd.burst('#ffd54a', 90);
  lcd.say('CHALLENGE START', { color: '#ffe066', sub: `${run.target}回成功まで何ゲーム？`, size: 34, dur: 2000 });
  sound.bgm(null, { fade: 0.1 });
  sound.play('se_fanfare_big');
  const len = (sound.buf.se_fanfare_big?.buf.duration || 2) * 0.9;
  setTimeout(() => { if (G.phase !== 'title' && G.phase !== 'clear') sound.bgm('bgm_big'); }, len * 1000);
  vibrate([30, 50, 30]);
}

/** 目標回数に届いた（quiet：読み込み直したときの後始末。記録だけ残して演出はしない） */
function clearRun(quiet = false) {
  G.phase = 'clear';
  const key = recordKey(run.target, run.rpm);
  const list = (D.records[key] ||= []);
  const prevBest = list.length ? list[0].g : null;
  const entry = { g: run.games, ok: run.ok, miss: run.miss, at: Date.now() };
  list.push(entry);
  list.sort((a, b) => a.g - b.g || a.at - b.at);
  const rank = list.indexOf(entry) + 1;
  if (list.length > 10) list.length = 10;
  const newBest = rank === 1 && prevBest != null && run.games < prevBest;
  D.stats.clears++;
  D.runs.unshift({ target: run.target, rpm: run.rpm, g: run.games, ok: run.ok, miss: run.miss, at: entry.at });
  if (D.runs.length > 50) D.runs.length = 50;
  G.last = { run, rank: rank <= 10 ? rank : null, newBest, first: prevBest == null, prevBest, key, at: entry.at };
  saveRun();
  store.save(true);
  if (quiet) return;
  Object.assign(lcd.info, { games: run.games, target: run.target, newBest, first: prevBest == null, best: newBest ? prevBest : bestOf(run.target, run.rpm) });
  lcd.setMode('clear');
  lcd.burst('#ffe066', 140);
  lcd.meteor(6, '#ffe066');
  reels.flash = { kind: 'rainbow', t0: now(), dur: 2400 };
  reels.target = null;
  sound.bgm(null, { fade: 0.2 });
  sound.play('se_clear', { delay: 0.1 });
  if (newBest) sound.play('se_best', { delay: 1.6 });
  vibrate([30, 50, 30, 50, 80]);
  updatePanel();
  setTimeout(() => { if (G.phase === 'clear') openResult(); }, 2600);
}

/* ---------------- 1 ゲームの流れ ---------------- */

function lever() {
  if (G.phase === 'clear') { openResult(); return; }
  if (G.phase !== 'idle' || !run || run.done) return;
  const t = now();
  clearAuto();
  const g = run.lever();
  G.game = g;
  G.stopsDone = 0;
  G.revealed = false;
  G.phase = 'spin';
  const m = g.mission;
  reels.target = m.reel;
  reels.targetRow = m.row;
  reels.targetState = null;
  reels.flash = null;
  lcd.setMission(m);
  lcd.msgs = lcd.msgs.filter((x) => x.style !== 'pop');
  sound.play('se_lever');
  sound.play('se_bita_cut', { delay: 0.05 });
  reels.startAll(t);
  saveRun(); // レバーを引いた時点で 1 ゲーム（読み込み直してもやり直せない）
  updatePanel();
  vibrate(8);
}

function stopReel(r, ev, auto = false) {
  if (G.phase !== 'spin') return;
  const t = now();
  if (!reels.isSpinning(r) || !reels.ready(r, t)) return;
  let tp = t;
  if (!auto) {
    if (ev && ev.timeStamp && Math.abs(ev.timeStamp - t) < 300) tp = ev.timeStamp;
    tp -= D.settings.lag || 0;
    tp = Math.max(tp, reels.readyAt(r) + 10);
  }
  const g = G.game;
  const decided = g.success !== null;
  const base = reels.baseAt(r, tp);
  const s = run.stop(r, base);
  const { at } = reels.stopAt(r, s, tp);
  const delay = Math.max(0, (at - t) / 1000);
  G.stopsDone++;
  sound.play(G.stopsDone === 3 ? 'se_stop3' : 'se_stop', { delay });
  if (!auto) vibrate(6);
  if (!decided) {
    // 第 1 停止でこのゲームの成否が決まる
    const m = g.mission;
    setTimeout(() => {
      if (G.game !== g) return;
      G.revealed = true;
      reels.targetState = g.success ? 'ok' : 'ng';
      lcd.setResult(g.success);
      if (g.success) {
        sound.play('se_bita_ok');
        sound.duck(0.35, 1.1);
        lcd.say('SUCCESS!!', { color: '#ffe066', size: 48, dur: 1500 });
        lcd.burst('#ffe066', 70);
        reels.flash = { kind: 'rainbow', t0: now(), dur: 1200 };
        vibrate([15, 30, 15]);
      } else if (!g.first) {
        sound.play('se_bita_ng');
        lcd.say(`押し順ミス！ ${REEL_NAMES[m.reel]}リールから`, { style: 'small', color: '#ff8a8a', dur: 1800 });
      } else {
        sound.play('se_bita_ng');
        lcd.say(offsetText(g.offset), { color: '#bcd', size: 34, dur: 1100 });
      }
      updatePanel();
    }, delay * 1000);
    if (D.settings.autoStop) autoStopRest(at);
  }
  saveRun();
  if (G.stopsDone === 3) {
    G.phase = 'settle';
    setTimeout(settle, Math.max(0, at - t) + 160);
  }
  updatePanel();
}

/** 残りのリールを順に自動で止める（設定） */
function autoStopRest(firstAt) {
  const rest = [0, 1, 2].filter((r) => reels.isSpinning(r));
  rest.forEach((r, k) => {
    const wait = Math.max(0, firstAt - now()) + AUTO_GAP * (k + 1);
    G.autoTimers.push(setTimeout(() => stopReel(r, null, true), wait));
  });
}
function clearAuto() { G.autoTimers.forEach(clearTimeout); G.autoTimers = []; }

function settle() {
  const res = run.settle();
  G.game = null;
  addStats(res);
  D.reelPos = reels.reels.map((r) => r.stopIdx);
  if (res.cleared) { saveRun(); clearRun(); return; }
  G.phase = 'idle';
  saveRun();
  updatePanel();
}

/** 読み込み直したとき、途中だったゲームを終わらせる（成功が決まっていなければ失敗） */
function finishPending() {
  if (!run || !run.game) return;
  const res = run.settle();
  addStats(res);
  if (res.cleared) clearRun(true); // 最後の成功のあとに閉じた：記録だけ残す（このあとタイトルを出す）
  saveRun();
}

/* ---------------- 振動（Android のみ） ---------------- */
function vibrate(p) { if (D.settings.haptics && navigator.vibrate) { try { navigator.vibrate(p); } catch { /* 非対応 */ } } }

/* ---------------- 入力 ---------------- */

function onPress(el, fn) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlock(D.settings.silentPlay);
    fn(e);
  });
}
onPress($('#bLever'), () => lever());
document.querySelectorAll('.stop').forEach((b) => onPress(b, (e) => stopReel(Number(b.dataset.r), e)));
document.addEventListener('keydown', (e) => {
  if (e.repeat || !$('#sheet').classList.contains('hidden') || G.phase === 'title') return;
  sound.unlock(D.settings.silentPlay);
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter' || k === 'arrowdown') { e.preventDefault(); lever(); }
  else if (k === 'j' || k === '1' || k === 'arrowleft') stopReel(0, e);
  else if (k === 'k' || k === '2' || k === 'arrowup') stopReel(1, e);
  else if (k === 'l' || k === '3' || k === 'arrowright') stopReel(2, e);
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => (document.hidden ? sound.suspend() : sound.resume()));

/* ---------------- はじめの画面 ---------------- */

function showTitle() {
  clearAuto();
  G.phase = 'title';
  sound.bgm(null, { fade: 0.3 });
  closeSheet();
  const s = D.settings;
  $('#spTarget').innerHTML = TARGETS.map((n) => `<button data-v="${n}" class="${s.target === n ? 'sel' : ''}">${n}回</button>`).join('');
  $('#spSpeed').innerHTML = SPEEDS.map((p) => `<button data-v="${p.rpm}" class="${s.rpm === p.rpm ? 'sel' : ''}">${p.name}</button>`).join('');
  const best = bestOf(s.target, s.rpm);
  $('#spBest').textContent = best ? `自己ベスト ${best}G（${s.target}回・${speedName(s.rpm)}）` : `${s.target}回・${speedName(s.rpm)}：まだ記録がありません`;
  const cont = run && !run.finished && run.games > 0;
  $('#bContinue').classList.toggle('hidden', !cont);
  $('#spCont').classList.toggle('hidden', !cont);
  if (cont) $('#spCont').textContent = `${run.target}回・${speedName(run.rpm)}：成功 ${run.ok}/${run.target}・${run.games}G`;
  $('#bNew').textContent = cont ? '新しく始める' : 'スタート';
  $('#bNew').classList.toggle('sub', cont);
  $('#splash').classList.remove('gone');
}

$('#splash').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const s = D.settings;
  if (b.parentElement.id === 'spTarget') { s.target = Number(b.dataset.v); store.save(); showTitle(); }
  else if (b.parentElement.id === 'spSpeed') { s.rpm = Number(b.dataset.v); store.save(); showTitle(); }
});
$('#bContinue').addEventListener('click', () => {
  sound.unlock(D.settings.silentPlay);
  $('#splash').classList.add('gone');
  resumeRun();
});
$('#bNew').addEventListener('click', () => {
  sound.unlock(D.settings.silentPlay);
  $('#splash').classList.add('gone');
  startRun(D.settings.target, D.settings.rpm);
});
$('#bSpHelp').addEventListener('click', () => openHelp());

/* ---------------- シート（設定・データ・遊び方・結果） ---------------- */

function openSheet(title, html, after) {
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = html;
  $('#sheetBody').scrollTop = 0;
  $('#sheet').classList.remove('hidden');
  if (after) after($('#sheetBody'));
}
function closeSheet() { $('#sheet').classList.add('hidden'); }
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheet').addEventListener('pointerdown', (e) => { if (e.target.id === 'sheet') closeSheet(); });

$('#bMenu').addEventListener('click', () => { sound.unlock(D.settings.silentPlay); openSettings(); });
$('#bData').addEventListener('click', () => openData());
$('#bHelp').addEventListener('click', () => openHelp());

function openSettings() {
  const s = D.settings;
  const tg = (k, label, note = '') => `<div class="row"><label>${label}${note ? `<small>${note}</small>` : ''}</label><button class="toggle ${s[k] ? 'on' : ''}" data-tg="${k}"></button></div>`;
  const html = `
    <div class="row"><label>押しタイミングの補正 <b id="vLag">${s.lag}</b> ms<small>画面の表示遅れの分だけ、押した時刻を前にずらします。ずれが「遅い」に片寄るなら増やす、「早い」なら減らす</small></label>
      <input type="range" id="sLag" min="-40" max="100" step="5" value="${s.lag}"></div>
    ${tg('dimOthers', '7 以外の図柄を薄くする', 'ほかの図柄を小さく薄い白黒にして、赤7・青7 だけをくっきり見せます')}
    ${tg('autoStop', '残りのリールを自動で止める', 'ビタ押しのリールを止めたら、あとの 2 本は自動で止まります')}
    <div class="row"><label>BGM の音量</label><input type="range" id="sBgm" min="0" max="1" step="0.05" value="${s.bgmVol}"></div>
    <div class="row"><label>効果音の音量</label><input type="range" id="sSe" min="0" max="1" step="0.05" value="${s.seVol}"></div>
    ${tg('silentPlay', '消音スイッチ中も鳴らす', 'iPhone（iOS 17 以降）。次のタッチから有効')}
    ${tg('haptics', '振動', 'Android のみ')}
    <button class="wbtn" id="sTitle">タイトルへ戻る</button>
    <button class="wbtn danger" id="sReset">記録をすべて消す</button>`;
  openSheet('設定', html, (b) => {
    b.querySelector('#sBgm').addEventListener('input', (e) => { s.bgmVol = Number(e.target.value); sound.setVolumes(s.bgmVol, s.seVol); store.save(); });
    b.querySelector('#sSe').addEventListener('input', (e) => { s.seVol = Number(e.target.value); sound.setVolumes(s.bgmVol, s.seVol); store.save(); });
    b.querySelector('#sSe').addEventListener('change', () => sound.play('se_stop'));
    b.querySelector('#sLag').addEventListener('input', (e) => { s.lag = Number(e.target.value); b.querySelector('#vLag').textContent = s.lag; store.save(); });
    b.querySelectorAll('[data-tg]').forEach((el) => el.addEventListener('click', () => {
      const k = el.dataset.tg; s[k] = !s[k]; el.classList.toggle('on', s[k]); store.save();
      reels.dimOthers = s.dimOthers;
    }));
    b.querySelector('#sTitle').addEventListener('click', () => { if (G.phase === 'spin' || G.phase === 'settle') return; showTitle(); });
    b.querySelector('#sReset').addEventListener('click', (e) => {
      // confirm() が使えない環境もあるので、2 回押しで確定
      const el = e.currentTarget;
      if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'もう一度押すと、自己ベスト・履歴・データをすべて消します'; return; }
      if (G.phase === 'spin' || G.phase === 'settle') return;
      store.reset();
      location.reload();
    });
  });
}

/** ずれ（コマ）の分布：◎ が成功 */
function offBars(ok, off) {
  const keys = [-3, -2, -1, 0, 1, 2, 3];
  const sum = (f) => Object.entries(off).filter(([d]) => f(Number(d))).reduce((a, [, v]) => a + v, 0);
  const val = (k) => (k === 0 ? ok : k === -3 ? sum((d) => d <= -3) : k === 3 ? sum((d) => d >= 3) : off[k] || 0);
  const mx = Math.max(1, ...keys.map(val));
  return `<div class="offs">${keys.map((k) => `<div class="ob${k === 0 ? ' hit' : ''}"><i style="height:${Math.round((val(k) / mx) * 100)}%"></i><span>${k === 0 ? '◎' : k < 0 ? `${k === -3 ? '≤' : ''}${-k}遅` : `${k === 3 ? '≥' : ''}${k}早`}</span><b>${val(k)}</b></div>`).join('')}</div>`;
}

/** ずれの片寄りのひとこと（1〜2 コマの惜しいずれだけを見る。大きなずれはたまたま） */
function tendency(off) {
  let early = 0, late = 0;
  for (const [d, v] of Object.entries(off)) { const k = Number(d); if (k >= 1 && k <= 2) early += v; else if (k <= -1 && k >= -2) late += v; }
  if (early + late < 6) return '';
  if (early >= late * 2) return '押すのが早めに片寄っています。⚙ の押しタイミングの補正を減らすと合うかもしれません。';
  if (late >= early * 2) return '押すのが遅めに片寄っています。⚙ の押しタイミングの補正を増やすと合うかもしれません。';
  return '';
}

const fmtDate = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

function openData() {
  const st = D.stats;
  const card = (k, v) => `<div class="card"><span>${k}</span><b>${v}</b></div>`;
  const bestTable = `<table><tr><th>目標</th>${SPEEDS.map((p) => `<th class="n">${p.name}</th>`).join('')}</tr>
    ${TARGETS.map((n) => `<tr><td>${n}回</td>${SPEEDS.map((p) => { const b = bestOf(n, p.rpm); return `<td class="n">${b ? `${b}G` : '-'}</td>`; }).join('')}</tr>`).join('')}</table>`;
  const rowTable = `<table><tr><th>段</th><th class="n">成功 / 挑戦</th><th class="n">成功率</th></tr>
    ${ROWS.map((R) => { const o = st.row[R.row]; return `<tr><td>${R.name}</td><td class="n">${o.ok} / ${o.n}</td><td class="n">${pct(o.ok, o.n)}</td></tr>`; }).join('')}
    ${MISSION_SYMS.map((S) => { const o = st.sym[S.sym]; return `<tr class="sym${S.sym}"><td>${S.name}</td><td class="n">${o.ok} / ${o.n}</td><td class="n">${pct(o.ok, o.n)}</td></tr>`; }).join('')}</table>`;
  const reelsHtml = [0, 1, 2].map((r) => {
    const o = st.reel[r];
    return `<h3>${REEL_NAMES[r]}リール　${o.ok}/${o.n}（${pct(o.ok, o.n)}）</h3>${offBars(o.ok, o.off)}`;
  }).join('');
  const all = st.reel.reduce((a, o) => { a.ok += o.ok; for (const [d, v] of Object.entries(o.off)) a.off[d] = (a.off[d] || 0) + v; return a; }, { ok: 0, off: {} });
  const tip = tendency(all.off);
  const hist = D.runs.slice(0, 30).map((h) => `<tr><td>${fmtDate(h.at)}</td><td>${h.target}回・${speedName(h.rpm)}</td><td class="n"><b>${h.g}G</b></td><td class="n">${pct(h.ok, h.g)}</td></tr>`).join('');
  const html = `
    <div class="cards">
      ${card('総ゲーム数', st.games)}${card('成功率', pct(st.ok, st.games))}${card('クリア', `${st.clears}回`)}
      ${card('成功', `${st.ok}回`)}${card('押し順ミス', `${st.miss}回`)}${card('いま', run && !run.finished ? `${run.ok}/${run.target}・${run.games}G` : '-')}
    </div>
    <h3>自己ベスト（成功までのゲーム数）</h3>${bestTable}
    <h3>段・図柄ごとの成功率</h3>${rowTable}
    ${reelsHtml}
    <p style="color:#999;font-size:12px">◎＝成功。「1遅」は 1 コマ遅く押した（狙った図柄が通り過ぎた）、「1早」は 1 コマ早く押した。押し順ミスは入りません。${tip ? `<br><b style="color:#ffd98a">${tip}</b>` : ''}</p>
    <h3>クリアの履歴</h3>
    <table class="hist"><tr><th>日時</th><th>チャレンジ</th><th class="n">ゲーム数</th><th class="n">成功率</th></tr>${hist || '<tr><td colspan="4">まだありません</td></tr>'}</table>`;
  openSheet('データ', html);
}

/** クリアの結果 */
function openResult() {
  const L = G.last;
  if (!L) return;
  const r = L.run;
  const list = D.records[L.key] || [];
  const offAll = r.reel.reduce((a, o) => { for (const [d, v] of Object.entries(o.off)) a[d] = (a[d] || 0) + v; return a; }, {});
  const tip = tendency(offAll);
  const rank = list.map((e, i) => `<tr class="${e.at === L.at ? 'me' : ''}"><td>${i + 1}位</td><td class="n">${e.g}G</td><td class="n">${pct(e.ok, e.g)}</td><td>${fmtDate(e.at)}</td></tr>`).join('');
  const html = `
    <div class="result">
      <div class="what">${r.target}回チャレンジ・${speedName(r.rpm)}</div>
      <div class="big">${r.games}<small>G</small></div>
      ${L.newBest ? `<div class="nb">自己ベスト更新！（これまで ${L.prevBest}G）</div>` : L.first ? '<div class="nb">はじめての記録！</div>' : L.rank ? `<div class="what">自己ランキング ${L.rank}位</div>` : ''}
    </div>
    <div class="cards">
      <div class="card"><span>成功率</span><b>${pct(r.ok, r.games)}</b></div>
      <div class="card"><span>失敗</span><b>${r.games - r.ok - r.miss}回</b></div>
      <div class="card"><span>押し順ミス</span><b>${r.miss}回</b></div>
    </div>
    <h3>ずれ（このチャレンジ）</h3>${offBars(r.ok, offAll)}
    ${tip ? `<p style="color:#ffd98a;font-size:12px">${tip}</p>` : ''}
    <h3>自己ランキング（${r.target}回・${speedName(r.rpm)}）</h3>
    <table class="rank">${rank}</table>
    <button class="wbtn" id="rShare">結果をシェア</button>
    <div class="btns"><button class="wbtn go" id="rAgain">もう一度</button><button class="wbtn" id="rTitle">タイトルへ</button></div>`;
  openSheet('CLEAR!!', html, (b) => {
    b.querySelector('#rAgain').addEventListener('click', () => { closeSheet(); startRun(r.target, r.rpm); });
    b.querySelector('#rTitle').addEventListener('click', () => showTitle());
    b.querySelector('#rShare').addEventListener('click', (e) => share(r, L, e.currentTarget));
  });
}

async function share(r, L, btn) {
  const url = location.href.split(/[?#]/)[0];
  // URL は文章の中に入れて、text だけで渡す。url を別に渡すと、X や LINE など多くのアプリが URL だけを投稿文にしてしまう
  const text = `COMET RUSH ビタ押しチャレンジ\n${r.target}回成功まで ${r.games}G（${speedName(r.rpm)}・成功率 ${pct(r.ok, r.games)}）${L.newBest ? '\n自己ベスト更新！' : ''}\n${url}`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text);
    btn.textContent = 'コピーしました';
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    btn.insertAdjacentHTML('afterend', `<textarea readonly style="width:100%;height:84px;margin-top:6px;background:#111;color:#eee;border:1px solid #444;border-radius:8px">${text}</textarea>`);
  }
}

function symImgs() {
  const s = makeSymbols(92, 64);
  const out = {};
  for (const [k, c] of Object.entries(s)) out[k] = c.toDataURL();
  return out;
}

function openHelp() {
  const im = symImgs();
  const img = (k) => `<img class="sym" src="${im[k]}" alt="${SYMBOL_NAMES[k]}">`;
  const rows = STRIPS[0].map((_, i) => `<div>${stripNo(i)}</div>${[0, 1, 2].map((r) => { const k = STRIPS[r][i]; return `<img class="${isSeven(k) ? `sym${k}` : ''}" src="${im[k]}" alt="${SYMBOL_NAMES[k]}">`; }).join('')}`).join('');
  const html = `
    <h3>ルール</h3>
    <p>レバーを引くたびに、<b>ミッション</b>がランダムに 1 つ出ます。たとえば「右リールの ${img('U')} 青7 を中段に！」「中リールの ${img('7')} 赤7 を枠下に！」。</p>
    <p>光ったリールを<b>最初に</b>止めて、指定の 7 を指定の段に止めれば成功。このゲームのリールは<b>すべりません</b>（押した瞬間の位置でそのまま止まる）。1 コマでもずれたら失敗で、何コマ早かった・遅かったかが出ます。最初に別のリールを止めると<b>押し順ミス</b>で失敗です。</p>
    <p>成功が目標の回数（10・20・50 回）に届くまでの<b>ゲーム数</b>が記録です。少ないほど上手。速さ（標準・ゆっくり・練習）ごとに自己ベストを残します。</p>
    <h3>段の名前</h3>
    <table>
      ${ROWS.map((R) => `<tr><td><b>${R.name}</b></td><td>${{ '-2': '上段のすぐ上。窓の上のふちに少しだけ見えるところ', '-1': '窓のいちばん上', 0: '窓のまんなか', 1: '窓のいちばん下', 2: '下段のすぐ下。窓の下のふちに少しだけ見えるところ' }[R.row]}</td></tr>`).join('')}
    </table>
    <p>リールは<b>下向き</b>に回ります。枠上は 7 が窓に入ってくる 1 コマ前、枠下は 7 が下段を抜けた直後に押します。</p>
    <h3>コツ</h3>
    <p>標準の速さ（80 回転/分）では 1 コマが約 0.04 秒。7 の色と下地を目で追って、リズムで押しましょう。まずは「ゆっくり」「練習」で。適当に押したときの成功率は 1/20（5%）です。</p>
    <p>ずれが毎回同じ向きなら ⚙ の<b>押しタイミングの補正</b>で直せます。▦ のデータでリール・段ごとの成功率とずれの片寄りが見られます。</p>
    <p>途中でやめても、次に開いたときに続きから遊べます。レバーを引いたあとに読み込み直すと、そのゲームは（まだ成功していなければ）失敗になります。</p>
    <p>キーボードなら Space＝レバー、J/K/L（または 1/2/3）＝左・中・右の停止。</p>
    <h3>リール配列</h3>
    <p style="color:#999;font-size:12px">20 コマ。番号はいちばん下が 1。リールは下向きに回るので、中段には番号の大きいコマが次々に来ます（20 の次は 1）。赤7 はどのリールも 16 番、青7 は左 10 番・中 6 番・右 2 番。</p>
    <div class="strip"><div></div><div>左</div><div>中</div><div>右</div>${rows}</div>
    <p style="color:#999;font-size:12px;margin-top:16px">記録はこの端末（ブラウザ）の中にだけ保存されます。友だちと競うときは結果画面の「シェア」で。<br>名前・図柄・演出・音はオリジナルです。BGM・効果音は「おとだけ／かなでる」の作曲・効果音エンジンで作りました。</p>`;
  openSheet('遊び方', html);
}

/* ---------------- 描画ループ ---------------- */

function frame() {
  const t = now();
  reels.draw(t);
  lcd.draw(t);
  if (G.phase === 'spin') updatePanel();
  requestAnimationFrame(frame);
}

/* ---------------- 起動 ---------------- */

reels.dimOthers = D.settings.dimOthers;
reels.reels.forEach((r, i) => { r.stopIdx = D.reelPos?.[i] ?? 4; });
if (run && run.finished) { run = null; saveRun(); }
finishPending();
if (run) reels.rpm = run.rpm;
sound.setVolumes(D.settings.bgmVol, D.settings.seVol);
sound.loadManifest();
updatePanel();
showTitle();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// デバッグ・テスト用
window.__comet = { get run() { return run; }, G, D, reels, lcd, sound, startRun, showTitle, N, missionText, rowName, symName, newStats, ROW_KEYS };
