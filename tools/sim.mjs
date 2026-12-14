#!/usr/bin/env node
/*
 * コメットラッシュの機械割シミュレーション。
 *   node tools/sim.mjs [ゲーム数=2000000] [--player perfect|casual|aim7] [--bita 0.0〜1.0] [--setting 1,6]
 *
 * perfect：すべての停止で最良のタイミング（小役・ボーナスを取りこぼさない）、ナビどおり、ビタ押しは --bita の確率で成功
 * casual ：通常時は適当打ち（左から・タイミングはランダム）、ボーナスは 7 を狙う、ナビどおり
 * aim7   ：通常時はいつも全リール 7 を中段〜枠上に狙う（押し位置は 7・7 の 1 コマ上・2 コマ上のどれか）。ボーナス成立中はボーナスを狙う
 * 停止制御が「成立していない役をそろえてしまった」回数（違反）も数える。0 でなければ配列か制御がおかしい。
 */
import { Machine, chooseStop, stopScore, cmp, N, STRIPS, ROLES } from '../js/machine.js';

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const player = flag('--player', 'perfect');
const bitaRate = Number(flag('--bita', player === 'perfect' ? 1 : 0.3));
const settings = flag('--setting', '1,2,3,4,5,6').split(',').map(Number);
const GAMES = Number(args[0] || 2000000);

// 再現性のある乱数
function xorshift(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

function pressBase(m, reel) {
  const g = m.game;
  const plan = m.plan(reel);
  // ビタ押し：成功なら彗星の位置、失敗ならそれ以外
  if (g.bita && reel === g.bita.reel) {
    const target = STRIPS[reel].indexOf('M');
    return m.rng() < bitaRate ? target : (target + 1 + Math.floor(m.rng() * (N - 1))) % N;
  }
  const needAim = g.carried || ['CHERRY', 'CHERRY_MID', 'SUIKA', 'CHANCE'].includes(g.small);
  if (player === 'aim7' && g.state === 'NORMAL' && !(g.carried && !g.small)) {
    const sevens = STRIPS[reel].flatMap((x, i) => (x === '7' ? [i] : []));
    return (sevens[Math.floor(m.rng() * sevens.length)] + Math.floor(m.rng() * 3)) % N;
  }
  const aim = needAim && (player === 'perfect' || (g.carried && !g.small));
  if (!aim) return Math.floor(m.rng() * N);
  // 全 21 コマを試して、制御の評価がいちばん良くなる押し位置を選ぶ
  let best = 0, bestSc = null;
  for (let b = 0; b < N; b++) {
    const s = chooseStop(reel, b, g.stops, plan);
    const sc = stopScore(reel, s, g.stops, plan);
    if (!bestSc || cmp(sc, bestSc) > 0) { bestSc = sc; best = b; }
  }
  return best;
}

function run(setting) {
  const m = new Machine({ setting, rng: xorshift(setting * 7919 + 13) });
  const st = { in: 0, out: 0, big: 0, reg: 0, artGames: 0, artWins: 0, viol: 0, games: 0, missCherry: 0, cherry: 0, missSuika: 0, suika: 0, bita: 0, bitaOk: 0, normalIn: 0, normalOut: 0, carriedGames: 0, rmShown: 0, must: 0, mustMiss: 0 };
  for (let i = 0; i < GAMES; i++) {
    const free = m.replay;
    if (!free) st.in += 3;
    const inArt = m.inArt;
    const g = m.lever();
    if (inArt) st.artGames++;
    st.games++;
    let order = [0, 1, 2];
    if (g.nav && g.nav.show) order = [g.nav.first, ...[0, 1, 2].filter((r) => r !== g.nav.first)];
    if (g.bita) order = [g.bita.reel, ...[0, 1, 2].filter((r) => r !== g.bita.reel)];
    for (const r of order) m.stop(r, pressBase(m, r));
    const small = g.small, carried = g.carried, first = g.order[0];
    const res = m.settle();
    st.out += res.pay;
    if (!inArt && g.state === 'NORMAL') { if (!free) st.normalIn += 3; st.normalOut += res.pay; }
    if (res.bonusStart === 'BIG') st.big++;
    if (res.bonusStart === 'REG') st.reg++;
    if (res.artStart) st.artWins++;
    if (res.bita) { st.bita++; if (res.bita.success) st.bitaOk++; }
    if (small === 'CHERRY' && g.state === 'NORMAL') { st.cherry++; if (!res.roles.some((r) => r.name === 'CHERRY')) st.missCherry++; }
    if (small === 'SUIKA' && g.state === 'NORMAL') { st.suika++; if (!res.roles.some((r) => r.name === 'SUIKA')) st.missSuika++; }
    // かならずそろうはずの役（リプレイ・共通ベル・正解押し順のベル）を落としていないか
    const must = small === 'REPLAY' || small === 'BELL' || (small && small.startsWith('PB_') && first === g.nav.first) ? (small === 'REPLAY' ? 'REPLAY' : 'BELL') : null;
    if (must) { st.must++; if (!res.roles.some((r) => r.name === must)) { st.mustMiss++; if (st.mustMiss <= 3) console.error('とりこぼし', JSON.stringify({ small, carried, state: g.state, roles: res.roles, stops: g.stops, order: g.order })); } }
    if (g.state === 'NORMAL' && carried && !res.bonusStart) { st.carriedGames++; if (res.roles.some((r) => ROLES[r.name].rm)) st.rmShown++; }
    for (const r of res.roles) {
      if (ROLES[r.name].rm) {
        // リーチ目：ボーナス成立中・ボーナス中・ART のビタ押し成功（狙ったリールの中段彗星）だけ
        if (g.state !== 'NORMAL' || carried || (small === 'BITA' && res.bita.success && r.name === ['RM_ML', 'RM_MC', 'RM_MR'][res.bita.reel])) continue;
      }
      let ok = r.name === small;
      if (r.name === 'BELL' && small && small.startsWith('PB_') && first === g.nav.first) ok = true;
      if (r.name === 'BELL' && small === 'BITA') ok = true;
      if ((r.name === 'BIG' || r.name === 'REG') && r.name === carried && !small) ok = true;
      if (!ok) { st.viol++; if (st.viol <= 5) console.error('違反', JSON.stringify({ small, carried, roles: res.roles, stops: g.stops, order: g.order })); }
    }
  }
  return st;
}

console.log(`プレイヤー: ${player}  ビタ成功率: ${bitaRate}  ${GAMES.toLocaleString()} ゲーム/設定`);
console.log('設定  機械割   BIG       REG       ART初当り  ART比率  通常時のベース  チェリー取りこぼし  スイカ取りこぼし  ビタ成功  違反  リーチ目出現（成立中ハズレ時）  必須役こぼし');
for (const s of settings) {
  const st = run(s);
  const rate = (st.out / st.in) * 100;
  const base = (50 / (st.normalIn - st.normalOut)) * (st.normalIn / 3);
  console.log(
    `${s}    ${rate.toFixed(1).padStart(5)}%  1/${(st.games / st.big).toFixed(1).padEnd(7)} 1/${(st.games / st.reg).toFixed(1).padEnd(7)} 1/${(st.games / st.artWins).toFixed(0).padEnd(8)} ${((st.artGames / st.games) * 100).toFixed(1).padStart(5)}%   ${base.toFixed(1).padStart(5)}G/50枚     ${((st.missCherry / st.cherry) * 100).toFixed(1).padStart(5)}%            ${((st.missSuika / st.suika) * 100).toFixed(1).padStart(5)}%         ${((st.bitaOk / Math.max(1, st.bita)) * 100).toFixed(0)}%     ${st.viol}     ${((st.rmShown / Math.max(1, st.carriedGames)) * 100).toFixed(1)}%    ${st.mustMiss}/${st.must}`,
  );
}
