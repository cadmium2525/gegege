/*
 * ビタ押しチャレンジのロジックの確かめ（node tools/test.mjs）。
 *  - 30 通りのミッションすべてで、正解の位置はちょうど 1 つ・そこで止めれば成功・ほかは失敗
 *  - ずれ（早い・遅い）の向き
 *  - 押し順ミス・途中で終わったゲーム・目標回数でクリア・保存からの復元
 *  - でたらめに押したときの成功率が 1/20 前後
 *  - タイム（RTA）：最初のレバーで動き出し、最後の成功の瞬間に止まる。止めている間は進まない。保存と復元
 */
import { N, STRIPS, mod, bitaOffset } from '../js/strip.js';
import { Run, ROWS, MISSION_SYMS, randomMission, fmtTime } from '../js/challenge.js';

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

// タイム（RTA）
{
  const hit = (run, t, success = true) => {
    const { reel, sym, row } = run.game.mission;
    const s = mod(STRIPS[reel].indexOf(sym) - row);
    run.stop(reel, success ? s : mod(s + 1), t);
    run.stop((reel + 1) % 3, 0, t + 100);
    run.stop((reel + 2) % 3, 0, t + 200);
    return run.settle(t + 300);
  };
  const run = new Run({ target: 2 });
  ok(run.timeAt(5000) === 0 && !run.running, 'レバーを引くまで時計は止まっている');
  run.lever(1000);
  ok(run.running && run.timeAt(1500) === 500, '最初のレバーで動き出す');
  hit(run, 2000, false);
  run.lever(3000);
  ok(run.timeAt(3000) === 2000, 'ゲームの間も進む');
  hit(run, 4000); // 1 回目の成功（まだ止まらない）
  ok(run.running && run.ok === 1, '途中の成功では止まらない');
  run.pause(5000); // アプリを離れた
  ok(run.timeAt(9000) === 4000 && !run.running, '止めている間は進まない');
  // 保存して読み込み直す
  const again = new Run({ snapshot: JSON.parse(JSON.stringify(run.snapshot(9000))) });
  ok(again.timed && !again.running && again.timeAt(20000) === 4000, '保存と復元（読み込み直したら止まったまま）');
  again.lever(20000); // 次のレバーで再開
  ok(again.timeAt(20500) === 4500, 'レバーで再開');
  const { reel, sym, row } = again.game.mission;
  again.stop(reel, mod(STRIPS[reel].indexOf(sym) - row), 21234.5); // 最後の成功：この瞬間に止まる
  ok(again.time === 5234.5 && !again.running, `最後の成功の瞬間にタイムが決まる（${again.time}）`);
  again.resume(22000); // 戻ってきても動かない
  ok(again.timeAt(30000) === 5234.5, 'クリア後は動かない');
  again.stop((reel + 1) % 3, 0, 22000);
  again.stop((reel + 2) % 3, 0, 23000);
  const res = again.settle(24000);
  ok(res.cleared && res.time === 5234.5 && again.time === 5234.5, '精算してもタイムは変わらない');
  // 保存のときに、動いている時計の分も入る
  const r2 = new Run({ target: 3 });
  r2.lever(100);
  const snap = r2.snapshot(2600);
  ok(snap.elapsed === 2500 && r2.running, 'snapshot(t) は動いている分も保存（時計は止めない）');
  // 最後の成功が決まったあとで読み込み直した
  const r3 = new Run({ target: 1 });
  r3.lever(0);
  const m3 = r3.game.mission;
  r3.stop(m3.reel, mod(STRIPS[m3.reel].indexOf(m3.sym) - m3.row), 777);
  const r3b = new Run({ snapshot: JSON.parse(JSON.stringify(r3.snapshot(5000))) });
  const res3 = r3b.settle();
  ok(res3.cleared && r3b.time === 777, '最後の成功のあとに読み込み直してもタイムは残る');
  // タイムを計っていなかったころのチャレンジ（elapsed が保存にない）
  const old = run.snapshot();
  delete old.elapsed; delete old.timed; delete old.time;
  const r4 = new Run({ snapshot: JSON.parse(JSON.stringify(old)) });
  r4.lever(0);
  ok(!r4.timed && r4.timeAt(1000) === null && r4.snapshot(1000).timed === false, '計っていなかったチャレンジはタイムなし');
  const r5 = new Run({ snapshot: { ...JSON.parse(JSON.stringify(old)), games: 0, ok: 0, game: null } });
  ok(r5.timed, 'まだ 1 ゲームもしていなければ計る');
  // 文字
  const cases = [[0, 2, '0:00.00'], [83456, 2, '1:23.45'], [59999, 1, '0:59.9'], [3723450, 2, '1:02:03.45'], [61000, 0, '1:01'], [0.29, 2, '0:00.00'], [1009.99, 2, '0:01.00']];
  for (const [ms, d, want] of cases) ok(fmtTime(ms, d) === want, `fmtTime(${ms}, ${d}) = ${fmtTime(ms, d)}（${want}）`);
}

if (fail) { console.error(`${fail} 件 NG`); process.exit(1); }
console.log('すべて OK');
