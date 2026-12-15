/*
 * ビタ押しチャレンジ：毎ゲームのミッション（どのリールの・どの 7 を・どの段に）と、1 回のチャレンジの進み方。
 * 画面や音には触らない純粋なロジック（Node の tools/test.mjs でも動く）。
 *
 *  - レバーを引くたびに 1 ゲーム。ミッションは 3 リール × 2 図柄 × 5 段 = 30 通りからランダム
 *  - 光ったリールを第 1 停止に。リールはすべらず、押した瞬間の位置でそのまま止まる
 *  - 狙いの図柄が狙いの段にぴったり止まれば成功。第 1 停止が別のリールなら失敗（押し順ミス）
 *  - 成功が目標回数（10・20・50 回など）に届くまでのゲーム数がスコア。少ないほどよい
 */
import { N, mod, bitaOffset } from './strip.js';

export const REEL_NAMES = ['左', '中', '右'];
export const MISSION_SYMS = [{ sym: '7', name: '赤7' }, { sym: 'U', name: '青7' }];
export const ROWS = [
  { row: -2, name: '枠上', note: '上段のすぐ上' },
  { row: -1, name: '上段' },
  { row: 0, name: '中段' },
  { row: 1, name: '下段' },
  { row: 2, name: '枠下', note: '下段のすぐ下' },
];
export const rowName = (row) => ROWS.find((r) => r.row === row).name;
export const symName = (sym) => MISSION_SYMS.find((s) => s.sym === sym).name;
export const TARGETS = [10, 20, 50];
export const SPEEDS = [{ rpm: 80, name: '標準' }, { rpm: 65, name: 'ゆっくり' }, { rpm: 50, name: '練習' }];
export const speedName = (rpm) => (SPEEDS.find((s) => s.rpm === rpm) || { name: `${rpm}回転` }).name;

/** ミッションをランダムに 1 つ */
export function randomMission(rng = Math.random) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  return { reel: Math.floor(rng() * 3), sym: pick(MISSION_SYMS).sym, row: pick(ROWS).row };
}

/** ミッションの文（例：「右リールの青7を中段に」） */
export const missionText = (m) => `${REEL_NAMES[m.reel]}リールの${symName(m.sym)}を${rowName(m.row)}に`;

const newReelStat = () => ({ n: 0, ok: 0, off: {} });

export class Run {
  constructor({ target = 20, rpm = 80, rng = Math.random, snapshot = null } = {}) {
    this.rng = rng;
    this.target = target;
    this.rpm = rpm;
    this.games = 0;
    this.ok = 0;
    this.miss = 0; // 押し順ミス
    this.reel = [newReelStat(), newReelStat(), newReelStat()];
    this.started = Date.now();
    this.finished = null;
    this.game = null;
    if (snapshot) Object.assign(this, JSON.parse(JSON.stringify(snapshot)));
  }

  snapshot() {
    const { target, rpm, games, ok, miss, reel, started, finished, game } = this;
    return { target, rpm, games, ok, miss, reel, started, finished, game };
  }

  get done() { return this.ok >= this.target; }

  /** レバーオン。新しいミッションを返す */
  lever() {
    if (this.game || this.done) return null;
    this.games++;
    this.game = { mission: randomMission(this.rng), stops: [null, null, null], order: [], success: null, offset: null, first: null };
    return this.game;
  }

  /** 停止。base は押した瞬間に中段へ来ていたコマ。すべらないのでそのまま止まる */
  stop(reel, base) {
    const g = this.game;
    if (!g || g.stops[reel] != null) return null;
    const s = mod(base);
    g.stops[reel] = s;
    g.order.push(reel);
    if (g.success === null) {
      const m = g.mission;
      g.first = reel === m.reel;
      if (g.first) {
        g.offset = bitaOffset(reel, s, m.sym, m.row);
        g.success = g.offset === 0;
      } else g.success = false;
    }
    return s;
  }

  /** 3 本止まったあと（または途中で終わったとき）の精算 */
  settle() {
    const g = this.game;
    if (!g) return null;
    const m = g.mission;
    const success = g.success === true;
    const st = this.reel[m.reel];
    st.n++;
    if (success) { st.ok++; this.ok++; }
    if (g.first === false) this.miss++;
    else if (g.success === false) st.off[g.offset] = (st.off[g.offset] || 0) + 1;
    // g.success === null：止める前に終わった（読み込み直しなど）。失敗として数えるだけ
    const res = { mission: m, success, offset: g.offset, orderMiss: g.first === false, unfinished: g.success === null, games: this.games, ok: this.ok, cleared: false };
    this.game = null;
    if (this.done && !this.finished) { this.finished = Date.now(); res.cleared = true; }
    return res;
  }
}

/** ずれの値を「2コマ早い」などの文に */
export const offsetText = (off) => (off ? `${Math.abs(off)}コマ${off > 0 ? '早い' : '遅い'}` : '');
export { N };
