/*
 * ビタ押しチャレンジのロジックの確かめ（node tools/test.mjs）。
 *  - 30 通りのミッションすべてで、正解の位置はちょうど 1 つ・そこで止めれば成功・ほかは失敗
 *  - ずれ（早い・遅い）の向き
 *  - 押し順ミス・途中で終わったゲーム・目標回数でクリア・保存からの復元
 *  - でたらめに押したときの成功率が 1/20 前後
 */
import { N, STRIPS, mod, bitaOffset } from '../js/strip.js';
import { Run, ROWS, MISSION_SYMS, randomMission } from '../js/challenge.js';

let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.error('NG:', msg); } };

// 配列：どのリールにも赤7 と青7 が 1 つずつ
for (let r = 0; r < 3; r++) {
  ok(STRIPS[r].length === N, `リール ${r} のコマ数`);
  for (const s of ['7', 'U']) ok(STRIPS[r].filter((k) => k === s).length === 1, `リール ${r} の ${s} は 1 つ`);
}

// 30 通りのミッション
const fixed = (seq) => { let i = 0; return () => seq[i++ % seq.length]; };
let missions = 0;
for (let reel = 0; reel < 3; reel++) for (const { sym } of MISSION_SYMS) for (const { row } of ROWS) {
  missions++;
  let hits = 0;
  for (let s = 0; s < N; s++) {
    const run = new Run({ target: 1 });
    run.lever();
    run.game.mission = { reel, sym, row };
    run.stop(reel, s);
    const want = STRIPS[reel][mod(s + row)] === sym;
    ok(run.game.success === want, `成否 reel=${reel} sym=${sym} row=${row} s=${s}`);
    if (want) {
      hits++;
      // 1 コマ早く押す＝リールが 1 コマ手前（添字 +1）で止まる → +1（早い）
      ok(bitaOffset(reel, mod(s + 1), sym, row) === 1, '1 コマ早い');
      ok(bitaOffset(reel, mod(s - 1), sym, row) === -1, '1 コマ遅い');
      ok(bitaOffset(reel, mod(s - 3), sym, row) === -3, '3 コマ遅い');
    }
    run.stop((reel + 1) % 3, 0);
    run.stop((reel + 2) % 3, 0);
    const res = run.settle();
    ok(res.success === want && res.cleared === want, `精算 reel=${reel} sym=${sym} row=${row} s=${s}`);
  }
  ok(hits === 1, `正解の位置は 1 つ reel=${reel} sym=${sym} row=${row}（${hits}）`);
}
ok(missions === 30, 'ミッションは 30 通り');

// 押し順ミス
{
  const run = new Run({ target: 3 });
  run.lever();
  const m = (run.game.mission = { reel: 2, sym: '7', row: 0 });
  const right = STRIPS[2].indexOf('7');
  run.stop(0, 0);
  run.stop(2, right); // 正しい位置でも、第 1 停止が違えば失敗
  run.stop(1, 0);
  const res = run.settle();
  ok(!res.success && res.orderMiss && run.miss === 1 && run.ok === 0, '押し順ミス');
  ok(m.reel === 2, 'ミッションはそのまま');
}

// 途中で終わったゲーム（読み込み直し）：成功が決まっていれば成功、決まっていなければ失敗
{
  const run = new Run({ target: 2 });
  run.lever();
  run.game.mission = { reel: 0, sym: 'U', row: 1 };
  const snap = JSON.parse(JSON.stringify(run.snapshot()));
  const again = new Run({ snapshot: snap });
  const res = again.settle();
  ok(!res.success && res.unfinished && again.games === 1 && again.miss === 0, '止める前に終わったら失敗');
  const run2 = new Run({ target: 1 });
  run2.lever();
  run2.game.mission = { reel: 0, sym: 'U', row: 1 };
  run2.stop(0, mod(STRIPS[0].indexOf('U') - 1));
  const again2 = new Run({ snapshot: JSON.parse(JSON.stringify(run2.snapshot())) });
  const res2 = again2.settle();
  ok(res2.success && res2.cleared && again2.finished, '成功のあとに終わったら成功・クリア');
}

// 目標回数でクリア、それ以上はレバーが引けない
{
  const run = new Run({ target: 5 });
  let n = 0;
  while (!run.done && n < 1000) {
    const g = run.lever();
    const { reel, sym, row } = g.mission;
    const s = mod(STRIPS[reel].indexOf(sym) - row);
    run.stop(reel, n % 3 === 0 ? s : mod(s + 2));
    run.stop((reel + 1) % 3, 0);
    run.stop((reel + 2) % 3, 0);
    run.settle();
    n++;
  }
  ok(run.ok === 5 && run.games === 13 && run.finished, `クリアまでのゲーム数 ${run.games}`);
  ok(run.lever() === null, 'クリア後はレバーが引けない');
  ok(run.reel.reduce((a, r) => a + r.n, 0) === 13, 'リールごとの挑戦数');
}

// でたらめに押したときの成功率
{
  let seed = 12345;
  const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const run = new Run({ target: 1e9, rng });
  const counts = {};
  for (let i = 0; i < 60000; i++) {
    const g = run.lever();
    const k = `${g.mission.reel}${g.mission.sym}${g.mission.row}`;
    counts[k] = (counts[k] || 0) + 1;
    run.stop(g.mission.reel, Math.floor(rng() * N));
    run.settle();
  }
  const p = run.ok / run.games;
  ok(Math.abs(p - 1 / N) < 0.004, `でたらめの成功率 ${(p * 100).toFixed(2)}%`);
  ok(Object.keys(counts).length === 30, 'ミッションは 30 通りとも出る');
  console.log(`でたらめに押したときの成功率 ${(p * 100).toFixed(2)}%（理論 ${(100 / N).toFixed(2)}%）`);
}
ok(typeof randomMission() === 'object', 'randomMission');

if (fail) { console.error(`${fail} 件 NG`); process.exit(1); }
console.log('すべて OK');
