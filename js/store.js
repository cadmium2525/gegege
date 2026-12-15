/*
 * 端末内（localStorage）への保存：設定・いまのチャレンジ・自己ベスト・これまでの記録。
 */
const KEY = 'cometrush.v2';
const OLD_KEY = 'cometrush.v1'; // 通常台があったころの保存。音量などの設定だけ引きつぐ

export const ROW_KEYS = [-2, -1, 0, 1, 2];

export function newStats() {
  const nk = () => ({ n: 0, ok: 0 });
  return {
    games: 0, ok: 0, miss: 0, clears: 0,
    reel: [0, 1, 2].map(() => ({ n: 0, ok: 0, off: {} })),
    row: Object.fromEntries(ROW_KEYS.map((r) => [r, nk()])),
    sym: { 7: nk(), U: nk() },
  };
}

export function defaults() {
  return {
    settings: { bgmVol: 0.7, seVol: 0.9, lag: 20, dimOthers: true, autoStop: false, silentPlay: false, haptics: true, target: 20, rpm: 80 },
    run: null, // いまのチャレンジ（challenge.js の Run.snapshot()）
    records: {}, // 自己ベスト：{ '20_80': [{ g, ok, miss, at, t, auto }, ...] } ゲーム数の少ない順に 10 件
    times: {}, // 最速タイム：{ '20_80': [...], '20_80_auto': [...] } タイムの短い順に 10 件（自動停止を使ったものは別）
    runs: [], // クリアした記録（新しい順）
    stats: newStats(),
    reelPos: [4, 4, 4],
    player: { name: '', uid: null, refresh: null, pending: false, boards: [] }, // グローバルランキング（名前・匿名ログイン）
  };
}

export const recordKey = (target, rpm) => `${target}_${rpm}`;
export const timeKey = (target, rpm, auto = false) => `${target}_${rpm}${auto ? '_auto' : ''}`;

export class Store {
  constructor() {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    const def = defaults();
    const d = read(KEY);
    if (d) {
      const stats = { ...newStats(), ...(d.stats || {}) };
      this.data = { ...def, ...d, settings: { ...def.settings, ...(d.settings || {}) }, stats };
    } else {
      this.data = def;
      const old = read(OLD_KEY);
      if (old && old.settings) {
        for (const k of ['bgmVol', 'seVol', 'lag', 'silentPlay', 'haptics']) if (old.settings[k] != null) def.settings[k] = old.settings[k];
      }
    }
    this.timer = 0;
  }
  save(now = false) {
    clearTimeout(this.timer);
    const f = () => { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* 容量不足など */ } };
    if (now) f(); else this.timer = setTimeout(f, 200);
  }
  /** 記録をすべて消す（設定は残す） */
  reset() {
    const { settings, player } = this.data;
    this.data = defaults();
    this.data.settings = settings;
    if (player) this.data.player = { ...player, pending: false }; // ランキングの名前はそのまま（載った記録はサーバーに残る）
    this.save(true);
  }
}
