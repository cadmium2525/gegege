/*
 * コメットラッシュ：画面と操作。台の中身は machine.js、絵は reels.js / lcd.js、音は audio.js。
 */
import { Machine, STRIPS, SYMBOL_NAMES, BIG_MAX, REG_MAX, BIG_DEN, REG_DEN, tenpai, PAY, ROLES, evaluate, N, stripNo } from './machine.js';
import { Reels } from './reels.js';
import { LCD } from './lcd.js';
import { Sound } from './audio.js';
import { Store, newStats } from './store.js';
import { BigMachine, CHALLENGES, FREQS } from './bigmode.js';
import { makeSymbols } from './symbols.js';

const $ = (s) => document.querySelector(s);
const now = () => performance.now();
const WAIT_MS = 4100;
const RM_LATE = 5; // リーチ目モード：ボーナス成立から何ゲーム後にランプを光らせるか

const store = new Store();
const D = store.data;
const sound = new Sound();
const reels = new Reels($('#reels'));
const lcd = new LCD($('#lcd'));

const actualSetting = () => (D.settings.setting === 'random' ? D.hidden : D.settings.setting);
// モード：big（BIG ビタ押し）／ normal（通常台）。データと台の状態はモードごとに別
const bigMode = () => D.settings.mode === 'big';
const S = () => (bigMode() ? D.bigStats : D.stats);
function makeMachine() {
  return bigMode()
    ? new BigMachine({ setting: actualSetting(), snapshot: D.bigMachine, freq: FREQS[D.settings.bitaFreq] ?? 1 })
    : new Machine({ setting: actualSetting(), snapshot: D.machine });
}
const saveMachine = () => { if (bigMode()) D.bigMachine = machine.snapshot(); else D.machine = machine.snapshot(); };
let machine = makeMachine();

// 進行中の 1 ゲーム
const G = {
  phase: 'idle', // idle / wait / spin / settle
  bet: false,
  free: false, // リプレイで次のベットが無料
  lastLever: -1e9,
  game: null,
  stopsDone: 0,
  pay: 0,
  artGot: 0, // 今回の ART で増えた枚数
  bonusGot: 0,
  waitTimer: 0,
};
G.free = machine.replay;
if (G.free) G.bet = true;

/* ---------------- 画面サイズ ---------------- */

function fit() {
  const cab = $('#cab');
  const vw = window.innerWidth, vh = window.innerHeight;
  const k = Math.min(vw / 400, vh / 820);
  cab.style.transform = `scale(${k})`;
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * k);
  reels.resize(400, 250, dpr);
  lcd.resize(384, 220, dpr);
}
window.addEventListener('resize', fit);
fit();

/* ---------------- 表示 ---------------- */

function updatePanel() {
  const w = D.wallet, st = S();
  $('#dCredit').textContent = String(w.credit);
  $('#dPay').textContent = String(G.pay);
  let label = 'GAME', val = st.since;
  if (machine.state === 'BIG' || machine.state === 'REG') { label = 'BONUS'; val = machine.bonusPaid; }
  else if (machine.inArt) { label = 'RUSH'; val = machine.art; }
  $('#dInfoL').textContent = label;
  $('#dInfo').textContent = String(val);
  $('#dPool').textContent = String(w.pool);
  const diff = st.out - st.in;
  $('#dDiff').textContent = (diff > 0 ? '+' : '') + diff;
  ['l1', 'l2', 'l3'].forEach((id) => $('#' + id).classList.toggle('on', G.bet));
  const idle = G.phase === 'idle';
  $('#bBet').classList.toggle('ready', idle && !G.bet);
  $('#bLever').classList.toggle('ready', idle && (G.bet || canPay()));
  $('#bLever').classList.toggle('wait', G.phase === 'wait');
  $('#bLend').classList.toggle('hint', idle && !G.bet && !canPay());
  const t = now();
  document.querySelectorAll('.stop').forEach((b) => {
    const r = Number(b.dataset.r);
    const on = G.phase === 'spin' && reels.isSpinning(r) && reels.ready(r, t);
    b.classList.toggle('on', on);
    b.classList.toggle('target', !!(G.game && G.game.bita && G.game.bita.reel === r));
    b.classList.toggle('navi', !!(reels.nav && reels.nav.order[0] === r && reels.nav.first));
  });
  lcd.info.games = st.since;
  lcd.info.artLeft = machine.art;
  lcd.info.artGot = machine.inArt ? G.artGot : null;
  lcd.info.bonusPaid = machine.bonusPaid;
  lcd.info.bonusMax = machine.state === 'BIG' ? BIG_MAX : REG_MAX;
  lcd.info.stock = machine.art;
  lcd.info.bita = bigMode() ? { games: machine.bonusGames, ok: st.cur.ok, n: st.cur.n } : null;
}

function sceneMode() {
  if (machine.state === 'BIG') return 'big';
  if (machine.state === 'REG') return 'reg';
  if (D.notice && D.notice.lit) return 'kakutei';
  if (machine.inArt) return 'art';
  if (D.zencho > 0) return 'zencho';
  return 'normal';
}

function sceneBgm() {
  const m = sceneMode();
  return { big: 'bgm_big', reg: 'bgm_reg', kakutei: 'bgm_chance', art: 'bgm_art' }[m] || null;
}

function refreshScene() {
  lcd.setMode(sceneMode());
  sound.bgm(sceneBgm());
  updatePanel();
}

/* ---------------- メダル ---------------- */

function canPay() { return D.wallet.credit + D.wallet.pool >= 3; }

function bet() {
  if (G.phase !== 'idle' || G.bet) return false;
  const w = D.wallet;
  if (w.credit < 3) {
    const need = Math.min(50 - w.credit, w.pool);
    w.credit += need; w.pool -= need;
  }
  if (w.credit < 3) {
    lcd.say('メダルを借りてください', { style: 'small', color: '#ffd54a', dur: 1500 });
    return false;
  }
  w.credit -= 3;
  S().in += 3;
  G.bet = true;
  G.free = false;
  sound.play('se_bet');
  store.save();
  updatePanel();
  return true;
}

function lend() {
  D.wallet.pool += 50;
  D.wallet.lent += 50;
  sound.play('se_pay', { rate: 0.8 });
  store.save();
  updatePanel();
}

function payout(n) {
  const w = D.wallet;
  const room = 50 - w.credit;
  const toCredit = Math.min(room, n);
  w.credit += toCredit;
  w.pool += n - toCredit;
  S().out += n;
}

/* ---------------- 1 ゲームの流れ ---------------- */

function lever() {
  if (G.phase !== 'idle') return;
  if (!G.bet) { if (!D.settings.autoBet || !bet()) return; }
  const t = now();
  const left = D.settings.wait ? G.lastLever + WAIT_MS - t : 0;
  if (left > 0) {
    G.phase = 'wait';
    updatePanel();
    G.waitTimer = setTimeout(() => startGame(), left);
    return;
  }
  startGame();
}

function startGame() {
  const t = now();
  G.lastLever = t;
  G.phase = 'spin';
  G.stopsDone = 0;
  G.pay = 0;
  const wasArt = machine.inArt;
  const g = machine.lever();
  G.game = g;
  const st = S();
  st.games++;
  if (g.state === 'NORMAL') st.since++;
  if (wasArt) st.artGames++;
  if (D.zencho > 0) D.zencho--;
  reels.lines = null;
  reels.flash = null;
  reels.nav = null;
  reels.target = null;
  reels.dim = false;
  // ナビ（ART 中の押し順ベル）
  if (g.nav && g.nav.show) {
    const f = g.nav.first;
    reels.nav = { first: true, order: [f, ...[0, 1, 2].filter((r) => r !== f)] };
    sound.play('se_navi');
  } else if (machine.inArt || wasArt) {
    reels.nav = { first: false, order: [0, 1, 2] };
  }
  // ボーナス成立時の告知タイミング
  //   ランプ告知：レバーオン時 35%・第3停止 45%・次ゲーム 20%
  //   リーチ目モード：すぐには光らない（RM_LATE ゲーム後に光る）。出目で見抜く
  if (g.newBonus && !bigMode()) {
    const r = Math.random();
    const when = D.settings.notice === 'rm' ? 'late' : r < 0.35 ? 'lever' : r < 0.8 ? 'third' : 'next';
    D.notice = { bonus: g.newBonus, lit: false, when, at: st.games };
  }
  let leverSE = 'se_lever';
  const n = bigMode() ? null : D.notice;
  if (n && !n.lit && (n.when === 'lever' || (n.when === 'next' && n.at < st.games) || (n.when === 'late' && st.games - n.at >= RM_LATE))) {
    lightLamp(g.state === 'NORMAL' && D.notice.when === 'lever' ? 'lever' : 'next');
    leverSE = null;
  }
  // ビタ押しチャンス
  if (g.bita) {
    reels.target = g.bita.reel;
    reels.targetRow = g.bita.row || 0;
    st.counts.BITA++;
    const name = ['左', '中', '右'][g.bita.reel];
    const where = { '-1': '上段', 0: '中段', 1: '下段', 2: '枠下' }[g.bita.row || 0];
    const what = g.bita.sym === '7' ? '赤7' : '彗星';
    lcd.say('BITA CHANCE!!', { style: 'band', color: '#ffd54a', sub: `${name}リールを最初に・${what}を${where}にビタ押し！`, dur: 2600, size: 48 });
    sound.play('se_bita_cut');
  }
  leverEffects(g);
  if (leverSE) sound.play(leverSE);
  reels.startAll(t);
  refreshScene();
  vibrate(8);
}

/** レバーオン時の液晶演出（成立役で出やすさが変わる） */
function leverEffects(g) {
  if (g.state !== 'NORMAL') return;
  const hot = !!g.newBonus || g.events.some((e) => e.type === 'artWin');
  const r = Math.random();
  if (g.small === 'CHERRY_BIG') {
    reels.flash = { kind: 'rainbow', t0: now(), dur: 1200 };
    lcd.meteor(6, '#ffe066');
    sound.play('se_rare', { delay: 0.05 });
    return;
  }
  const rare = ['CHERRY', 'SUIKA', 'CHANCE'].includes(g.small);
  let p = hot ? 0.45 : rare ? 0.25 : 0.03;
  if (machine.inArt) p *= 0.5;
  if (r < p) {
    const gold = hot && Math.random() < 0.4;
    lcd.meteor(gold ? 3 : 1, gold ? '#ffd54a' : '#bfe6ff');
    sound.play('se_meteor', { delay: 0.12 });
    if (hot && !machine.inArt && Math.random() < 0.5) D.zencho = Math.max(D.zencho || 0, 1);
  }
}

function lightLamp(when) {
  if (!D.notice || D.notice.lit) return;
  D.notice.lit = true;
  reels.lamp = 1;
  reels.flash = { kind: 'flash', t0: now(), dur: 900 };
  sound.play('se_kokuchi');
  lcd.burst('#ffe066');
  lcd.info.aim = '赤7 か BAR を狙え！';
  refreshScene();
  vibrate([20, 40, 20]);
  store.save();
}

function stopReel(r, ev) {
  if (G.phase !== 'spin') return;
  const t = now();
  if (!reels.isSpinning(r) || !reels.ready(r, t)) return;
  let tp = ev && ev.timeStamp && Math.abs(ev.timeStamp - t) < 300 ? ev.timeStamp : t;
  tp -= D.settings.lag || 0;
  tp = Math.max(tp, reels.reels[r].t0 + 330);
  const base = reels.baseAt(r, tp);
  const s = machine.stop(r, base);
  const { at } = reels.stopAt(r, s, tp);
  const delay = Math.max(0, (at - t) / 1000);
  G.stopsDone++;
  const g = G.game;
  const nth = G.stopsDone;
  sound.play(nth === 3 ? 'se_stop3' : 'se_stop', { delay });
  vibrate(6);
  // ビタ押しの結果
  if (g.bita && g.bita.reel === r && g.bita.success != null) {
    setTimeout(() => {
      if (g.bita.success) {
        sound.play('se_bita_ok');
        lcd.say('SUCCESS!!', { color: '#ffe066', size: 50, dur: 1400 });
        lcd.burst('#ffe066', 90);
        reels.flash = { kind: 'rainbow', t0: now(), dur: 700 };
        S().counts.BITA_OK++;
      } else {
        sound.play('se_bita_ng');
        // 何コマずれたか（早い＝押すのが早すぎた）
        const off = g.bita.offset;
        lcd.say(off ? `${Math.abs(off)}コマ${off > 0 ? '早い' : '遅い'}` : 'おしい…', { color: '#9ab', size: 36, dur: 1300 });
      }
      reels.target = null;
    }, delay * 1000);
  } else if (g.bita && g.bita.success === false && reels.target != null) {
    reels.target = null;
    lcd.say('第1停止はビタ押しリールから！', { style: 'small', color: '#ff8a8a', dur: 1600 });
  }
  // テンパイ音
  if (nth === 2 && g.state === 'NORMAL') {
    const tp2 = tenpai(g.stops);
    if (tp2.length) sound.play('se_tenpai', { delay: delay + 0.03 });
  }
  if (nth === 3) {
    G.phase = 'settle';
    setTimeout(settle, Math.max(0, at - t) + 140);
  }
  updatePanel();
}

function settle() {
  const g = G.game;
  const prevState = machine.state;
  const res = machine.settle();
  const st = S();
  const big = bigMode();
  if (res.pay) payout(res.pay);
  G.pay = res.pay;
  // 役のカウント
  if (!big) {
    for (const r of res.roles) if (st.counts[r.name] != null) st.counts[r.name]++;
    // チェリー揃いもチェリーとして数える（上段チェリーが一緒にそろったときは 1 回だけ）
    if (res.roles.some((r) => r.name === 'CHERRY_BIG') && !res.roles.some((r) => r.name === 'CHERRY')) st.counts.CHERRY++;
  } else if (res.bita) {
    // BIG ビタ押しモード：挑戦ごとの成功数と、ずれ（コマ）の分布
    const b = st.bita[res.bita.id];
    b.n++;
    st.cur.n++;
    if (res.bita.success) { b.ok++; st.cur.ok++; }
    else if (!res.bita.first) b.order++;
    else b.off[res.bita.offset] = (b.off[res.bita.offset] || 0) + 1;
  } else if (res.pay) st.counts.BELL++;
  // 当たったラインを光らせる（リーチ目は光らせない：自分で見抜く。左リールだけのチェリーとチャンス目も光らせない）
  const won = res.roles.filter((r) => !ROLES[r.name].rm);
  const lines = won.filter((r) => r.name !== 'CHERRY').flatMap((r) => r.lines);
  if (lines.length && res.showLines !== false && !won.some((r) => r.name === 'CHANCE')) {
    reels.lines = { lines, t0: now(), color: res.replay ? 'rgba(80,170,255,0.9)' : 'rgba(255,70,70,0.9)' };
  }
  if (g.art) G.artGot += res.pay + (res.replay ? 3 : 0) - 3;
  // 音
  const names = big ? [] : res.roles.map((r) => r.name);
  if (names.includes('CHERRY') || names.includes('CHERRY_BIG') || names.includes('SUIKA')) sound.play('se_rare');
  if (names.includes('CHANCE')) sound.play('se_rare', { rate: 0.85 });
  if (res.replay) sound.play('se_replay');
  else if (res.pay) payCount(res.pay);
  // 後告知
  if (D.notice && !D.notice.lit && D.notice.when === 'third' && prevState === 'NORMAL' && !res.bonusStart) setTimeout(() => lightLamp('third'), 120);
  // ボーナス
  if (res.bonusStart) bonusStart(res.bonusStart);
  if (res.bonusEnd) { if (big) bigEnd(res); else bonusEnd(res.bonusEnd); }
  // ART
  for (const e of res.events) {
    if (e.type === 'artWin') {
      lcd.say('COMET RUSH', { color: '#5ef1ff', sub: `${e.games}G 突入！`, size: 46, dur: 2400 });
      lcd.meteor(8, '#5ef1ff');
      sound.play('se_artwin');
    } else if (e.type === 'artAdd' || e.type === 'bitaAdd') {
      const big = e.games >= 30;
      lcd.say(`+${e.games}G`, { color: big ? '#ff5ea8' : '#ffe066', size: big ? 64 : 54, dur: 1700, delay: 250 });
      sound.play('se_artadd', { delay: 0.25 });
      if (e.type === 'bitaAdd' && prevState !== 'NORMAL') lcd.say(`RUSH ストック +${e.games}G`, { style: 'small', color: '#5ef1ff', dur: 1800 });
    }
  }
  if (res.artStart) {
    if (!D.inArtRun) { D.inArtRun = true; st.artFirst++; G.artGot = 0; st.history.unshift({ type: 'ART', at: st.since, games: machine.art, total: st.games }); }
    if (!res.events.some((e) => e.type === 'artWin')) {
      lcd.say('COMET RUSH', { color: '#5ef1ff', sub: `${machine.art}G スタート！`, size: 46, dur: 2400, delay: 600 });
      sound.play('se_artwin', { delay: 0.6 });
    }
  }
  if (res.artEnd) {
    D.inArtRun = false;
    lcd.say('RUSH END', { color: '#9ff', sub: `獲得 ${Math.max(0, G.artGot)}枚`, size: 44, dur: 3200 });
    sound.play('se_end');
  }
  // スランプグラフ
  const diff = st.out - st.in;
  st.diff = diff;
  st.maxDiff = Math.max(st.maxDiff, diff);
  st.minDiff = Math.min(st.minDiff, diff);
  if (st.games % 5 === 0) { st.slump.push(diff); if (st.slump.length > 4000) st.slump = st.slump.filter((_, i) => i % 2 === 0); }
  // 次のゲーム
  G.bet = false;
  G.free = false;
  if (res.replay) { G.bet = true; G.free = true; }
  G.phase = 'idle';
  saveMachine();
  refreshScene();
  store.save();
}

function payCount(n) {
  const k = Math.min(n, 15);
  for (let i = 0; i < k; i++) sound.play('se_pay', { delay: i * 0.055, vol: 0.8 });
}

function bonusStart(type) {
  const st = D.stats;
  if (type === 'BIG') st.big++; else st.reg++;
  st.history.unshift({ type, at: st.since, total: st.games });
  if (st.history.length > 200) st.history.length = 200;
  st.since = 0;
  D.notice = null;
  D.zencho = 0;
  reels.lamp = 0;
  G.bonusGot = 0;
  reels.flash = { kind: 'rainbow', t0: now(), dur: 2000 };
  lcd.burst(type === 'BIG' ? '#ff6b6b' : '#6bb6ff', 120);
  sound.bgm(null, { fade: 0.1 });
  sound.play(type === 'BIG' ? 'se_fanfare_big' : 'se_fanfare_reg');
  lcd.setMode(type === 'BIG' ? 'big' : 'reg');
  // ファンファーレのあとに BGM
  const len = (sound.buf[type === 'BIG' ? 'se_fanfare_big' : 'se_fanfare_reg']?.buf.duration || 2) * 0.9;
  setTimeout(() => { if (machine.state === type) sound.bgm(sceneBgm()); }, len * 1000);
  vibrate([30, 50, 30, 50, 60]);
}

/** BIG ビタ押しモード：BIG 終了 → 結果を出して、次の BIG のファンファーレ */
function bigEnd(res) {
  const st = S();
  const r = res.bigResult;
  const cur = st.cur;
  st.big++;
  st.history.unshift({ type: 'BIG', games: r.games, paid: r.paid, n: cur.n, ok: cur.ok, total: st.games });
  if (st.history.length > 200) st.history.length = 200;
  if (!st.best || r.games < st.best) st.best = r.games;
  st.cur = { n: 0, ok: 0 };
  const net = r.paid - r.games * 3;
  lcd.say('BIG 終了', { color: '#fff', sub: `${r.games}G・ビタ ${cur.ok}/${cur.n}・純増 ${net > 0 ? '+' : ''}${net}枚`, size: 40, dur: 3000 });
  sound.play('se_end');
  setTimeout(() => { if (bigMode()) bigIntro(); }, 3200);
}

function bigIntro() {
  reels.flash = { kind: 'rainbow', t0: now(), dur: 2000 };
  lcd.burst('#ff6b6b', 120);
  lcd.say('BIG BONUS', { color: '#ffe066', sub: `${S().big + 1} 回目`, size: 44, dur: 2200 });
  sound.bgm(null, { fade: 0.1 });
  sound.play('se_fanfare_big');
  lcd.setMode('big');
  const len = (sound.buf.se_fanfare_big?.buf.duration || 2) * 0.9;
  setTimeout(() => { if (bigMode() && machine.state === 'BIG') sound.bgm(sceneBgm()); }, len * 1000);
  vibrate([30, 50, 30, 50, 60]);
}

/** モードの切りかえ（台の状態とデータはモードごとに保存） */
function switchMode(mode) {
  if (G.phase !== 'idle' || D.settings.mode === mode) return;
  saveMachine();
  D.settings.mode = mode;
  machine = makeMachine();
  window.__comet.machine = machine;
  G.free = false;
  reels.target = null;
  reels.nav = null;
  reels.lines = null;
  reels.lamp = !bigMode() && D.notice && D.notice.lit ? 1 : 0;
  store.save();
  refreshScene();
}

function bonusEnd(type) {
  const paid = machine.bonusPaid;
  lcd.say(`${type === 'BIG' ? 'BIG' : 'REG'} 終了`, { color: '#fff', sub: `獲得 ${paid}枚${machine.art ? ` ／ RUSH ${machine.art}G` : ''}`, size: 40, dur: 3000 });
  sound.play('se_end');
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
onPress($('#bBet'), () => bet());
onPress($('#bLend'), () => lend());
document.querySelectorAll('.stop').forEach((b) => onPress(b, (e) => stopReel(Number(b.dataset.r), e)));
document.addEventListener('keydown', (e) => {
  if (e.repeat || !$('#sheet').classList.contains('hidden')) return;
  sound.unlock(D.settings.silentPlay);
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter' || k === 'arrowdown') { e.preventDefault(); lever(); }
  else if (k === 'b' || k === 'arrowup') bet();
  else if (k === 'j' || k === '1' || k === 'arrowleft') stopReel(0, e);
  else if (k === 'k' || k === '2') stopReel(1, e);
  else if (k === 'l' || k === '3' || k === 'arrowright') stopReel(2, e);
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => (document.hidden ? sound.suspend() : sound.resume()));

function start(mode) {
  sound.unlock(D.settings.silentPlay);
  $('#splash').classList.add('gone');
  switchMode(mode);
  refreshScene();
  if (bigMode() && machine.bonusGames === 0) setTimeout(bigIntro, 200);
}
$('#bStartBig').addEventListener('click', () => start('big'));
$('#bStartNormal').addEventListener('click', () => start('normal'));

/* ---------------- シート（設定・データ・遊び方） ---------------- */

function openSheet(title, html, after) {
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = html;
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
  const sel = (v) => (String(s.setting) === String(v) ? 'sel' : '');
  const html = `
    <div class="row"><label>モード<small>BIG ビタ押し：ずっと BIG。毎ゲーム 3 種類のビタ押しのどれかが出ます</small></label>
      <select id="sMode"><option value="big">BIG ビタ押し</option><option value="normal">通常台</option></select></div>
    <div class="row"><label>ビタ押しの頻度<small>BIG ビタ押しモードで、ビタ押しが出るゲームの割合（ほかはベル）</small></label>
      <select id="sFreq"><option value="0">毎ゲーム</option><option value="1">2 回に 1 回</option><option value="2">4 回に 1 回</option></select></div>
    <div class="row"><label>設定<small>「?」は 1〜6 のどれかを隠して遊べます。データ画面で答え合わせ</small></label>
      <div class="seg6">${['random', 1, 2, 3, 4, 5, 6].map((v) => `<button data-set="${v}" class="${sel(v)}">${v === 'random' ? '?' : v}</button>`).join('')}</div></div>
    <div class="row"><label>BGM の音量</label><input type="range" id="sBgm" min="0" max="1" step="0.05" value="${s.bgmVol}"></div>
    <div class="row"><label>効果音の音量</label><input type="range" id="sSe" min="0" max="1" step="0.05" value="${s.seVol}"></div>
    <div class="row"><label>リールの速さ<small>本物は約 80 回転/分。ビタ押しの練習にはゆっくりを</small></label>
      <select id="sRpm"><option value="80">標準（80回転）</option><option value="65">ゆっくり（65）</option><option value="50">練習（50）</option></select></div>
    <div class="row"><label>押しタイミングの補正 <b id="vLag">${s.lag}</b> ms<small>画面の表示遅れの分だけ、押した時刻を前にずらします。ビタが「遅れる」なら増やす、「早い」なら減らす</small></label>
      <input type="range" id="sLag" min="-40" max="100" step="5" value="${s.lag}"></div>
    <div class="row"><label>ボーナス告知<small>リーチ目モード：ランプはすぐには光りません（成立から ${RM_LATE}G 後）。出目でボーナスを見抜こう</small></label>
      <select id="sNotice"><option value="lamp">ランプで告知</option><option value="rm">リーチ目モード</option></select></div>
    <div class="row"><label>ウェイト（4.1秒）<small>前のレバーオンから 4.1 秒たつまで回らない</small></label><button class="toggle ${s.wait ? 'on' : ''}" data-tg="wait"></button></div>
    <div class="row"><label>レバーで自動ベット</label><button class="toggle ${s.autoBet ? 'on' : ''}" data-tg="autoBet"></button></div>
    <div class="row"><label>消音スイッチ中も鳴らす<small>iPhone（iOS 17 以降）。次のタッチから有効</small></label><button class="toggle ${s.silentPlay ? 'on' : ''}" data-tg="silentPlay"></button></div>
    <div class="row"><label>振動<small>Android のみ</small></label><button class="toggle ${s.haptics ? 'on' : ''}" data-tg="haptics"></button></div>
    <button class="wbtn danger" id="sReset">データとメダルをリセット（設定は「?」なら打ち直し）</button>`;
  openSheet('設定', html, (b) => {
    b.querySelectorAll('[data-set]').forEach((el) => el.addEventListener('click', () => {
      const v = el.dataset.set === 'random' ? 'random' : Number(el.dataset.set);
      s.setting = v;
      machine.setSetting(actualSetting());
      b.querySelectorAll('[data-set]').forEach((x) => x.classList.toggle('sel', x === el));
      store.save();
    }));
    b.querySelector('#sMode').value = s.mode;
    b.querySelector('#sMode').addEventListener('change', (e) => {
      if (G.phase !== 'idle') { e.target.value = s.mode; return; }
      switchMode(e.target.value);
      if (bigMode() && machine.bonusGames === 0) bigIntro();
    });
    b.querySelector('#sFreq').value = String(s.bitaFreq);
    b.querySelector('#sFreq').addEventListener('change', (e) => { s.bitaFreq = Number(e.target.value); if (machine.freq != null) machine.freq = FREQS[s.bitaFreq]; store.save(); });
    b.querySelector('#sNotice').value = s.notice;
    b.querySelector('#sNotice').addEventListener('change', (e) => { s.notice = e.target.value; store.save(); });
    b.querySelector('#sRpm').value = String(s.rpm);
    b.querySelector('#sRpm').addEventListener('change', (e) => { s.rpm = Number(e.target.value); reels.rpm = s.rpm; store.save(); });
    b.querySelector('#sBgm').addEventListener('input', (e) => { s.bgmVol = Number(e.target.value); sound.setVolumes(s.bgmVol, s.seVol); store.save(); });
    b.querySelector('#sSe').addEventListener('input', (e) => { s.seVol = Number(e.target.value); sound.setVolumes(s.bgmVol, s.seVol); store.save(); });
    b.querySelector('#sSe').addEventListener('change', () => sound.play('se_stop'));
    b.querySelector('#sLag').addEventListener('input', (e) => { s.lag = Number(e.target.value); b.querySelector('#vLag').textContent = s.lag; store.save(); });
    b.querySelectorAll('[data-tg]').forEach((el) => el.addEventListener('click', () => {
      const k = el.dataset.tg; s[k] = !s[k]; el.classList.toggle('on', s[k]); store.save();
    }));
    b.querySelector('#sReset').addEventListener('click', (e) => {
      // confirm() が使えない環境もあるので、2 回押しで確定
      const el = e.currentTarget;
      if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = 'もう一度押すと、ゲーム数・履歴・メダルをすべて消します'; return; }
      if (G.phase !== 'idle') return;
      store.reset(true);
      Object.assign(D, store.data);
      location.reload();
    });
  });
}

function openData() {
  if (bigMode()) return openBigData();
  const st = D.stats;
  const g = st.games || 0;
  const r = (n) => (n ? `1/${(g / n).toFixed(1)}` : '-');
  const diff = st.out - st.in;
  const card = (k, v, cls = '') => `<div class="card"><span>${k}</span><b class="${cls}">${v}</b></div>`;
  const hist = st.history.slice(0, 40).map((h, i) => `<tr><td>${i + 1}</td><td class="${h.type}">${h.type === 'ART' ? 'RUSH' : h.type}</td><td class="n">${h.at}G</td><td class="n">${h.type === 'ART' ? `${h.games}G` : ''}</td><td class="n">${h.total}</td></tr>`).join('');
  const reveal = D.settings.setting === 'random';
  const html = `
    <div class="cards">
      ${card('総ゲーム数', g)}${card('現在', `${st.since}G`)}${card('差枚', (diff > 0 ? '+' : '') + diff, diff >= 0 ? 'plus' : 'minus')}
      ${card('BIG', `${st.big}回`)}${card('REG', `${st.reg}回`)}${card('RUSH 初当り', `${st.artFirst}回`)}
      ${card('BIG 確率', r(st.big))}${card('REG 確率', r(st.reg))}${card('合成', r(st.big + st.reg))}
      ${card('機械割', st.in ? `${((st.out / st.in) * 100).toFixed(1)}%` : '-')}${card('貸出', `${D.wallet.lent}枚`)}${card('RUSH 消化', `${st.artGames}G`)}
    </div>
    <h3>スランプグラフ</h3><canvas id="slump"></canvas>
    <h3>小役カウンター</h3>
    <table><tr><th>役</th><th class="n">回数</th><th class="n">確率</th></tr>
      ${[['ベル', 'BELL'], ['リプレイ', 'REPLAY'], ['チェリー', 'CHERRY'], ['スイカ', 'SUIKA'], ['チャンス目', 'CHANCE']].map(([n, k]) => `<tr><td>${n}</td><td class="n">${st.counts[k]}</td><td class="n">${r(st.counts[k])}</td></tr>`).join('')}
      <tr><td>ビタ押し成功</td><td class="n">${st.counts.BITA_OK} / ${st.counts.BITA}</td><td class="n">${st.counts.BITA ? Math.round((st.counts.BITA_OK / st.counts.BITA) * 100) + '%' : '-'}</td></tr>
    </table>
    <h3>当たり履歴</h3>
    <table class="hist"><tr><th>#</th><th>種類</th><th class="n">ゲーム数</th><th class="n"></th><th class="n">総G</th></tr>${hist || '<tr><td colspan="5">まだありません</td></tr>'}</table>
    ${reveal ? `<button class="wbtn" id="dReveal">設定の答え合わせ</button><p id="dAns" style="text-align:center;font-size:20px;font-weight:900"></p>` : `<p style="color:#999">設定 ${D.settings.setting} で遊んでいます。</p>`}`;
  openSheet('データ', html, (b) => {
    drawSlump(b.querySelector('#slump'), st.slump.concat([diff]));
    const rv = b.querySelector('#dReveal');
    if (rv) rv.addEventListener('click', () => { b.querySelector('#dAns').textContent = `設定 ${D.hidden}`; });
  });
}

/** BIG ビタ押しモードのデータ：挑戦ごとの成功率と、ずれの分布 */
function openBigData() {
  const st = D.bigStats;
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
  const diff = st.out - st.in;
  const card = (k, v, cls = '') => `<div class="card"><span>${k}</span><b class="${cls}">${v}</b></div>`;
  const all = CHALLENGES.reduce((a, c) => ({ n: a.n + st.bita[c.id].n, ok: a.ok + st.bita[c.id].ok }), { n: 0, ok: 0 });
  const offBars = (b) => {
    const keys = [-3, -2, -1, 0, 1, 2, 3];
    const val = (k) => (k === 0 ? b.ok : k === -3 ? Object.entries(b.off).filter(([d]) => Number(d) <= -3).reduce((a, [, v]) => a + v, 0) : k === 3 ? Object.entries(b.off).filter(([d]) => Number(d) >= 3).reduce((a, [, v]) => a + v, 0) : b.off[k] || 0);
    const mx = Math.max(1, ...keys.map(val));
    return `<div class="offs">${keys.map((k) => `<div class="ob${k === 0 ? ' hit' : ''}"><i style="height:${Math.round((val(k) / mx) * 100)}%"></i><span>${k === 0 ? '◎' : k < 0 ? `${k === -3 ? '≤' : ''}${-k}遅` : `${k === 3 ? '≥' : ''}${k}早`}</span><b>${val(k)}</b></div>`).join('')}</div>`;
  };
  const rows = CHALLENGES.map((c, i) => {
    const b = st.bita[c.id];
    return `<h3>${'①②③'[i]} ${c.name}の赤7を${c.where}　${b.ok}/${b.n}（${pct(b.ok, b.n)}）${b.order ? `<small>　押し順ミス ${b.order}</small>` : ''}</h3>${offBars(b)}`;
  }).join('');
  const hist = st.history.slice(0, 40).map((h, i) => `<tr><td>${st.history.length - i}</td><td class="n">${h.games}G</td><td class="n">${h.ok}/${h.n}</td><td class="n">${pct(h.ok, h.n)}</td><td class="n">${h.paid - h.games * 3 > 0 ? '+' : ''}${h.paid - h.games * 3}</td></tr>`).join('');
  const html = `
    <div class="cards">
      ${card('BIG', `${st.big}回`)}${card('総ゲーム数', st.games)}${card('差枚', (diff > 0 ? '+' : '') + diff, diff >= 0 ? 'plus' : 'minus')}
      ${card('ビタ成功率', pct(all.ok, all.n))}${card('成功 / 挑戦', `${all.ok}/${all.n}`)}${card('最短 BIG', st.best ? `${st.best}G` : '-')}
    </div>
    ${rows}
    <p style="color:#999;font-size:12px">◎＝成功。「1遅」は 1 コマ遅く押した（狙った図柄が通り過ぎた）、「1早」は 1 コマ早く押した。ずれが片寄るなら ⚙ の押しタイミングの補正で直せます。</p>
    <h3>スランプグラフ</h3><canvas id="slump"></canvas>
    <h3>BIG の履歴</h3>
    <table class="hist"><tr><th>#</th><th class="n">ゲーム数</th><th class="n">ビタ</th><th class="n">成功率</th><th class="n">純増</th></tr>${hist || '<tr><td colspan="5">まだありません</td></tr>'}</table>`;
  openSheet('データ（BIG ビタ押し）', html, (b) => drawSlump(b.querySelector('#slump'), st.slump.concat([diff])));
}

function drawSlump(cv, data) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  let mx = Math.max(500, ...data), mn = Math.min(-500, ...data);
  const step = mx - mn > 4000 ? 1000 : 500;
  mx = Math.ceil(mx / step) * step; mn = Math.floor(mn / step) * step;
  const y = (v) => 8 + ((mx - v) / (mx - mn)) * (h - 16);
  ctx.strokeStyle = '#26233a'; ctx.fillStyle = '#777'; ctx.font = '10px sans-serif'; ctx.lineWidth = 1;
  for (let v = mn; v <= mx; v += step) { ctx.beginPath(); ctx.moveTo(34, y(v)); ctx.lineTo(w, y(v)); ctx.stroke(); ctx.fillText(String(v), 2, y(v) + 3); }
  ctx.strokeStyle = '#555'; ctx.beginPath(); ctx.moveTo(34, y(0)); ctx.lineTo(w, y(0)); ctx.stroke();
  ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = 2; ctx.beginPath();
  data.forEach((v, i) => { const x = 34 + (i / Math.max(1, data.length - 1)) * (w - 38); i ? ctx.lineTo(x, y(v)) : ctx.moveTo(x, y(v)); });
  ctx.stroke();
}

function symImgs() {
  const s = makeSymbols(92, 64);
  const out = {};
  for (const [k, c] of Object.entries(s)) out[k] = c.toDataURL();
  return out;
}

/** その形だけができる停止位置を探す（遊び方のリーチ目の例） */
function exampleStops(want) {
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) for (let c = 0; c < N; c++) {
    const roles = evaluate([a, b, c]);
    if (roles.length === 1 && roles[0].name === want) return [a, b, c];
  }
  return null;
}

function openHelp() {
  const im = symImgs();
  const img = (k) => `<img class="sym" src="${im[k]}" alt="${SYMBOL_NAMES[k]}">`;
  const grid = (stops) => `<div class="rmgrid">${[-1, 0, 1].map((d) => [0, 1, 2].map((r) => { const k = STRIPS[r][(stops[r] + d + N) % N]; return `<img class="${d === 0 ? 'mid' : ''}" src="${im[k]}" alt="${SYMBOL_NAMES[k]}">`; }).join('')).join('')}</div>`;
  const rmRow = (name, title, text) => { const st = exampleStops(name); return st ? `<tr><td>${grid(st)}</td><td><b>${title}</b><br>${text}</td></tr>` : ''; };
  const rows = STRIPS[0].map((_, i) => `<div>${stripNo(i)}</div>${[0, 1, 2].map((r) => `<img src="${im[STRIPS[r][i]]}" alt="${SYMBOL_NAMES[STRIPS[r][i]]}">`).join('')}`).join('');
  const s = actualSetting();
  const html = `
    <h3>BIG ビタ押しモード</h3>
    <p>ずっと BIG を打つモードです（⚙ のモードで通常台と切りかえ）。BIG 中は毎ゲーム、次のどれかがランダムに出ます。</p>
    <table>
      ${CHALLENGES.map((c, i) => `<tr><td>${'①②③'[i]}</td><td><b>${c.name}</b>の ${img('7')} を<b>${c.where}</b>${c.row === 2 ? '（下段のすぐ下。見えなくなる位置）' : ''}</td></tr>`).join('')}
    </table>
    <p>光ったリールを<b>最初に</b>止め、<b>すべりなし</b>（0 コマ）で狙った段に止めれば成功で 15 枚。失敗は 0 枚で、何コマ早かった・遅かったかが出ます。払い出しが ${BIG_MAX} 枚に達したら BIG 終了、すぐ次の BIG へ。▦ のデータで挑戦ごとの成功率とずれの片寄りが見られます。</p>
    <p>ビタ押しのリールはすべらないので、押した瞬間の位置でそのまま止まります（リールは下向きに回るので、枠下は 7 が下段を抜けた直後）。ずれが毎回同じ向きなら ⚙ の押しタイミングの補正で直せます。練習には ⚙ のリールの速さ「ゆっくり」も。</p>
    <h3>通常台</h3>
    <p>3 枚掛け・5 ライン。<b>技術介入</b>（目押し・ビタ押し）で出玉が変わる A タイプ＋ART の台です。</p>
    <h3>配当</h3>
    <table>
      <tr><td>${img('7')}${img('7')}${img('7')}</td><td>BIG BONUS（${BIG_MAX}枚を超えるまで）</td></tr>
      <tr><td>${img('B')}${img('B')}${img('B')}</td><td>REGULAR BONUS（${REG_MAX}枚を超えるまで）</td></tr>
      <tr><td>${img('L')}${img('L')}${img('L')}</td><td>${PAY.NORMAL.BELL}枚（ボーナス中 ${PAY.BIG.BELL}／${PAY.REG.BELL}枚）</td></tr>
      <tr><td>${img('S')}${img('S')}${img('S')}</td><td>${PAY.NORMAL.SUIKA}枚</td></tr>
      <tr><td>${img('C')} 左リール上段</td><td>${PAY.NORMAL.CHERRY}枚</td></tr>
      <tr><td>${img('C')}${img('C')}${img('C')}</td><td>${PAY.NORMAL.CHERRY_BIG}枚・BIG 確定（チェリー揃い）</td></tr>
      <tr><td>${img('P')}${img('P')}${img('P')}</td><td>リプレイ（次のゲームはメダル不要）</td></tr>
      <tr><td>${ROLES.CHANCE.pat.map(img).join('')}</td><td>チャンス目（RUSH のチャンス）</td></tr>
    </table>
    <h3>遊び方</h3>
    <p>① MAX BET（またはレバーで自動ベット）→ ② レバー → ③ 停止ボタンを3つ。リールは押した位置から最大4コマすべって止まります。</p>
    <p><b>小役は 7 狙い</b>：全リール <b>赤7 を中段〜枠上</b>（中段・上段・上段の 1 コマ上）に狙って押すと、チェリー・スイカ・チャンス目を取りこぼしません。左リールは 7 のすぐ上にスイカ、3 コマ上にチェリーがあります。適当打ちだとチェリーもスイカも約半分こぼします。</p>
    <p>リプレイとベルは、<b>左リールを最後に止めなければ</b>どこを押してもそろいます（押し順ベルは正解の押し順のときだけ）。左リールを最後に止める押し順（中→右→左・右→中→左）だと、ときどきこぼします。</p>
    <h3>告知とリーチ目</h3>
    <p><b>COMET ランプ</b>（リールの左）が光ったらボーナス確定。赤7 か BAR を狙ってそろえましょう。ボーナスは揃えるまで持ち越します。告知はレバーオン時・第3停止・次ゲームのどれか。⚙ で<b>リーチ目モード</b>にするとランプはすぐには光らない（成立から ${RM_LATE}G 後）ので、出目で見抜きます。</p>
    <p><b>リーチ目</b>：次の形はボーナス成立中にしか止まりません。成立していなければ、停止制御がかならず避けます。小役と一緒に出てもボーナス確定です。上段・下段・斜めの 7 テンパイハズレはふつうに出るので、リーチ目ではありません。</p>
    <table class="rm">
      ${rmRow('RM_7C', '中段 7 テンパイハズレ', '中段に赤 7 が 2 つ並んで、残り 1 つがハズレ')}
      ${rmRow('RM_BA', '中段 BAR テンパイハズレ', '中段に BAR が 2 つ並んで、残り 1 つがハズレ')}
      ${rmRow('RM_U', '左リール中段青7', `左リールの中段に青7 ${img('U')} が止まったら（青7 は役ではないので、3 つそろうことはありません）`)}
      ${rmRow('CHERRY_BIG', 'チェリー揃い', 'BIG 確定')}
    </table>
    <p><b>ビタ押し</b>：BIG・REG・RUSH 中にときどき「BITA CHANCE」。光ったリール（中か右）を<b>最初に</b>止め、彗星 ${img('M')} を中段にぴったり（すべりなし）止めれば成功で、ベルと同じ枚数が出ます（彗星は中リールに 2 つ、右リールに 1 つ）。BIG・REG 中は RUSH +${10}G、RUSH 中は +10〜30G。</p>
    <p><b>COMET RUSH</b>（ART）：1 ゲームあたり純増 約 1.2 枚。押し順ベルをナビ（数字の 1 が最初）してくれます。BIG 1 回ごとに ${10}G もらえ、レア役・ビタ押しで上乗せ。</p>
    <p>ウェイト 4.1 秒・リールの速さ・押しタイミングの補正は ⚙ で変えられます。キーボードなら Space＝レバー、J/K/L＝停止。</p>
    <h3>ボーナス確率（いま：${D.settings.setting === 'random' ? '設定 ?' : `設定 ${s}`}）</h3>
    <table><tr><th>設定</th><th class="n">BIG</th><th class="n">REG</th></tr>
      ${BIG_DEN.map((b, i) => `<tr><td>${i + 1}</td><td class="n">1/${b}</td><td class="n">1/${REG_DEN[i]}</td></tr>`).join('')}</table>
    <p style="color:#999;font-size:12px">機械割（シミュレーション）：ビタ押し・目押しが完ぺきなら 設定1 約102% 〜 設定6 約113%。7 狙い・ビタ押し半分成功で 約97%〜107%。適当打ちでビタ押しを全部失敗すると 約90%〜98%。</p>
    <h3>リール配列</h3>
    <p style="color:#999;font-size:12px">20 コマ。番号はいちばん下が 1。リールは下向きに回るので、中段には番号の大きいコマが次々に来ます（20 の次は 1）。</p>
    <div class="strip"><div></div><div>左</div><div>中</div><div>右</div>${rows}</div>
    <p style="color:#999;font-size:12px;margin-top:16px">名前・図柄・演出・音はオリジナルです。BGM・効果音は「おとだけ／かなでる」の作曲・効果音エンジンで作りました。</p>`;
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

reels.rpm = D.settings.rpm;
reels.reels.forEach((r, i) => { r.stopIdx = [5, 9, 3][i]; });
if (!bigMode() && D.notice && D.notice.lit) reels.lamp = 1;
sound.setVolumes(D.settings.bgmVol, D.settings.seVol);
sound.loadManifest();
refreshScene();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// デバッグ・テスト用
window.__comet = { machine, G, D, reels, lcd, sound };
