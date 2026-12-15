#!/usr/bin/env node
/*
 * リール配列と停止制御の総当たりチェック。
 *   node tools/check.mjs [--strips 左,中,右]
 *
 * 押し順 6 通り × 押す位置 20×20×20 をすべて試して、
 *  - リプレイ・共通ベル・正解押し順の押し順ベルを取りこぼさないか
 *    （左リールを最後に止めない 4 通りの押し順では 0% でなければだめ。
 *      左を最後に止める 2 通りは、この配列では必ずそろえる止め方がないので、こぼす割合だけ出す）
 *  - 成立していない役やリーチ目が出ないか（違反。0 でなければだめ）
 *  - チェリー・スイカ・チャンス目を適当打ち／全リール 7 狙いでどれだけ取れるか
 *  - ボーナス成立中のハズレでリーチ目がどれだけ出るか
 * を数える。
 */
import { Machine, evaluate, N, STRIPS, ROLES, clearLookCache } from '../js/machine.js';

const args = process.argv.slice(2);
const i = args.indexOf('--strips');
if (i >= 0) { args[i + 1].split(',').forEach((s, r) => (STRIPS[r] = s.split(''))); clearLookCache(); }
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const leftLast = (o) => o[2] === 0;
const FIRST = { PB_L: 0, PB_C: 1, PB_R: 2 };

function play(m, small, bonus, order, bases, bitaReel = null) {
  m.state = 'NORMAL';
  m.bonus = bonus;
  m.game = { small, carried: bonus, stops: [null, null, null], order: [], bita: bitaReel == null ? null : { reel: bitaReel, success: null }, events: [], state: 'NORMAL', art: false, nav: small && small.startsWith('PB_') ? { first: { PB_L: 0, PB_C: 1, PB_R: 2 }[small], show: false } : null };
  for (const r of order) m.stop(r, bases[r]);
  return { roles: evaluate(m.game.stops), stops: m.game.stops };
}

/** 押し位置の候補：random は全コマ、aim7・aimB は 7・BAR が中段・上段・枠の 1 コマ上にある瞬間 */
const presses = (reel, how) => (how === 'random' ? [...Array(N).keys()] : STRIPS[reel].flatMap((x, i) => (x === (how === 'aim7' ? '7' : 'B') ? [i, (i + 1) % N, (i + 2) % N] : [])));

function check(small, bonus, how, orders = ORDERS) {
  const m = new Machine({ setting: 1, rng: Math.random });
  const st = { n: 0, hit: 0, viol: 0, rm: 0, bonusHit: 0, ex: null };
  const want = small && small.startsWith('PB_') ? 'BELL' : small;
  const also = small === 'CHERRY_BIG' ? ['CHERRY'] : []; // 一緒にそろってもよい役
  for (const order of orders) {
    const P = [0, 1, 2].map((r) => presses(r, how));
    for (const a of P[0]) for (const b of P[1]) for (const c of P[2]) {
      const { roles, stops } = play(m, small, bonus, order, [a, b, c]);
      st.n++;
      const names = roles.map((r) => r.name);
      const pbOk = small && small.startsWith('PB_') ? order[0] === m.game.nav.first : true;
      if (want && pbOk && names.includes(want)) st.hit++;
      if (bonus && names.includes(bonus)) st.bonusHit++;
      if (!names.includes(bonus) && names.some((n) => ROLES[n].rm)) st.rm++;
      const bad = names.filter((n) => {
        if (ROLES[n].rm) return !bonus;
        if (n === bonus) return !!small;
        if (n === want) return !pbOk;
        return !also.includes(n);
      });
      if (bad.length) { st.viol++; st.ex ??= { order, bases: [a, b, c], stops, bad }; }
    }
  }
  return st;
}

const pct = (a, b) => `${((a / b) * 100).toFixed(2)}%`;
console.log('配列', STRIPS.map((s) => s.join('')).join(' '));
const rows = [];
for (const small of ['REPLAY', 'BELL', 'PB_L', 'PB_C', 'PB_R']) {
  const orders = small.startsWith('PB_') ? ORDERS.filter((o) => o[0] === FIRST[small]) : ORDERS;
  const st = check(small, null, 'random', orders.filter((o) => !leftLast(o)));
  const ll = orders.some(leftLast) ? check(small, null, 'random', orders.filter(leftLast)) : null;
  rows.push([small, 'random', `取りこぼし ${pct(st.n - st.hit, st.n)}${ll ? `（左が最後の押し順 ${pct(ll.n - ll.hit, ll.n)}）` : ''}`, `違反 ${st.viol + (ll ? ll.viol : 0)}`, st.ex ? JSON.stringify(st.ex) : ll && ll.ex ? JSON.stringify(ll.ex) : '']);
}
for (const small of ['PB_L', 'PB_C', 'PB_R', null]) {
  const st = check(small, null, 'random', small ? ORDERS.filter((o) => o[0] !== FIRST[small]) : ORDERS);
  rows.push([small ? `${small}(不正解)` : 'ハズレ', 'random', '', `違反 ${st.viol}`, st.ex ? JSON.stringify(st.ex) : '']);
}
for (const small of ['CHERRY', 'SUIKA', 'CHANCE', 'CHERRY_BIG']) {
  for (const how of ['random', 'aim7']) {
    const st = check(small, null, how);
    const left = how === 'aim7' ? check(small, null, how, [[0, 1, 2], [0, 2, 1]]) : null;
    rows.push([small, how, `取得 ${pct(st.hit, st.n)}${left ? `（左から ${pct(left.hit, left.n)}）` : ''}`, `違反 ${st.viol}`, st.ex ? JSON.stringify(st.ex) : '']);
  }
}
for (const bonus of ['BIG', 'REG']) {
  const st = check(null, bonus, 'random');
  rows.push([`${bonus}成立中ハズレ`, 'random', `リーチ目 ${pct(st.rm, st.n - st.bonusHit)}・ボーナス揃い ${pct(st.bonusHit, st.n)}`, `違反 ${st.viol}`, st.ex ? JSON.stringify(st.ex) : '']);
  for (const small of ['REPLAY', 'BELL', 'CHERRY', 'SUIKA']) {
    const s2 = check(small, bonus, 'random');
    rows.push([`${bonus}成立中＋${small}`, 'random', `取得 ${pct(s2.hit, s2.n)}`, `違反 ${s2.viol}`, s2.ex ? JSON.stringify(s2.ex) : '']);
  }
}
for (const [bonus, how] of [['BIG', 'aim7'], ['REG', 'aimB']]) {
  const st = check(null, bonus, how);
  rows.push([`${bonus}成立中`, how, `ボーナス揃い ${pct(st.bonusHit, st.n)}`, `違反 ${st.viol}`, st.ex ? JSON.stringify(st.ex) : '']);
}
// ビタ押し（ART）：狙うリールを第 1 停止で彗星ちょうどに押せば成功（払い出しはベルと同じ枚数。出目は問わない）。
// 成功・失敗とも、ベル以外の役やリーチ目がそろわないか（違反）を見る
for (const reel of [1, 2]) {
  const m = new Machine({ setting: 1, rng: Math.random });
  let n = 0, hit = 0, viol = 0, fn = 0, fviol = 0, fbell = 0, ex = null;
  for (const order of ORDERS.filter((o) => o[0] === reel)) {
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
      const bases = [0, 0, 0];
      const others = order.slice(1);
      bases[others[0]] = a; bases[others[1]] = b;
      for (const tb of [...Array(N).keys()]) {
        bases[reel] = tb;
        const { roles, stops } = play(m, 'BITA', null, order, bases, reel);
        const ok = m.game.bita.success;
        const names = roles.map((r) => r.name);
        // 成功・失敗とも、そろってよいのはベルだけ（失敗のときはなるべく外す）
        const bad = names.filter((x) => x !== 'BELL');
        if (ok) { n++; if (names.includes('BELL')) hit++; if (bad.length) { viol++; ex ??= { order, bases: bases.slice(), stops, bad }; } }
        else { fn++; if (names.includes('BELL')) fbell++; if (bad.length) { fviol++; ex ??= { order, bases: bases.slice(), stops, bad }; } }
      }
    }
  }
  rows.push([`ビタ押し(${reel === 1 ? '中' : '右'})`, 'random', `成功時ベル ${pct(hit, n)}・失敗時ベル ${pct(fbell, fn)}`, `違反 成功${viol}・失敗${fviol}`, ex ? JSON.stringify(ex) : '']);
}
for (const r of rows) console.log(r.join('  '));
