/*
 * コメットラッシュ・ビタ押しチャレンジ：画面と操作。
 * ミッションと成功の判定は challenge.js、リール配列は strip.js、絵は reels.js / lcd.js、音は audio.js。
 */
import { N, STRIPS, SYMBOL_NAMES, stripNo, isSeven } from './strip.js';
import { Run, REEL_NAMES, ROWS, MISSION_SYMS, TARGETS, SPEEDS, speedName, rowName, symName, missionText, offsetText, fmtTime } from './challenge.js';
import { Reels } from './reels.js';
import { LCD } from './lcd.js';
import { Sound } from './audio.js';
import { Store, newStats, recordKey, timeKey, ROW_KEYS } from './store.js';
import { makeSymbols } from './symbols.js';
import { TitleScreen } from './title.js';
import { Global, enabled as worldOn, boardKey, BOARDS, NAME_MAX, LIMIT } from './ranking.js';

const $ = (s) => document.querySelector(s);
const now = () => performance.now();
const AUTO_GAP = 150; // 残りのリールを自動で止める間隔（ms）

const store = new Store();
const D = store.data;
const world = new Global(store); // グローバルランキング（ranking.js）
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

// ホーム画面から開いた（PWA）ときは、ステータスバーやノッチの下まで画面が広がる。
// #stage の余白（safe-area-inset）を除いた中に筐体が収まるように縮める
let fitK = 0, fitDpr = 0;
function fit() {
  const st = $('#stage'), cs = getComputedStyle(st);
  const px = (v) => parseFloat(v) || 0;
  const vw = st.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  const vh = st.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
  if (vw <= 0 || vh <= 0) return;
  const k = Math.min(vw / 400, vh / 820);
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * k);
  if (k === fitK && dpr === fitDpr) return;
  fitK = k; fitDpr = dpr;
  $('#cab').style.transform = `scale(${k})`;
  reels.resize(400, 300, dpr);
  lcd.resize(384, 196, dpr);
}
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 300));
window.addEventListener('pageshow', fit);
// 安全領域の値は、起動の少しあとで決まる端末がある（resize が来ないことも）ので、#stage の大きさの変化も見張る
if (window.ResizeObserver) new ResizeObserver(fit).observe($('#stage'));
fit();
setTimeout(fit, 500);

/* ---------------- 記録 ---------------- */

D.times ||= {};
const bestOf = (target, rpm) => { const l = D.records[recordKey(target, rpm)]; return l && l.length ? l[0].g : null; };
const bestTimeOf = (target, rpm, auto = false) => { const l = D.times[timeKey(target, rpm, auto)]; return l && l.length ? l[0].t : null; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
const saveRun = (flush = false) => { D.run = run && !run.finished ? run.snapshot(now()) : null; store.save(flush); };
/** このチャレンジのタイムがどちらのランキングに入るか（自動停止を一度でも使ったら「自動」） */
const isAuto = () => !!(run && (run.auto || D.settings.autoStop));
const autoTag = (auto) => (auto ? '・自動停止' : '');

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
  const bestT = run ? bestTimeOf(run.target, run.rpm, isAuto()) : null;
  updateTime();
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
  if (run) Object.assign(lcd.info, { target: run.target, ok: okNow, games: run.games, best, bestT, speed: speedName(run.rpm), auto: isAuto() });
}

/** パネルのタイム（毎フレーム。変わったときだけ書きかえる） */
let timeText = '';
function updateTime() {
  const ms = run ? run.timeAt(now()) : 0;
  const s = ms == null ? '--:--' : fmtTime(ms, ms >= 3600000 ? 0 : 1);
  if (s !== timeText) { timeText = s; $('#dTime').textContent = s; }
  $('#panel .time').classList.toggle('run', !!(run && run.running));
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
  Object.assign(lcd.info, { newBest: false, first: false, newBestT: false, firstT: false, time: null });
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
  lcd.say('CHALLENGE START', { color: '#ffe066', sub: `${run.target}回成功まで 何G・何秒？`, size: 34, dur: 2000 });
  sound.bgm(null, { fade: 0.1 });
  sound.play('se_fanfare_big');
  const len = (sound.buf.se_fanfare_big?.buf.duration || 2) * 0.9;
  setTimeout(() => { if (G.phase !== 'title' && G.phase !== 'clear') sound.bgm('bgm_big'); }, len * 1000);
  vibrate([30, 50, 30]);
}

/** 目標回数に届いた（quiet：読み込み直したときの後始末。記録だけ残して演出はしない） */
function clearRun(quiet = false) {
  G.phase = 'clear';
  const at = Date.now();
  const t = run.time; // タイムを計っていなかったチャレンジは null
  const auto = !!run.auto;
  const entry = { g: run.games, ok: run.ok, miss: run.miss, at, t, auto };
  /** ランキングに入れる：{ rank（10 位まで）, prev（これまでの 1 位）, newBest, first } */
  const rankIn = (list, val, cmp) => {
    const prev = list.length ? val(list[0]) : null;
    const e = { ...entry };
    list.push(e);
    list.sort((a, b) => cmp(a, b) || a.at - b.at);
    const rank = list.indexOf(e) + 1;
    if (list.length > 10) list.length = 10;
    return { rank: rank <= 10 ? rank : null, prev, newBest: rank === 1 && prev != null && val(e) < prev, first: prev == null };
  };
  const key = recordKey(run.target, run.rpm);
  const G1 = rankIn((D.records[key] ||= []), (e) => e.g, (a, b) => a.g - b.g);
  const tkey = timeKey(run.target, run.rpm, auto);
  const T1 = t != null ? rankIn((D.times[tkey] ||= []), (e) => e.t, (a, b) => a.t - b.t) : null;
  D.stats.clears++;
  D.runs.unshift({ target: run.target, rpm: run.rpm, g: run.games, ok: run.ok, miss: run.miss, at, t, auto });
  if (D.runs.length > 50) D.runs.length = 50;
  G.last = { run, key, tkey, at, g: G1, t: T1, world: null };
  saveRun();
  store.save(true);
  sendWorld(G.last);
  if (quiet) return;
  const newBest = G1.newBest || !!(T1 && T1.newBest);
  Object.assign(lcd.info, {
    games: run.games, target: run.target, time: t,
    newBest: G1.newBest, first: G1.first, best: G1.newBest ? G1.prev : bestOf(run.target, run.rpm),
    newBestT: !!(T1 && T1.newBest), firstT: !!(T1 && T1.first), bestT: T1 && T1.newBest ? T1.prev : bestTimeOf(run.target, run.rpm, auto),
  });
  lcd.setMode('clear');
  lcd.clear(); // 「SUCCESS!!」の文字がクリアの画面に重ならないように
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

/* ---------------- グローバルランキング ---------------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** グローバルランキングに出せる、端末にある自己ベスト（手で止めた・タイムあり）。ゲーム数 → タイム → 先の順 */
function localWorldBest(board) {
  const k = board; // boardKey と recordKey は同じ形（目標_速さ）
  const all = [...(D.records[k] || []), ...(D.times[k] || [])].filter((e) => e.t != null && !e.auto);
  all.sort((a, b) => a.g - b.g || a.t - b.t || a.at - b.at);
  return all[0] || null;
}

/** クリアした記録をグローバルランキングに送る（名前を決めていれば自動で） */
function sendWorld(L) {
  if (!worldOn || !L) return;
  const r = L.run;
  if (r.auto) L.world = { state: 'auto' };
  else if (r.time == null) L.world = { state: 'untimed' };
  else if (!world.name) L.world = { state: 'noname' };
  else {
    L.world = { state: 'sending' };
    world.P.pending = true; // 送りそびれたら、次に開いたときに送る
    store.save(true);
    world.submit(boardKey(r.target, r.rpm), r.games, r.time)
      .then((res) => { L.world = { state: 'done', ...res }; world.P.pending = false; store.save(true); })
      .catch((e) => { L.world = { state: 'error', msg: e.message }; })
      .finally(() => renderWorldBox(L));
  }
  renderWorldBox(L);
}

/** 名前の入力欄 */
const nameForm = (id, label) => `<div class="nameForm"><input id="${id}" maxlength="${NAME_MAX * 2}" placeholder="名前（${NAME_MAX} 文字まで）" value="${esc(world.name)}" autocomplete="nickname" enterkeyhint="done"><button class="sbtn go" data-act="${id}">${label}</button></div><p class="nameErr" hidden></p>`;

/** 名前を決めて、端末の自己ベストをまとめて送る */
async function registerName(input, btn) {
  const err = input.parentElement.nextElementSibling;
  btn.disabled = true;
  err.hidden = true;
  try {
    const first = !world.name;
    await world.setName(input.value);
    if (first) await world.syncAll(localWorldBest);
    return true;
  } catch (e) {
    err.textContent = e.code === 'name' ? e.message : `送れませんでした（${e.message}）。通信を確かめて、もう一度`;
    err.hidden = false;
    return false;
  } finally { btn.disabled = false; }
}

/** 結果画面のグローバルランキングの欄 */
function renderWorldBox(L) {
  const box = document.querySelector('#rWorld');
  if (!box || G.last !== L || !L.world) return;
  const W = L.world;
  const r = L.run;
  const tm = (e) => `${e.g}G・${fmtTime(e.t)}`;
  let h = '';
  if (W.state === 'auto') h = '<p>自動停止を使ったチャレンジは、グローバルランキングの対象外です。</p>';
  else if (W.state === 'untimed') h = '<p>タイムを計っていないチャレンジは、グローバルランキングの対象外です。</p>';
  else if (W.state === 'sending') h = '<p>送っています…</p>';
  else if (W.state === 'error') h = `<p>送れませんでした（${esc(W.msg)}）。次に開いたときに、もう一度送ります。</p><button class="sbtn" data-act="wRetry">もう一度送る</button>`;
  else if (W.state === 'noname') h = `<p>名前を決めると、この記録をグローバルランキングに載せられます。名前はみんなに公開されます。端末にあるほかの自己ベストもまとめて送ります。</p>${nameForm('wName', '登録')}`;
  else if (W.state === 'done') {
    const mine = W.mine;
    h = `<div class="wRank">${W.rank ? `<b>${W.rank}</b>位` : '-'}<small> / ${W.total}人</small></div>
      <p>${W.updated && W.prev ? `自己ベストを更新して登録しました（これまで ${tm(W.prev)}）` : W.updated || W.same ? 'この記録を登録しました' : mine ? `登録ずみの記録（${tm(mine)}）のほうが上なので、そのままです` : '登録できませんでした'}</p>
      <p class="dim">${esc(world.name)} として登録</p>`;
  }
  box.innerHTML = `<h3>グローバルランキング（${r.target}回・${speedName(r.rpm)}）</h3>${h}<button class="sbtn" data-act="wOpen">ランキングを見る</button>`;
  box.querySelector('[data-act="wOpen"]').addEventListener('click', () => openRanking(r.target, r.rpm));
  box.querySelector('[data-act="wRetry"]')?.addEventListener('click', () => sendWorld(L));
  const b = box.querySelector('[data-act="wName"]');
  if (b) {
    const input = box.querySelector('#wName');
    const go = async () => { if (await registerName(input, b)) sendWorld(L); };
    b.addEventListener('click', go);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }
}

/** グローバルランキングの画面 */
const rankSel = { target: 20, rpm: 80 };
function openRanking(target, rpm) {
  rankSel.target = target ?? (run ? run.target : D.settings.target);
  rankSel.rpm = rpm ?? (run ? run.rpm : D.settings.rpm);
  if (!worldOn) {
    openSheet('グローバルランキング', '<p>グローバルランキングは準備中です。</p>');
    return;
  }
  const html = `
    <div class="rkPick">
      <div class="seg6" id="rkT">${TARGETS.map((n) => `<button data-v="${n}">${n}回</button>`).join('')}</div>
      <div class="seg6" id="rkS">${SPEEDS.map((p) => `<button data-v="${p.rpm}">${p.name}</button>`).join('')}</div>
    </div>
    <div id="rkMe" class="gbox"></div>
    <div id="rkList"></div>
    <p class="dim">ゲーム数の少ない順。同じならタイムの短い順、それも同じなら先に登録した人が上。1 人 1 件（いちばんよい記録）。自動停止を使ったチャレンジは対象外です。</p>`;
  openSheet('グローバルランキング', html, (b) => {
    b.querySelector('#rkT').addEventListener('click', (e) => { const x = e.target.closest('button'); if (x) { rankSel.target = Number(x.dataset.v); loadRanking(); } });
    b.querySelector('#rkS').addEventListener('click', (e) => { const x = e.target.closest('button'); if (x) { rankSel.rpm = Number(x.dataset.v); loadRanking(); } });
    loadRanking();
  });
}

let rankReq = 0;
async function loadRanking(fresh = false) {
  const body = $('#sheetBody');
  const list = body.querySelector('#rkList');
  if (!list) return;
  body.querySelectorAll('#rkT button').forEach((x) => x.classList.toggle('sel', Number(x.dataset.v) === rankSel.target));
  body.querySelectorAll('#rkS button').forEach((x) => x.classList.toggle('sel', Number(x.dataset.v) === rankSel.rpm));
  renderRankMe(null);
  const key = boardKey(rankSel.target, rankSel.rpm);
  const req = ++rankReq;
  list.innerHTML = '<p class="dim">読み込み中…</p>';
  let d;
  try { d = await world.board(key, { fresh }); } catch (e) {
    if (req !== rankReq) return;
    list.innerHTML = `<p>読み込めませんでした（${esc(e.message)}）。</p><button class="sbtn" id="rkRetry">もう一度</button>`;
    list.querySelector('#rkRetry').addEventListener('click', () => loadRanking(true));
    return;
  }
  if (req !== rankReq || !body.contains(list)) return;
  const row = (e, rank) => `<tr class="${e.uid === world.uid ? 'me' : ''}"><td class="n">${rank}</td><td class="nm">${esc(e.name)}</td><td class="n"><b>${e.g}G</b></td><td class="n">${fmtTime(e.t)}</td></tr>`;
  const rows = d.top.map((e, i) => row(e, i + 1)).join('');
  const meOut = d.mine && !d.top.some((e) => e.uid === d.mine.uid) ? `<tr class="gap"><td colspan="4">…</td></tr>${row(d.mine, d.rank)}` : '';
  list.innerHTML = d.top.length
    ? `<p class="dim">${rankSel.target}回・${speedName(rankSel.rpm)}　登録 ${d.total}人${d.total > LIMIT ? `（上位 ${LIMIT}人を表示）` : ''}</p>
      <table class="rank world"><tr><th class="n">順位</th><th>名前</th><th class="n">ゲーム数</th><th class="n">タイム</th></tr>${rows}${meOut}</table>`
    : '<p class="dim">まだだれも登録していません。</p>';
  renderRankMe(d);
}

const syncTried = new Set();
/** ランキングの画面の「あなた」の欄 */
function renderRankMe(d) {
  const box = $('#sheetBody').querySelector('#rkMe');
  if (!box) return;
  const local = localWorldBest(boardKey(rankSel.target, rankSel.rpm));
  if (!world.name) {
    box.innerHTML = `<p>名前を決めると、端末にある自己ベスト（手で止めた・タイムのある記録）をまとめて送ります。名前はみんなに公開されます。</p>${nameForm('rkName', '登録')}`;
  } else {
    const me = d && d.mine ? `<b>${d.rank}位</b>（${d.mine.g}G・${fmtTime(d.mine.t)}）` : d ? (local ? '未登録（送りそびれ）' : 'このチャレンジの記録はまだありません') : '';
    box.innerHTML = `<div class="meLine"><span>あなた：<b>${esc(world.name)}</b>　${me}</span><button class="sbtn" data-act="rkEdit">名前を変える</button></div>
      <div class="edit" hidden>${nameForm('rkName', '変更')}</div>`;
    box.querySelector('[data-act="rkEdit"]').addEventListener('click', () => { box.querySelector('.edit').hidden = false; box.querySelector('#rkName').focus(); });
    const key = boardKey(rankSel.target, rankSel.rpm);
    if (d && !d.mine && local && !syncTried.has(key)) {
      // 送りそびれた記録があれば送る（1 回だけ）
      syncTried.add(key);
      world.syncAll(localWorldBest).then(() => loadRanking(true)).catch(() => {});
    }
  }
  const b = box.querySelector('[data-act="rkName"]');
  if (b) {
    const input = box.querySelector('#rkName');
    const go = async () => { if (await registerName(input, b)) loadRanking(true); };
    b.addEventListener('click', go);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }
}

/* ---------------- 1 ゲームの流れ ---------------- */

function lever() {
  if (G.phase === 'clear') { openResult(); return; }
  if (G.phase !== 'idle' || !run || run.done) return;
  const t = now();
  clearAuto();
  const g = run.lever(t); // 時計は最初のレバーで動き出す（止めていたときは、ここで再開）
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
  if (!auto && ev && ev.timeStamp && Math.abs(ev.timeStamp - t) < 300) tp = ev.timeStamp;
  const tPress = tp; // 押した時刻（タイムはここで止まる）
  if (!auto) {
    tp -= D.settings.lag || 0;
    tp = Math.max(tp, reels.readyAt(r) + 10);
  }
  const g = G.game;
  const decided = g.success !== null;
  const base = reels.baseAt(r, tp);
  const s = run.stop(r, base, tPress);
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
  run.auto = true;
  const rest = [0, 1, 2].filter((r) => reels.isSpinning(r));
  rest.forEach((r, k) => {
    const wait = Math.max(0, firstAt - now()) + AUTO_GAP * (k + 1);
    G.autoTimers.push(setTimeout(() => stopReel(r, null, true), wait));
  });
}
function clearAuto() { G.autoTimers.forEach(clearTimeout); G.autoTimers = []; }

function settle() {
  const res = run.settle(now());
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
// アプリを離れている間は時計を止める。ゲームの途中で戻ってきたらすぐ再開、そうでなければ次のレバーで再開
function pauseClock() { if (run && run.running) { run.pause(now()); saveRun(true); } } // 閉じる直前なので、すぐ書きこむ
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sound.suspend(); pauseClock(); }
  else {
    sound.resume();
    if (run && (G.phase === 'spin' || G.phase === 'settle')) run.resume(now());
  }
});
window.addEventListener('pagehide', pauseClock);

/* ---------------- はじめの画面 ---------------- */

const titleFx = new TitleScreen($('#splash'));
let titleSeen = false;

function hideTitle() {
  $('#splash').classList.add('gone');
  titleFx.hide();
}

function showTitle() {
  clearAuto();
  pauseClock(); // タイトル画面の間は時計を止める
  G.phase = 'title';
  sound.bgm(null, { fade: 0.3 });
  closeSheet();
  const s = D.settings;
  $('#spTarget').innerHTML = TARGETS.map((n) => `<button data-v="${n}" class="${s.target === n ? 'sel' : ''}">${n}回</button>`).join('');
  $('#spSpeed').innerHTML = SPEEDS.map((p) => `<button data-v="${p.rpm}" class="${s.rpm === p.rpm ? 'sel' : ''}">${p.name}</button>`).join('');
  const best = bestOf(s.target, s.rpm);
  const bestT = bestTimeOf(s.target, s.rpm, s.autoStop);
  const what = `${s.target}回・${speedName(s.rpm)}${autoTag(s.autoStop)}`;
  $('#spBest').textContent = best || bestT ? `自己ベスト ${best ? `${best}G` : '-'}・最速 ${bestT != null ? fmtTime(bestT) : '-'}（${what}）` : `${what}：まだ記録がありません`;
  const cont = run && !run.finished && run.games > 0;
  $('#bContinue').classList.toggle('hidden', !cont);
  $('#spCont').classList.toggle('hidden', !cont);
  if (cont) {
    const tm = run.timeAt();
    $('#spCont').textContent = `${run.target}回・${speedName(run.rpm)}：成功 ${run.ok}/${run.target}・${run.games}G${tm != null ? `・${fmtTime(tm, 1)}` : ''}`;
  }
  $('#bNew').textContent = cont ? '新しく始める' : 'スタート';
  $('#bNew').classList.toggle('sub', cont);
  // 開いたとき（最初とゲームから戻ったとき）だけ登場アニメーション。目標・速さを選び直したときはしない
  const appear = !titleSeen || $('#splash').classList.contains('gone');
  titleSeen = true;
  $('#splash').classList.remove('gone');
  titleFx.show(appear);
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
  hideTitle();
  resumeRun();
});
$('#bNew').addEventListener('click', () => {
  sound.unlock(D.settings.silentPlay);
  hideTitle();
  startRun(D.settings.target, D.settings.rpm);
});
$('#bSpHelp').addEventListener('click', () => openHelp());
$('#bSpRank').addEventListener('click', () => openRanking(D.settings.target, D.settings.rpm));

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
$('#bRank').addEventListener('click', () => openRanking());

function openSettings() {
  const s = D.settings;
  const tg = (k, label, note = '') => `<div class="row"><label>${label}${note ? `<small>${note}</small>` : ''}</label><button class="toggle ${s[k] ? 'on' : ''}" data-tg="${k}"></button></div>`;
  const html = `
    <div class="row"><label>押しタイミングの補正 <b id="vLag">${s.lag}</b> ms<small>画面の表示遅れの分だけ、押した時刻を前にずらします。ずれが「遅い」に片寄るなら増やす、「早い」なら減らす</small></label>
      <input type="range" id="sLag" min="-40" max="100" step="5" value="${s.lag}"></div>
    ${tg('dimOthers', '7 以外の図柄を薄くする', 'ほかの図柄を小さく薄い白黒にして、赤7・青7 だけをくっきり見せます')}
    ${tg('autoStop', '残りのリールを自動で止める', 'ビタ押しのリールを止めたら、あとの 2 本は自動で止まります。使ったチャレンジのタイムは別のランキングで、グローバルランキングには載りません')}
    <div class="row"><label>BGM の音量</label><input type="range" id="sBgm" min="0" max="1" step="0.05" value="${s.bgmVol}"></div>
    <div class="row"><label>効果音の音量</label><input type="range" id="sSe" min="0" max="1" step="0.05" value="${s.seVol}"></div>
    ${tg('silentPlay', '消音スイッチ中も鳴らす', 'iPhone（iOS 17 以降）。次のタッチから有効')}
    ${tg('haptics', '振動', 'Android のみ')}
    ${worldOn ? `<div class="row"><label>グローバルランキングの名前<small>${world.name ? esc(world.name) : 'まだ決めていません'}</small></label><button class="sbtn" id="sName">${world.name ? '変える' : '決める'}</button></div>` : ''}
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
    b.querySelector('#sName')?.addEventListener('click', () => openRanking());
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
  const bestTable = `<table class="best"><tr><th>目標</th>${SPEEDS.map((p) => `<th class="n">${p.name}</th>`).join('')}</tr>
    ${TARGETS.map((n) => `<tr><td>${n}回</td>${SPEEDS.map((p) => {
      const b = bestOf(n, p.rpm), t = bestTimeOf(n, p.rpm), ta = bestTimeOf(n, p.rpm, true);
      if (!b && t == null && ta == null) return '<td class="n">-</td>';
      return `<td class="n">${b ? `<b>${b}G</b>` : '-'}<small>${t != null ? fmtTime(t) : '-'}</small>${ta != null ? `<small class="auto">自動 ${fmtTime(ta)}</small>` : ''}</td>`;
    }).join('')}</tr>`).join('')}</table>`;
  const rowTable = `<table><tr><th>段</th><th class="n">成功 / 挑戦</th><th class="n">成功率</th></tr>
    ${ROWS.map((R) => { const o = st.row[R.row]; return `<tr><td>${R.name}</td><td class="n">${o.ok} / ${o.n}</td><td class="n">${pct(o.ok, o.n)}</td></tr>`; }).join('')}
    ${MISSION_SYMS.map((S) => { const o = st.sym[S.sym]; return `<tr class="sym${S.sym}"><td>${S.name}</td><td class="n">${o.ok} / ${o.n}</td><td class="n">${pct(o.ok, o.n)}</td></tr>`; }).join('')}</table>`;
  const reelsHtml = [0, 1, 2].map((r) => {
    const o = st.reel[r];
    return `<h3>${REEL_NAMES[r]}リール　${o.ok}/${o.n}（${pct(o.ok, o.n)}）</h3>${offBars(o.ok, o.off)}`;
  }).join('');
  const all = st.reel.reduce((a, o) => { a.ok += o.ok; for (const [d, v] of Object.entries(o.off)) a.off[d] = (a.off[d] || 0) + v; return a; }, { ok: 0, off: {} });
  const tip = tendency(all.off);
  const hist = D.runs.slice(0, 30).map((h) => `<tr><td>${fmtDate(h.at)}</td><td>${h.target}回・${speedName(h.rpm)}${h.auto ? '<small>自動停止</small>' : ''}</td><td class="n"><b>${h.g}G</b><small>${h.t != null ? fmtTime(h.t) : '-'}</small></td><td class="n">${pct(h.ok, h.g)}</td></tr>`).join('');
  const html = `
    <div class="cards">
      ${card('総ゲーム数', st.games)}${card('成功率', pct(st.ok, st.games))}${card('クリア', `${st.clears}回`)}
      ${card('成功', `${st.ok}回`)}${card('押し順ミス', `${st.miss}回`)}${card('いま', run && !run.finished ? `${run.ok}/${run.target}・${run.games}G` : '-')}
    </div>
    <h3>自己ベスト（上：最少ゲーム数　下：最速タイム）</h3>${bestTable}
    <h3>段・図柄ごとの成功率</h3>${rowTable}
    ${reelsHtml}
    <p style="color:#999;font-size:12px">◎＝成功。「1遅」は 1 コマ遅く押した（狙った図柄が通り過ぎた）、「1早」は 1 コマ早く押した。押し順ミスは入りません。${tip ? `<br><b style="color:#ffd98a">${tip}</b>` : ''}</p>
    <h3>クリアの履歴</h3>
    <table class="hist"><tr><th>日時</th><th>チャレンジ</th><th class="n">G・タイム</th><th class="n">成功率</th></tr>${hist || '<tr><td colspan="4">まだありません</td></tr>'}</table>`;
  openSheet('データ', html);
}

/** クリアの結果 */
function openResult() {
  const L = G.last;
  if (!L) return;
  const r = L.run;
  const t = r.time;
  const what = `${r.target}回・${speedName(r.rpm)}`;
  const offAll = r.reel.reduce((a, o) => { for (const [d, v] of Object.entries(o.off)) a[d] = (a[d] || 0) + v; return a; }, {});
  const tip = tendency(offAll);
  const tm = (v) => (v != null ? fmtTime(v) : '-');
  /** 自己ベスト更新・はじめて・何位 */
  const flag = (R, fmt) => (!R ? '<div class="was">タイムなし</div>'
    : R.newBest ? `<div class="nb">ベスト更新！</div><div class="was">これまで ${fmt(R.prev)}</div>`
      : R.first ? '<div class="nb">はじめての記録！</div>'
        : `<div class="was">${R.rank ? `自己ランキング ${R.rank}位` : 'ランキング外'}</div>`);
  const me = (e) => (e.at === L.at ? 'me' : '');
  const gRank = (D.records[L.key] || []).map((e, i) => `<tr class="${me(e)}"><td>${i + 1}位</td><td class="n"><b>${e.g}G</b></td><td class="n">${tm(e.t)}${e.auto ? '<small>自動</small>' : ''}</td><td class="n">${pct(e.ok, e.g)}</td><td>${fmtDate(e.at)}</td></tr>`).join('');
  const tRank = (D.times[L.tkey] || []).map((e, i) => `<tr class="${me(e)}"><td>${i + 1}位</td><td class="n"><b>${tm(e.t)}</b></td><td class="n">${e.g}G</td><td class="n">${pct(e.ok, e.g)}</td><td>${fmtDate(e.at)}</td></tr>`).join('');
  const html = `
    <div class="result">
      <div class="what">${r.target}回チャレンジ・${speedName(r.rpm)}${autoTag(r.auto)}</div>
      <div class="duo">
        <div><span>ゲーム数</span><div class="big">${r.games}<small>G</small></div>${flag(L.g, (v) => `${v}G`)}</div>
        <div><span>タイム</span><div class="big tm">${tm(t)}</div>${flag(L.t, tm)}</div>
      </div>
    </div>
    <div class="cards c4">
      <div class="card"><span>成功率</span><b>${pct(r.ok, r.games)}</b></div>
      <div class="card"><span>失敗</span><b>${r.games - r.ok - r.miss}回</b></div>
      <div class="card"><span>押し順ミス</span><b>${r.miss}回</b></div>
      <div class="card"><span>1G あたり</span><b>${t != null ? `${(t / r.games / 1000).toFixed(2)}秒` : '-'}</b></div>
    </div>
    ${worldOn ? '<div id="rWorld" class="gbox"></div>' : ''}
    <h3>ずれ（このチャレンジ）</h3>${offBars(r.ok, offAll)}
    ${tip ? `<p style="color:#ffd98a;font-size:12px">${tip}</p>` : ''}
    <h3>ゲーム数ランキング（${what}）</h3>
    <table class="rank">${gRank}</table>
    ${L.t ? `<h3>タイムランキング（${what}${autoTag(r.auto)}）</h3><table class="rank">${tRank}</table>` : ''}
    <button class="wbtn" id="rShare">結果をシェア</button>
    <div class="btns"><button class="wbtn go" id="rAgain">もう一度</button><button class="wbtn" id="rTitle">タイトルへ</button></div>`;
  openSheet('CLEAR!!', html, (b) => {
    b.querySelector('#rAgain').addEventListener('click', () => { closeSheet(); startRun(r.target, r.rpm); });
    b.querySelector('#rTitle').addEventListener('click', () => showTitle());
    b.querySelector('#rShare').addEventListener('click', (e) => share(r, L, e.currentTarget));
    renderWorldBox(L);
  });
}

/** シェアする文（結果と URL） */
function shareText(r, L) {
  const url = location.href.split(/[?#]/)[0];
  const nb = [L.g.newBest && '最少ゲーム数', L.t && L.t.newBest && '最速タイム'].filter(Boolean);
  return [
    'COMET RUSH ビタ押しチャレンジ',
    `${r.target}回成功まで ${r.games}G${r.time != null ? `／タイム ${fmtTime(r.time)}` : ''}`,
    `（${speedName(r.rpm)}${autoTag(r.auto)}・成功率 ${pct(r.ok, r.games)}）`,
    ...(nb.length ? [`自己ベスト更新！（${nb.join('・')}）`] : []),
    ...(L.world && L.world.state === 'done' && L.world.rank ? [`グローバルランキング ${L.world.rank}位／${L.world.total}人`] : []),
    url,
  ].join('\n');
}

async function share(r, L, btn) {
  // URL は文章の中に入れて、text だけで渡す。url を別に渡すと、X や LINE など多くのアプリが URL だけを投稿文にしてしまう
  const text = shareText(r, L);
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text);
    btn.textContent = 'コピーしました';
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    btn.insertAdjacentHTML('afterend', `<textarea readonly style="width:100%;height:96px;margin-top:6px;background:#111;color:#eee;border:1px solid #444;border-radius:8px">${text}</textarea>`);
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
    <p>成功が目標の回数（10・20・50 回）に届くまでの<b>ゲーム数</b>と<b>タイム</b>が記録です。どちらも少ないほど上手。速さ（標準・ゆっくり・練習）ごとに、最少ゲーム数と最速タイムの自己ベストを残します。</p>
    <h3>タイム（RTA）</h3>
    <p>時計は<b>最初にレバーを引いた瞬間</b>に動き出し、<b>最後の成功を決めた停止ボタンを押した瞬間</b>に止まります。下のパネルの TIME がいまのタイムです。</p>
    <p>設定・データ・遊び方を開いている間も時計は進みます。アプリを閉じている間（ほかのアプリに切りかえたとき）とタイトル画面の間だけ止まり、次にレバーを引いたときに再開します（ゲームの途中で戻ってきたときは、すぐに再開）。</p>
    <p>⚙ の「残りのリールを自動で止める」を一度でも使ったチャレンジのタイムは、<b>自動停止</b>の別のランキングになります。</p>
    ${worldOn ? `<h3>グローバルランキング</h3>
    <p>🏆 で、みんなの記録と比べられます。目標 × 速さごとに、<b>ゲーム数の少ない順</b>、同じなら<b>タイムの短い順</b>、それも同じなら<b>先に登録した人</b>が上。1 人 1 件で、いちばんよい記録が載ります。</p>
    <p>名前を決めると、クリアするたびに記録を自動で送ります（よい記録のときだけ書きかわります）。自動停止を使ったチャレンジは対象外です。名前はあとから変えられます。この端末の記録を消しても、ランキングに載った記録は残ります。</p>` : ''}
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
    <p style="color:#999;font-size:12px;margin-top:16px">記録はこの端末（ブラウザ）の中に保存されます${worldOn ? '（グローバルランキングに送るのは、名前・ゲーム数・タイムだけ）' : ''}。<br>名前・図柄・演出・音はオリジナルです。BGM・効果音は「おとだけ／かなでる」の作曲・効果音エンジンで作りました。</p>`;
  openSheet('遊び方', html);
}

/* ---------------- 描画ループ ---------------- */

function frame() {
  const t = now();
  reels.draw(t);
  lcd.draw(t);
  if (G.phase === 'spin') updatePanel();
  else if (run && run.running) updateTime();
  requestAnimationFrame(frame);
}

/* ---------------- 起動 ---------------- */

// Firebase の設定がまだなら、ランキングのボタンを出さない
if (!worldOn) { $('#bRank').classList.add('hidden'); $('#bSpRank').classList.add('hidden'); }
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
// 送りそびれた記録があれば送る
if (worldOn && world.name && world.P.pending) world.syncAll(localWorldBest).catch(() => {});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// デバッグ・テスト用
window.__comet = { get run() { return run; }, G, D, reels, lcd, sound, startRun, showTitle, N, missionText, rowName, symName, newStats, ROW_KEYS, world, openRanking };
