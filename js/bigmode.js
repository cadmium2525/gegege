/*
 * BIG ビタ押しモード：ずっと BIG を打つ。毎ゲーム（設定で頻度を変えられる）次の 3 つのどれかがランダムに出る。
 *   ① 中リールの赤 7 を枠下（下段のすぐ下）にビタ押し
 *   ② 左リールの赤 7 を上段にビタ押し
 *   ③ 右リールの赤 7 を中段にビタ押し
 * 光ったリールを第 1 停止に、すべりなし（0 コマ）で止める。成功で 15 枚、失敗は 0 枚。
 * 払い出しが BIG_MAX 枚に達したら BIG 終了、すぐ次の BIG へ。
 */
import { Machine, evaluate, PAY, BIG_MAX } from './machine.js';

export const CHALLENGES = [
  { id: 'C', reel: 1, row: 2, name: '中リール', where: '枠下' },
  { id: 'L', reel: 0, row: -1, name: '左リール', where: '上段' },
  { id: 'R', reel: 2, row: 0, name: '右リール', where: '中段' },
];
export const BITA_PAY = 15;
export const FREQS = [1, 0.5, 0.25];

export class BigMachine extends Machine {
  constructor(opts = {}) {
    super(opts);
    this.freq = opts.freq ?? 1;
    if (this.state !== 'BIG') this.newBig();
    this.art = 0;
    this.artOn = false;
    this.bonus = null;
    this.replay = false;
  }

  newBig() {
    this.state = 'BIG';
    this.bonusPaid = 0;
    this.bonusGames = 0;
  }

  get inArt() { return false; }

  lever() {
    if (this.state !== 'BIG') this.newBig();
    const g = { small: 'BELL', newBonus: null, carried: null, stops: [null, null, null], order: [], bita: null, events: [], state: 'BIG', art: false, nav: null };
    this.bonusGames++;
    if (this.rng() < this.freq) {
      const ch = CHALLENGES[Math.floor(this.rng() * CHALLENGES.length)];
      g.small = 'BITA';
      g.bita = { reel: ch.reel, row: ch.row, sym: '7', id: ch.id, success: null, offset: null };
    }
    this.game = g;
    return g;
  }

  settle() {
    const g = this.game;
    const roles = evaluate(g.stops);
    const res = { roles, pay: 0, replay: false, bonusStart: null, bonusEnd: null, artStart: false, artEnd: false, artAdd: 0, events: g.events, showLines: true };
    if (g.bita) {
      // ビタ押しのゲームは成功なら 15 枚（ベルがそろってもそろわなくても同じ）、失敗は 0 枚
      res.bita = { reel: g.bita.reel, success: g.bita.success, id: g.bita.id, offset: g.bita.offset, first: g.order[0] === g.bita.reel };
      res.pay = g.bita.success ? BITA_PAY : 0;
      res.showLines = !!g.bita.success;
    } else {
      for (const r of roles) if (PAY.BIG[r.name]) res.pay += PAY.BIG[r.name];
    }
    this.bonusPaid += res.pay;
    if (this.bonusPaid >= BIG_MAX) {
      res.bonusEnd = 'BIG';
      res.bigResult = { games: this.bonusGames, paid: this.bonusPaid };
      this.newBig();
    }
    res.state = this.state;
    res.art = 0;
    res.artOn = false;
    this.game = null;
    return res;
  }
}
