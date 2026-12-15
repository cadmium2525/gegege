/*
 * グローバルランキングの確かめ（Firebase エミュレーターで動かす。本物の Firebase には触らない）
 *   cd firebase && npx firebase emulators:exec --only auth,firestore --project demo-comet "node ../tools/ranking-test.mjs"
 *  - 並び（ゲーム数 → タイム → 登録した順）と自分の順位
 *  - よい記録だけ書きかわる・名前の変更
 *  - ルール：ほかの人の欄・ありえない値・削除・サーバー時刻でない時刻などは書けない
 */
globalThis.COMET_FIREBASE = { apiKey: 'demo-key', projectId: 'demo-comet', emulator: '127.0.0.1' };
const { Global, cleanName, scoreOf } = await import('../js/ranking.js');

const P = 'demo-comet';
const FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('NG:', m); } else console.log('ok:', m); };

await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${P}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${P}/accounts`, { method: 'DELETE' });

const mk = (name) => { const store = { data: {}, save() {} }; const g = new Global(store); g.P.name = name; return g; };
const A = mk('あかね'), B = mk('ぶんた'), C = mk('ちひろ');
const BD = '10_80';

let r = await A.submit(BD, 31, 83456.7);
ok(r.updated && r.rank === 1 && r.total === 1 && r.mine.t === 83456 && r.mine.score === scoreOf(31, 83456), 'はじめての登録');
r = await A.submit(BD, 31, 83456);
ok(!r.updated && r.same, '同じ記録をもう一度送ると「もう載っている」');
r = await A.submit(BD, 40, 50000);
ok(!r.updated && r.mine.g === 31, 'ゲーム数が多い記録では書きかわらない');
r = await A.submit(BD, 31, 90000);
ok(!r.updated && r.mine.t === 83456, '同じゲーム数でタイムが遅いと書きかわらない');
r = await A.submit(BD, 31, 80000);
ok(r.updated && r.mine.t === 80000, '同じゲーム数でタイムが速いと書きかわる');
await new Promise((s) => setTimeout(s, 30));
r = await B.submit(BD, 31, 80000);
ok(r.updated && r.rank === 2, `ゲーム数もタイムも同じなら、あとから登録したほうが下（${r.rank}位）`);
r = await C.submit(BD, 30, 99999);
ok(r.rank === 1, 'ゲーム数が少なければタイムが遅くても上');
let d = await A.board(BD, { fresh: true });
ok(d.top.map((e) => e.name).join() === 'ちひろ,あかね,ぶんた' && d.rank === 2 && d.total === 3, `並び ${d.top.map((e) => `${e.name}${e.g}G${e.t}`).join(' ')}`);
// 上位を 1 人しか取らないときも、順位は数えて出す
d = await B.board(BD, { fresh: true, limit: 1 });
ok(d.rank === 3 && d.top.length === 1, `上位の外にいても順位が出る（${d.rank}位）`);
d = await A.board(BD, { fresh: true, limit: 2 });
ok(d.rank === 2, `上位のいちばん下で同点がいるときも正しい（${d.rank}位）`);
// 名前の変更
await A.setName('あかね改');
d = await B.board(BD, { fresh: true });
ok(d.top[1].name === 'あかね改' && d.top[1].t === 80000, '名前の変更（記録はそのまま）');
// 別のボード
r = await A.submit('50_50', 120, 600000);
ok(r.updated && r.rank === 1, '別のボード');
// まとめて送る
const D = mk('でんでん');
await D.syncAll((b) => (b === '20_65' ? { g: 44, t: 123456 } : b === BD ? { g: 29, t: 200000 } : null));
ok((await D.board('20_65', { fresh: true })).rank === 1 && (await D.board(BD, { fresh: true })).rank === 1, 'まとめて送る');
ok(cleanName('  a  b ') === 'a b' && cleanName('') === null && cleanName('1234567890123') === null && cleanName('<b>') === null && cleanName('あいうえおかきくけこさし') === 'あいうえおかきくけこさし', 'cleanName');

// ---- ルールを直接たたく ----
const tok = await A.token();
const uid = A.uid;
const doc = (b, u) => `projects/${P}/databases/(default)/documents/boards/${b}/entries/${u}`;
const write = async (b, u, f, { t = tok, server = true, mask = null } = {}) => {
  const fields = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'string' ? { stringValue: v } : v]));
  const w = { update: { name: doc(b, u), fields } };
  if (server) w.updateTransforms = [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }];
  if (mask) w.updateMask = { fieldPaths: mask };
  const res = await fetch(`${FS}:commit`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ writes: [w] }) });
  return res.status;
};
const good = (g, tm, name = 'あかね改') => ({ name, g, t: tm, score: scoreOf(g, tm) });
ok((await write('20_50', uid, good(25, 70000), { t: null })) === 403, 'ログインしていないと書けない');
ok((await write('20_50', B.uid, good(25, 70000))) === 403, 'ほかの人の欄には書けない');
ok((await write('20_50', uid, good(19, 70000))) === 403, '目標より少ないゲーム数は書けない');
ok((await write('20_50', uid, { ...good(25, 70000), score: 1 })) === 403, 'score がゲーム数・タイムと合わないと書けない');
ok((await write('20_50', uid, good(25, 7000))) === 403, '1 ゲーム 0.3 秒より速いタイムは書けない');
ok((await write('20_99', uid, good(25, 70000))) === 403, 'ないボードには書けない');
ok((await write('20_50', uid, { ...good(25, 70000), cheat: 'x' })) === 403, 'よけいな項目は書けない');
ok((await write('20_50', uid, good(25, 70000, '1234567890123'))) === 403, '13 文字の名前は書けない');
ok((await write('20_50', uid, good(25, 70000, '<script>'))) === 403, '< > の入った名前は書けない');
ok((await write('20_50', uid, { ...good(25, 70000), at: { timestampValue: '2020-01-01T00:00:00Z' } }, { server: false })) === 403, '登録の時刻はサーバーの時計だけ');
ok((await write('20_50', uid, { ...good(25, 70000), g: { doubleValue: 25.5 }, score: { doubleValue: 25.5e9 + 70000 } })) === 403, 'ゲーム数は整数だけ');
ok((await write('20_50', uid, good(25, 70000, 'あいうえおかきくけこさし'))) === 200, '日本語 12 文字の名前は書ける');
ok((await write('20_50', uid, good(26, 60000))) === 403, '悪い記録での上書きはできない');
ok((await write('20_50', uid, good(25, 70000))) === 403, '同じ記録で登録の時刻だけ新しくすることはできない');
ok((await write('20_50', uid, { name: 'べつの名前' }, { server: false, mask: ['name'] })) === 200, '名前だけの変更はできる');
ok((await write('20_50', uid, { name: 'x', g: 20, score: scoreOf(20, 70000) }, { server: false, mask: ['name', 'g', 'score'] })) === 403, '名前の変更にまぎれて記録を変えることはできない');
const del = await fetch(`${FS}/boards/20_50/entries/${uid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tok}` } });
ok(del.status === 403, '消せない');
const read = await fetch(`${FS}/boards/20_50/entries/${uid}`);
ok(read.status === 200, 'だれでも読める');
// トークンの更新（期限切れのつもりで）
A.tok = null;
const t2 = await A.token();
ok(t2 && A.uid === uid, 'トークンを更新しても同じ人');

if (fail) { console.error(`${fail} 件 NG`); process.exit(1); }
console.log('ランキング：すべて OK');
