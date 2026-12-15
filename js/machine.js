/*
 * コメットラッシュ：台の中身（抽選・停止制御・状態）。
 * 画面や音には触らない純粋なロジックなので、ブラウザでも Node（tools/sim.mjs）でも同じように動く。
 *
 * リール：3 本 × 20 コマ。配列（STRIPS）の添字は上から下へ増える。リールは下向きに回るので、
 *   中段に次に来るのは「いまの添字 - 1」のコマ。押した瞬間のコマ（base）から最大 4 コマすべって止まる。
 *   止まった位置 s の窓は 上段 s-1 / 中段 s / 下段 s+1。
 *   画面の配列表の番号（いちばん下が 1、いちばん上が 20）は「20 - 添字」。
 * 有効ライン：3 枚掛け 5 ライン（中段・上段・下段・右下がり・右上がり）。
 */

export const N = 20;
// 上（20 番）から下（1 番）へ
export const STRIPS = [
  'SCLS7PSLPLUSLPCPLBSP', // 左
  'MPLS7CPLSBCPLLUMPLLC', // 中
  'SLPC7SLPLBSLPMCSLPUC', // 右
].map((s) => s.split(''));
/** 添字 → 配列表の番号（1〜20、下から数える） */
export const stripNo = (i) => N - i;

// 図柄：7 赤7 / U 青7 / B BAR / L ベル / P リプレイ / S スイカ / C チェリー / M 彗星（ビタ押しの目印）
export const SYMBOL_NAMES = { 7: '赤7', U: '青7', B: 'BAR', L: 'ベル', P: 'リプレイ', S: 'スイカ', C: 'チェリー', M: '彗星' };

// [左の段, 中の段, 右の段]（0 上段 / 1 中段 / 2 下段）
export const LINES = [[1, 1, 1], [0, 0, 0], [2, 2, 2], [0, 1, 2], [2, 1, 0]];
const ALL_LINES = [0, 1, 2, 3, 4];

// 役。pat の null はどの図柄でもよい（チェリーは左リールだけで成立）
// この配列では、チェリーを左リール上段だけにし、BIG 確定のチェリーを「チェリー揃い」にすると、
// 左リールを最後に止めないかぎりリプレイ・ベルがかならずそろう（tools/check.mjs で確かめている）
export const ROLES = {
  REPLAY: { pat: ['P', 'P', 'P'], label: 'リプレイ' },
  BELL: { pat: ['L', 'L', 'L'], label: 'ベル' },
  SUIKA: { pat: ['S', 'S', 'S'], label: 'スイカ' },
  CHERRY: { pat: ['C', null, null], lines: [1, 3], label: '上段チェリー' },
  CHERRY_BIG: { pat: ['C', 'C', 'C'], label: 'チェリー揃い' }, // BIG 確定。左上段のチェリー（CHERRY）も一緒にそろうことがある
  CHANCE: { pat: ['S', 'S', 'P'], label: 'チャンス目' },
  BIG: { pat: ['7', '7', '7'], label: 'BIG' },
  REG: { pat: ['B', 'B', 'B'], label: 'REG' },
  BLUE7: { pat: ['U', 'U', 'U'], label: '青7揃い', never: true }, // 役ではない。停止制御がかならず避ける
  // リーチ目（払い出しなし・中段だけ）：ボーナス成立中にしか出ない形。成立していなければ停止制御が必ず避ける
  RM_7A: { pat: ['7', '7', null], lines: [0], rm: '7', label: '7テンパイハズレ' },
  RM_7B: { pat: ['7', null, '7'], lines: [0], rm: '7', label: '7テンパイハズレ' },
  RM_7C: { pat: [null, '7', '7'], lines: [0], rm: '7', label: '7テンパイハズレ' },
  RM_BA: { pat: ['B', 'B', null], lines: [0], rm: 'B', label: 'BARテンパイハズレ' },
  RM_BB: { pat: ['B', null, 'B'], lines: [0], rm: 'B', label: 'BARテンパイハズレ' },
  RM_BC: { pat: [null, 'B', 'B'], lines: [0], rm: 'B', label: 'BARテンパイハズレ' },
  RM_U: { pat: ['U', null, null], lines: [0], rm: 'U', label: '左リール中段青7' }, // 左だけ（中・右はビタ押しですべらずに止まるので使わない）
};
const ROLE_NAMES = Object.keys(ROLES);
export const RM_NAMES = ROLE_NAMES.filter((n) => ROLES[n].rm);

export const PAY = {
  NORMAL: { BELL: 9, SUIKA: 6, CHERRY: 2, CHERRY_BIG: 2 },
  BIG: { BELL: 15 },
  REG: { BELL: 12 },
};

export const mod = (a) => ((a % N) + N) % N;
export const windowOf = (reel, stop) => [STRIPS[reel][mod(stop - 1)], STRIPS[reel][mod(stop)], STRIPS[reel][mod(stop + 1)]];
const windows = (stops) => stops.map((s, i) => (s == null ? null : windowOf(i, s)));

/** 役ごとに、そろったライン数（complete）と、まだそろう見込みのあるライン数（potential） */
export function roleStatus(name, wins) {
  const { pat, lines } = ROLES[name];
  let complete = 0, potential = 0;
  const done = [];
  for (const li of lines || ALL_LINES) {
    const L = LINES[li];
    let ok = true, open = false;
    for (let r = 0; r < 3; r++) {
      if (pat[r] == null) continue;
      const w = wins[r];
      if (!w) { open = true; continue; }
      if (w[L[r]] !== pat[r]) { ok = false; break; }
    }
    if (!ok) continue;
    if (open) potential++;
    else { complete++; done.push(li); }
  }
  return { complete, potential, lines: done };
}

/** 停止形の評価（大きいほど良い）。辞書順で比べる */
function scoreWins(wins, plan) {
  let viol = 0, forb = 0, avoid = 0, lean = 0, soft = 0;
  for (const n of ROLE_NAMES) {
    const st = roleStatus(n, wins);
    if (plan.lean.includes(n)) lean += (plan.allowed.includes(n) ? st.complete * 3 : 0) + st.potential;
    if (plan.allowed.includes(n)) {
      // soft：そろってもよいが、なるべくそろえない（ビタ押し失敗時のベル）
      if (plan.soft && plan.soft.includes(n)) { soft += st.complete; forb += st.potential; }
      continue;
    }
    viol += st.complete;
    if (n === 'BIG' || n === 'REG') avoid += st.potential;
    else if (!ROLES[n].rm && !plan.lean.includes(n)) forb += st.potential;
  }
  const sc = [-viol];
  for (const t of plan.targets) {
    const st = roleStatus(t, wins);
    sc.push(st.complete * 8 + st.potential);
  }
  sc.push(-soft, -forb, lean, -avoid);
  return sc;
}
/** 1 つの停止位置の評価値（シミュレーション用に公開） */
export function stopScore(reel, s, stops, plan) {
  const wins = [0, 1, 2].map((i) => (i === reel ? windowOf(i, s) : stops[i] == null ? null : windowOf(i, stops[i])));
  return scoreWins(wins, plan);
}
export const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

/*
 * 先読み（袋小路に入らないため・小役を取りこぼしにくくするため）
 *  第 2 停止：最後のリールを全コマのどこで押されても、成立していない役（リーチ目を含む）を
 *            そろえずに止められるか（bad）と、狙いの役がそろうか（hit）を数える
 *            狙いの役は、残りのリールも 7（REG は BAR）を狙って押されたときにそろう数（aim）を優先する
 *  第 1 停止：残り 2 本のどちらから・どこで押されても、上と同じ数え方で合計する
 * 結果は停止位置・方針ごとに覚えておくので、2 回目からは計算しない。
 */
const planKey = (p) => `${p.allowed.join(',')}|${p.targets.join(',')}|${p.lean.join(',')}|${p.soft.join(',')}`;
const lookCache = new Map();
/** 配列を差し替えたとき用（tools/check.mjs） */
export const clearLookCache = () => lookCache.clear();

// 狙い打ちの押し位置：その役を取るときに狙う図柄（7 か BAR）が中段・上段・枠の 1 コマ上にある瞬間
const AIM = { BIG: '7', REG: 'B', CHERRY: '7', CHERRY_BIG: '7', SUIKA: '7', CHANCE: '7' };
const isAim = (reel, b, sym) => [0, 1, 2].some((d) => STRIPS[reel][mod(b - d)] === sym);

function look2(reel, s, stops, plan) {
  const key = `2|${reel}|${s}|${stops.join(',')}|${planKey(plan)}`;
  let v = lookCache.get(key);
  if (v) return v;
  const next = [0, 1, 2].find((i) => i !== reel && stops[i] == null);
  const st2 = stops.slice();
  st2[reel] = s;
  const last = { ...plan, maxSlip: 4 };
  const sym = AIM[plan.targets[0]];
  let bad = 0, hit = 0, aim = 0;
  for (let b = 0; b < N; b++) {
    const t = chooseStop(next, b, st2, last, true);
    const wins = [0, 1, 2].map((i) => (i === next ? windowOf(i, t) : windowOf(i, st2[i])));
    if (scoreWins(wins, last)[0] < 0) bad++;
    if (plan.targets.length && roleStatus(plan.targets[0], wins).complete) {
      hit++;
      if (sym && isAim(next, b, sym)) aim++;
    }
  }
  v = { bad, hit, aim };
  lookCache.set(key, v);
  return v;
}

function look1(reel, s, plan) {
  const key = `1|${reel}|${s}|${planKey(plan)}`;
  let v = lookCache.get(key);
  if (v) return v;
  const st = [null, null, null];
  st[reel] = s;
  const rest = { ...plan, maxSlip: 4 };
  const sym = AIM[plan.targets[0]];
  let bad = 0, hit = 0, aim = 0;
  for (const second of [0, 1, 2].filter((i) => i !== reel)) {
    for (let b = 0; b < N; b++) {
      const t = chooseStop(second, b, st, rest);
      const st2 = st.slice();
      st2[second] = t;
      const wins = [0, 1, 2].map((i) => (st2[i] == null ? null : windowOf(i, st2[i])));
      if (scoreWins(wins, rest)[0] < 0) { bad += N; continue; }
      const r = look2(second, t, st, rest);
      bad += r.bad;
      hit += r.hit;
      if (sym && isAim(second, b, sym)) aim += r.aim;
    }
  }
  v = { bad, hit, aim };
  lookCache.set(key, v);
  return v;
}

/** 停止制御：押したコマ base から 0〜maxSlip コマのうち、いちばん良い位置に止める */
export function chooseStop(reel, base, stops, plan, noLook = false) {
  let best = mod(base), bestScore = null;
  const stopped = stops.filter((x) => x != null).length;
  for (let k = 0; k <= plan.maxSlip; k++) {
    const s = mod(base - k);
    const wins = [0, 1, 2].map((i) => (i === reel ? windowOf(i, s) : stops[i] == null ? null : windowOf(i, stops[i])));
    const sc = scoreWins(wins, plan);
    if (!noLook && stopped < 2) {
      if (sc[0] === 0) {
        const r = stopped === 1 ? look2(reel, s, stops, plan) : look1(reel, s, plan);
        sc.splice(1, 0, -r.bad, r.aim, r.hit);
      } else sc.splice(1, 0, -1e9, 0, 0);
    }
    sc.push(-k);
    if (!bestScore || cmp(sc, bestScore) > 0) { bestScore = sc; best = s; }
  }
  return best;
}

/**
 * ビタ押しのずれ：止まった位置 s と、図柄 sym が row（-1 上段・0 中段・1 下段・2 枠下）に来る位置との差（コマ）。
 * 0 なら成功。正は「早く押した」、負は「遅く押した」（リールは下向きに回るので、早く押すほど番号が大きい）
 */
export function bitaOffset(reel, s, sym = 'M', row = 0) {
  let best = null;
  for (let p = 0; p < N; p++) {
    if (STRIPS[reel][mod(p + row)] !== sym) continue;
    let d = mod(s - p);
    if (d > N / 2) d -= N;
    if (best == null || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best ?? 0;
}

/** 3 本とも止まった形の判定 */
export function evaluate(stops) {
  const wins = windows(stops);
  const out = [];
  for (const n of ROLE_NAMES) {
    const st = roleStatus(n, wins);
    if (st.complete) out.push({ name: n, lines: st.lines });
  }
  return out;
}

/** 2 本止まった時点の「テンパイ」（7・BAR がそろいかけているライン） */
export function tenpai(stops) {
  const wins = windows(stops);
  const res = [];
  for (const n of ['BIG', 'REG']) {
    const { pat } = ROLES[n];
    ALL_LINES.forEach((li) => {
      const L = LINES[li];
      let match = 0, open = 0;
      for (let r = 0; r < 3; r++) {
        if (!wins[r]) open++;
        else if (wins[r][L[r]] === pat[r]) match++;
      }
      if (open === 1 && match === 2) res.push({ name: n, line: li });
    });
  }
  return res;
}

/* ---------------- 抽選 ---------------- */

const W = 65536;
// 設定ごとのボーナス確率（分母）
export const BIG_DEN = [280, 274, 268, 259, 250, 242];
export const REG_DEN = [440, 422, 404, 378, 356, 334];
// 通常時の小役（設定共通、確率は 1/65536 単位）
const SMALL_NORMAL = [['REPLAY', 8980], ['PB_L', 6200], ['PB_C', 6200], ['PB_R', 6200], ['BELL', 1300], ['CHERRY', 1450], ['SUIKA', 760], ['CHANCE', 330]];
// ART 中はリプレイが増える（高確率リプレイ）
const SMALL_ART = [['REPLAY', 29790], ['PB_L', 6200], ['PB_C', 6200], ['PB_R', 6200], ['BELL', 1300], ['CHERRY', 1450], ['SUIKA', 760], ['CHANCE', 330], ['BITA', 164]];
// ボーナスの内訳（重複する小役の割合）
const BIG_SPLIT = [['CHERRY', 0.12], ['SUIKA', 0.06], ['CHANCE', 0.08]];
const REG_SPLIT = [['CHERRY', 0.18], ['SUIKA', 0.05], ['CHANCE', 0.05]];
const CHERRY_BIG_W = 24; // チェリー揃い（BIG 確定）

function buildTable(small, setting) {
  const t = small.map(([s, w]) => ({ small: s, bonus: null, w }));
  const big = W / BIG_DEN[setting - 1], reg = W / REG_DEN[setting - 1];
  t.push({ small: 'CHERRY_BIG', bonus: 'BIG', w: CHERRY_BIG_W });
  let rest = big - CHERRY_BIG_W;
  for (const [s, p] of BIG_SPLIT) t.push({ small: s, bonus: 'BIG', w: big * p });
  t.push({ small: null, bonus: 'BIG', w: rest - big * BIG_SPLIT.reduce((a, [, p]) => a + p, 0) });
  for (const [s, p] of REG_SPLIT) t.push({ small: s, bonus: 'REG', w: reg * p });
  t.push({ small: null, bonus: 'REG', w: reg * (1 - REG_SPLIT.reduce((a, [, p]) => a + p, 0)) });
  return t;
}
const BIG_TABLE = [{ small: 'BELL', w: 55000 }, { small: 'BITA', w: 5461 }];
const REG_TABLE = [{ small: 'BELL', w: 57000 }, { small: 'BITA', w: 6554 }];

function draw(table, rng) {
  let r = rng() * W;
  for (const e of table) { if ((r -= e.w) < 0) return e; }
  return { small: null, bonus: null };
}
const pick = (list, rng) => { let r = rng(); for (const [v, p] of list) { if ((r -= p) < 0) return v; } return list[list.length - 1][0]; };

// ボーナス
export const BIG_MAX = 300; // 払い出しがこの枚数に達したら終了
export const REG_MAX = 96;
export const BIG_ART_BASE = 10; // BIG 1 回でもらえる ART ゲーム数
export const BITA_ART = { BIG: 10, REG: 10 };

/* ---------------- 台 ---------------- */

export class Machine {
  constructor({ setting = 1, rng = Math.random, snapshot = null } = {}) {
    this.rng = rng;
    this.setting = setting;
    this.state = 'NORMAL'; // NORMAL / BIG / REG
    this.bonus = null; // 持ち越し中のボーナス
    this.bonusPaid = 0;
    this.bonusGames = 0;
    this.art = 0; // ART の残りゲーム数（ストック含む）
    this.artOn = false;
    this.replay = false;
    this.game = null;
    if (snapshot) Object.assign(this, snapshot);
    this.tables = { NORMAL: buildTable(SMALL_NORMAL, this.setting), ART: buildTable(SMALL_ART, this.setting) };
  }

  setSetting(s) {
    this.setting = s;
    this.tables = { NORMAL: buildTable(SMALL_NORMAL, s), ART: buildTable(SMALL_ART, s) };
  }

  snapshot() {
    const { setting, state, bonus, bonusPaid, bonusGames, art, artOn, replay } = this;
    return { setting, state, bonus, bonusPaid, bonusGames, art, artOn, replay };
  }

  get inArt() { return this.state === 'NORMAL' && this.artOn && this.art > 0; }

  /** レバーオン。この 1 ゲームの抽選結果を返す */
  lever() {
    const rng = this.rng;
    const g = { small: null, newBonus: null, carried: this.bonus, stops: [null, null, null], order: [], bita: null, events: [], state: this.state, art: this.inArt, nav: null };
    if (this.state === 'NORMAL') {
      const e = draw(this.inArt ? this.tables.ART : this.tables.NORMAL, rng);
      g.small = e.small;
      if (e.bonus && !this.bonus) { this.bonus = e.bonus; g.newBonus = e.bonus; }
      else if (e.bonus && this.bonus) g.small = e.small; // 持ち越し中は小役だけ有効
      if (g.small === 'CHERRY_BIG' && !this.bonus) { this.bonus = 'BIG'; g.newBonus = 'BIG'; }
      // ART：消化・上乗せ・直撃
      if (this.inArt && !this.bonus) {
        this.art--;
        g.artLeft = this.art;
        const add = this.artAddRoll(g.small);
        if (add) { this.art += add; g.events.push({ type: 'artAdd', games: add }); }
      } else if (!this.artOn && !this.bonus && this.state === 'NORMAL') {
        const p = { CHANCE: 0.2, SUIKA: 0.03, CHERRY: 0.01 }[g.small] ?? (g.small == null ? 1 / 16384 : 0);
        if (rng() < p) {
          const games = pick([[20, 0.5], [30, 0.3], [50, 0.15], [100, 0.05]], rng);
          this.art += games;
          g.events.push({ type: 'artWin', games });
        }
      }
      if (g.small && g.small.startsWith('PB_')) g.nav = { first: { PB_L: 0, PB_C: 1, PB_R: 2 }[g.small], show: g.art };
    } else {
      const e = draw(this.state === 'BIG' ? BIG_TABLE : REG_TABLE, rng);
      g.small = e.small;
      this.bonusGames++;
    }
    // ビタ押しは中か右リールを第 1 停止で（左リールには彗星がない）
    if (g.small === 'BITA') g.bita = { reel: 1 + Math.floor(rng() * 2), success: null };
    g.carried = this.bonus;
    this.game = g;
    return g;
  }

  artAddRoll(small) {
    const rng = this.rng;
    if (small === 'CHERRY' && rng() < 0.1) return 10;
    if (small === 'SUIKA' && rng() < 0.3) return pick([[10, 0.7], [20, 0.25], [30, 0.05]], rng);
    if (small === 'CHANCE') return pick([[10, 0.5], [20, 0.35], [30, 0.1], [50, 0.05]], rng);
    return 0;
  }

  /** 停止制御の方針（その時点の止まり方による） */
  plan(reel) {
    const g = this.game;
    const allowed = [], targets = [], lean = [], soft = [];
    let maxSlip = 4;
    const first = g.order.length ? g.order[0] : reel;
    const s = g.small;
    if (s === 'REPLAY' || s === 'BELL' || s === 'SUIKA' || s === 'CHERRY' || s === 'CHANCE') { allowed.push(s); targets.push(s); }
    else if (s === 'CHERRY_BIG') { allowed.push(s, 'CHERRY'); targets.push(s); } // 上段チェリーと重なってもよい
    else if (s && s.startsWith('PB_')) {
      if (first === g.nav.first) { allowed.push('BELL'); targets.push('BELL'); }
    } else if (s === 'BITA') {
      const b = g.bita;
      if (reel === b.reel && b.success === null && first === reel) { maxSlip = 0; allowed.push('BELL'); targets.push('BELL'); }
      else if (b.success === true) { allowed.push('BELL'); targets.push('BELL'); } // 彗星が中段だとベルはそろわない（払い出しは settle で）
      else if (b.success === false) { allowed.push('BELL'); soft.push('BELL'); } // 失敗：ベルはなるべく外す（外しきれないときだけそろう）
    }
    if (this.state !== 'NORMAL') allowed.push(...RM_NAMES); // ボーナス中は出目を問わない
    else if (this.bonus) {
      // ボーナス成立中：リーチ目を出しにいく
      allowed.push(...RM_NAMES);
      if (!s) { allowed.push(this.bonus); targets.push(this.bonus); }
      else lean.push(this.bonus);
      lean.push(...RM_NAMES);
    }
    return { allowed, targets, lean, soft, maxSlip };
  }

  /** 第 n 停止。base は押した瞬間に中段へ来ていたコマ。止まった位置を返す */
  stop(reel, base) {
    const g = this.game;
    if (!g || g.stops[reel] != null) return null;
    // ビタ押しのリール以外から止めたら、その時点で失敗
    if (g.bita && g.bita.success === null && reel !== g.bita.reel) g.bita.success = false;
    const s = chooseStop(reel, base, g.stops, this.plan(reel));
    g.stops[reel] = s;
    g.order.push(reel);
    if (g.bita && g.bita.success === null && reel === g.bita.reel) {
      const b = g.bita;
      b.offset = bitaOffset(reel, s, b.sym || 'M', b.row || 0);
      b.success = b.offset === 0;
    }
    return s;
  }

  /** 3 本止まったあとの精算 */
  settle() {
    const g = this.game;
    const roles = evaluate(g.stops);
    const res = { roles, pay: 0, replay: false, bonusStart: null, bonusEnd: null, artStart: false, artEnd: false, artAdd: 0, events: g.events };
    const payTable = PAY[this.state];
    const cherryBig = roles.some((r) => r.name === 'CHERRY_BIG');
    for (const r of roles) {
      if (r.name === 'REPLAY') res.replay = true;
      else if (r.name === 'CHERRY' && cherryBig) continue; // チェリー揃いに入っている上段チェリーは別に払わない
      else if (payTable[r.name]) res.pay += payTable[r.name];
    }
    // ビタ押し：成功はベルと同じ枚数（彗星が中段に止まるとベルはそろわないので、出目にかかわらず払う）
    if (g.bita) {
      res.bita = { reel: g.bita.reel, success: g.bita.success };
      if (g.bita.success) {
        res.pay = Math.max(res.pay, payTable.BELL);
        const add = this.state === 'NORMAL' ? pick([[10, 0.7], [20, 0.25], [30, 0.05]], this.rng) : BITA_ART[this.state];
        this.art += add;
        res.artAdd += add;
        res.events.push({ type: 'bitaAdd', games: add });
      }
    }
    if (this.state === 'NORMAL') {
      const b = roles.find((r) => r.name === 'BIG' || r.name === 'REG');
      if (b && b.name === this.bonus) {
        res.bonusStart = b.name;
        this.state = b.name;
        this.bonus = null;
        this.bonusPaid = 0;
        this.bonusGames = 0;
        if (b.name === 'BIG') { this.art += BIG_ART_BASE; res.artAdd += BIG_ART_BASE; }
      }
      if (g.events.some((e) => e.type === 'artWin') && !this.artOn) { this.artOn = true; res.artStart = true; }
      if (this.artOn && this.art <= 0 && !this.bonus && this.state === 'NORMAL') { this.artOn = false; this.art = 0; res.artEnd = true; }
    } else {
      this.bonusPaid += res.pay;
      const max = this.state === 'BIG' ? BIG_MAX : REG_MAX;
      if (this.bonusPaid >= max) {
        res.bonusEnd = this.state;
        this.state = 'NORMAL';
        if (this.art > 0 && !this.artOn) { this.artOn = true; res.artStart = true; }
      }
    }
    this.replay = res.replay;
    res.state = this.state;
    res.art = this.art;
    res.artOn = this.artOn;
    this.game = null;
    return res;
  }
}
