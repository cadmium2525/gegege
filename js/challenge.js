/*
 * ビタ押しチャレンジ：毎ゲームのミッション（どのリールの・どの 7 を・どの段に）と、1 回のチャレンジの進み方。
 * 画面や音には触らない純粋なロジック（Node の tools/test.mjs でも動く）。
 *
 *  - レバーを引くたびに 1 ゲーム。ミッションは 3 リール × 2 図柄 × 5 段 = 30 通りからランダム
 *  - 光ったリールを第 1 停止に。リールはすべらず、押した瞬間の位置でそのまま止まる
 *  - 狙いの図柄が狙いの段にぴったり止まれば成功。第 1 停止が別のリールなら失敗（押し順ミス）
 *  - 成功が目標回数（10・20・50 回など）に届くまでのゲーム数がスコア。少ないほどよい
 *  - あわせてクリアまでのタイムも計る（RTA）。時計は最初のレバーで動き出し、最後の成功を決めた
 *    停止ボタンを押した瞬間に止まる。アプリを離れている間などは pause() で止め、resume() で再開
 *    （時刻 t は performance.now() のような単調な ms。保存するのは積み上げた elapsed だけ）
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

/** タイムの文字（例：83456 ms → "1:23.45"、1 時間をこえたら "1:02:03.45"）。dec は秒の小数の桁数（切り捨て） */
export function fmtTime(ms, dec = 2) {
  if (ms == null || !Number.isFinite(ms)) return '-';
  const f = 10 ** dec;
  const u = Math.floor((Math.max(0, ms) * f) / 1000 + 1e-6);
  const frac = u % f;
  let s = Math.floor(u / f);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  s %= 60;
  const tail = dec ? `.${String(frac).padStart(dec, '0')}` : '';
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${tail}` : `${m}:${String(s).padStart(2, '0')}${tail}`;
}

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
    // タイム
    this.elapsed = 0; // 時計を止めた時点までに積み上げた ms
    this.clock = null; // 時計が動いているときの、動き出した時刻（保存しない）
    this.time = null; // クリアのタイム（最後の成功を決めた瞬間）
    this.timed = true; // false：タイムを計っていなかったころに始めたチャレンジ（タイムの記録なし）
    this.auto = false; // 「残りのリールを自動で止める」を使った（タイムは別のランキング）
    if (snapshot) {
      Object.assign(this, JSON.parse(JSON.stringify(snapshot)));
      if (snapshot.elapsed == null) this.timed = this.games === 0;
      this.clock = null; // 読み込み直したら、次のレバーまで止めておく
    }
  }

  /** 保存用。t を渡すと、動いている時計の分も elapsed に入れて保存する */
  snapshot(t = null) {
    const { target, rpm, games, ok, miss, reel, started, finished, game, time, timed, auto } = this;
    const elapsed = time ?? this.timeAt(t) ?? 0;
    return { target, rpm, games, ok, miss, reel, started, finished, game, elapsed, time, timed, auto };
  }

  get done() { return this.ok >= this.target; }

  /* ---------- 時計 ---------- */

  /** 時刻 t でのタイム（ms）。計っていないチャレンジは null */
  timeAt(t = null) {
    if (!this.timed) return null;
    if (this.time != null) return this.time;
    return this.elapsed + (this.clock != null && t != null ? Math.max(0, t - this.clock) : 0);
  }
  get running() { return this.clock != null; }
  resume(t) {
    if (this.timed && this.clock == null && this.time == null && !this.finished) this.clock = t;
  }
  pause(t) {
    if (this.clock == null) return;
    this.elapsed += Math.max(0, t - this.clock);
    this.clock = null;
  }
  /** 最後の成功が決まった：時計を止めてタイムを確定 */
  stopClock(t) {
    if (!this.timed || this.time != null) return;
    this.pause(t);
    this.time = this.elapsed;
  }

  /** レバーオン。新しいミッションを返す。t：レバーを引いた時刻（時計がこれで動き出す・再開する） */
  lever(t = null) {
    if (this.game || this.done) return null;
    if (t != null) this.resume(t);
    this.games++;
    this.game = { mission: randomMission(this.rng), stops: [null, null, null], order: [], success: null, offset: null, first: null };
    return this.game;
  }

  /** 停止。base は押した瞬間に中段へ来ていたコマ。すべらないのでそのまま止まる。t：押した時刻 */
  stop(reel, base, t = null) {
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
      // 目標回数ちょうどの成功：この瞬間にタイムが決まる
      if (g.success && this.ok + 1 >= this.target && t != null) this.stopClock(t);
    }
    return s;
  }

  /** 3 本止まったあと（または途中で終わったとき）の精算。t：いまの時刻（タイムが未確定のままクリアしたときだけ使う） */
  settle(t = null) {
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
    if (this.done && !this.finished) {
      this.stopClock(t ?? this.clock); // ふつうは stop() で確定ずみ
      this.finished = Date.now();
      res.cleared = true;
      res.time = this.time;
    }
    return res;
  }
}

/** ずれの値を「2コマ早い」などの文に */
export const offsetText = (off) => (off ? `${Math.abs(off)}コマ${off > 0 ? '早い' : '遅い'}` : '');
export { N };
