/*
 * 端末内（localStorage）への保存：設定・メダル・データカウンター・台の状態。
 */
const KEY = 'cometrush.v1';

export function defaults() {
  return {
    settings: { setting: 'random', bgmVol: 0.7, seVol: 0.9, rpm: 80, lag: 20, wait: true, autoBet: true, silentPlay: false, haptics: true, notice: 'lamp', mode: 'big', bitaFreq: 0 },
    hidden: 1 + Math.floor(Math.random() * 6),
    wallet: { credit: 0, pool: 0, lent: 0 },
    stats: newStats(),
    machine: null,
    bigStats: newBigStats(),
    bigMachine: null,
    notice: null,
    lastNav: null,
  };
}

export function newStats() {
  return {
    games: 0, since: 0, big: 0, reg: 0, artFirst: 0, artGames: 0, in: 0, out: 0,
    counts: { BELL: 0, CHERRY: 0, SUIKA: 0, REPLAY: 0, CHANCE: 0, BITA: 0, BITA_OK: 0 },
    history: [], slump: [0], diff: 0, maxDiff: 0, minDiff: 0,
  };
}

/** BIG ビタ押しモードのデータ：通常台と同じ形に、挑戦ごとの成功数・ずれの分布を足したもの */
export function newBigStats() {
  const one = () => ({ n: 0, ok: 0, order: 0, off: {} });
  return { ...newStats(), bita: { C: one(), L: one(), R: one() }, cur: { n: 0, ok: 0 }, best: 0 };
}

export class Store {
  constructor() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch { d = null; }
    const def = defaults();
    this.data = d ? { ...def, ...d, settings: { ...def.settings, ...(d.settings || {}) }, stats: { ...newStats(), ...(d.stats || {}) }, bigStats: { ...newBigStats(), ...(d.bigStats || {}) } } : def;
    this.timer = 0;
  }
  save(now = false) {
    clearTimeout(this.timer);
    const f = () => { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* 容量不足など */ } };
    if (now) f(); else this.timer = setTimeout(f, 200);
  }
  reset(keepSettings = true) {
    const s = this.data.settings;
    this.data = defaults();
    if (keepSettings) this.data.settings = s;
    this.save(true);
  }
}
