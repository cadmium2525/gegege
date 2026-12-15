/*
 * グローバルランキング。Firebase（Firestore と匿名ログイン）を REST API で直接使う（SDK は読み込まない）。
 *
 *  - boards/{目標_速さ}/entries/{uid} に 1 人 1 件、その人のいちばんよい記録を置く（ルール：firebase/firestore.rules）
 *  - 並び：ゲーム数の少ない順 → 同じならタイムの短い順 → それも同じなら先に登録した順
 *    score = g × 10^9 + t（ms）の 1 つの数で並べる（Firestore に複合インデックスを作らなくてよいように）
 *  - 見るだけならログインしない。記録を送るときに匿名アカウントを作り、更新用のトークンを端末に保存する
 *  - 自動停止を使ったチャレンジ・タイムを計っていないチャレンジは送らない（app.js で判断）
 */
import { FIREBASE } from './ranking-config.js';
import { TARGETS, SPEEDS } from './challenge.js';

const cfg = { ...FIREBASE, ...(globalThis.COMET_FIREBASE || {}) }; // テストではエミュレーターに向ける
export const enabled = !!(cfg.apiKey && cfg.projectId);
const emu = cfg.emulator ? `http://${cfg.emulator}` : null;
const AUTH = emu ? `${emu}:9099/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
const TOKEN = emu ? `${emu}:9099/securetoken.googleapis.com/v1/token` : 'https://securetoken.googleapis.com/v1/token';
const DB = `projects/${cfg.projectId}/databases/(default)/documents`;
const FS = `${emu ? `${emu}:8080` : 'https://firestore.googleapis.com'}/v1/${DB}`;

export const LIMIT = 50; // 上位を何人まで出すか
export const NAME_MAX = 12;
export const boardKey = (target, rpm) => `${target}_${rpm}`;
export const BOARDS = TARGETS.flatMap((n) => SPEEDS.map((p) => boardKey(n, p.rpm)));
export const scoreOf = (g, t) => g * 1e9 + t;

/** 名前を整える：空白をまとめて前後を落とし、1〜12 文字。制御文字と < > は使えない（だめなら null） */
export function cleanName(s) {
  const n = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!n || [...n].length > NAME_MAX || /[\u0000-\u001f<>]/.test(n)) return null;
  return n;
}

/** 同じ score なら先に登録した順 */
export const cmpEntry = (a, b) => a.score - b.score || a.at - b.at || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);

async function call(url, opt = {}, tok = null) {
  const headers = { 'Content-Type': 'application/json', ...(opt.headers || {}) };
  if (tok) headers.Authorization = `Bearer ${tok}`;
  let r;
  try { r = await fetch(url, { ...opt, headers }); } catch (e) { throw Object.assign(new Error('通信できませんでした'), { code: 'offline' }); }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const e = (Array.isArray(j) ? j[0] : j)?.error;
    throw Object.assign(new Error(e?.message || `HTTP ${r.status}`), { status: r.status, code: e?.status || e?.message });
  }
  return j;
}

const str = (s) => ({ stringValue: s });
const int = (n) => ({ integerValue: String(n) });
function decode(doc) {
  const f = doc.fields || {};
  const v = (k) => {
    const x = f[k];
    if (!x) return null;
    if ('integerValue' in x) return Number(x.integerValue);
    if ('timestampValue' in x) return Date.parse(x.timestampValue);
    if ('stringValue' in x) return x.stringValue;
    if ('doubleValue' in x) return x.doubleValue;
    return null;
  };
  return { uid: doc.name.split('/').pop(), name: v('name'), g: v('g'), t: v('t'), score: v('score'), at: v('at') };
}
const scoreFilter = (op, score) => ({ fieldFilter: { field: { fieldPath: 'score' }, op, value: int(score) } });

export class Global {
  /** store：store.js の Store（data.player に名前・uid・更新用トークンを持つ） */
  constructor(store) {
    this.store = store;
    this.P = (store.data.player ||= { name: '', uid: null, refresh: null, pending: false });
    this.P.boards ||= []; // 自分の記録が載っているボード（名前を変えるときに使う）
    this.tok = null;
    this.exp = 0;
    this.cache = new Map();
  }

  get name() { return this.P.name; }
  get uid() { return this.P.uid; }

  /** 匿名ログインのトークン（なければアカウントを作る。1 時間で切れるので更新する） */
  async token() {
    if (this.tok && Date.now() < this.exp - 60000) return this.tok;
    let j = null;
    if (this.P.refresh) {
      try {
        const d = await call(`${TOKEN}?key=${cfg.apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(this.P.refresh)}`,
        });
        j = { idToken: d.id_token, refreshToken: d.refresh_token, localId: d.user_id, expiresIn: d.expires_in };
      } catch (e) {
        if (!(e.status >= 400 && e.status < 500)) throw e; // 通信の失敗はそのまま。トークンが無効になったときだけ作りなおす
      }
    }
    if (!j) j = await call(`${AUTH}/accounts:signUp?key=${cfg.apiKey}`, { method: 'POST', body: JSON.stringify({ returnSecureToken: true }) });
    this.P.uid = j.localId;
    this.P.refresh = j.refreshToken;
    this.store.save(true);
    this.tok = j.idToken;
    this.exp = Date.now() + Number(j.expiresIn || 3600) * 1000;
    return this.tok;
  }

  /** 自分の記録（なければ null） */
  async mine(board) {
    if (!this.P.uid) return null;
    try { return decode(await call(`${FS}/boards/${board}/entries/${this.P.uid}`)); } catch (e) { if (e.status === 404) return null; throw e; }
  }

  async query(board, q) {
    const r = await call(`${FS}/boards/${board}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'entries' }], ...q } }) });
    return r.filter((x) => x.document).map((x) => decode(x.document));
  }

  async count(board, where = null) {
    const structuredQuery = { from: [{ collectionId: 'entries' }], ...(where ? { where } : {}) };
    const r = await call(`${FS}/boards/${board}:runAggregationQuery`, {
      method: 'POST',
      body: JSON.stringify({ structuredAggregationQuery: { structuredQuery, aggregations: [{ alias: 'n', count: {} }] } }),
    });
    return Number(r[0]?.result?.aggregateFields?.n?.integerValue || 0);
  }

  /** 自分の順位（ゲーム数・タイムが同じ人は、先に登録した人が上） */
  async rankOf(board, me) {
    const less = await this.count(board, scoreFilter('LESS_THAN', me.score));
    const same = await this.query(board, { where: scoreFilter('EQUAL', me.score) });
    return less + same.filter((e) => cmpEntry(e, me) < 0).length + 1;
  }

  /** ランキング：{ top（上位）, total（登録した人数）, mine（自分の記録）, rank（自分の順位） } */
  async board(board, { fresh = false, limit = LIMIT } = {}) {
    const c = this.cache.get(board);
    if (!fresh && c && Date.now() - c.at < 30000) return c.data;
    const [top, total, mine] = await Promise.all([
      this.query(board, { orderBy: [{ field: { fieldPath: 'score' }, direction: 'ASCENDING' }], limit }),
      this.count(board),
      this.mine(board),
    ]);
    top.sort(cmpEntry);
    let rank = null;
    if (mine) {
      const i = top.findIndex((e) => e.uid === mine.uid);
      // 上位に入っていて、同点の人が上位の外にいない（全員取れた、または最後の人より上）なら、その位置が順位
      const sure = top.length < limit || top[top.length - 1].score > mine.score;
      rank = i >= 0 && sure ? i + 1 : await this.rankOf(board, mine);
    }
    const data = { top, total, mine, rank };
    this.cache.set(board, { at: Date.now(), data });
    return data;
  }

  /**
   * 記録を送る。いまの記録よりよいときだけ書きかわる（ルールでもそう決めてある）。
   * 返り値：{ updated（書きかわった）, same（この記録がもう載っていた）, prev（前の記録）, mine（いまの記録）, rank, total }
   */
  async submit(board, g, t) {
    if (!enabled || !this.P.name) return null;
    t = Math.floor(t);
    const tok = await this.token();
    const prev = await this.mine(board);
    const score = scoreOf(g, t);
    let updated = false;
    if (!prev || score < prev.score) {
      const fields = { name: str(this.P.name), g: int(g), t: int(t), score: int(score) };
      try {
        await call(`${FS}:commit`, {
          method: 'POST',
          body: JSON.stringify({ writes: [{ update: { name: `${DB}/boards/${board}/entries/${this.P.uid}`, fields }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }] }),
        }, tok);
        updated = true;
      } catch (e) {
        if (e.status !== 403) throw e; // 403：ほかの端末でもっとよい記録が入っていた、など
      }
    } else if (prev.name !== this.P.name) await this.rename1(board, tok).catch(() => {});
    this.cache.delete(board);
    const d = await this.board(board, { fresh: true });
    if (d.mine && !this.P.boards.includes(board)) { this.P.boards.push(board); this.store.save(true); }
    return { updated, same: !updated && !!d.mine && d.mine.score === score, prev, mine: d.mine, rank: d.rank, total: d.total };
  }

  rename1(board, tok) {
    return call(`${FS}:commit`, {
      method: 'POST',
      body: JSON.stringify({ writes: [{ update: { name: `${DB}/boards/${board}/entries/${this.P.uid}`, fields: { name: str(this.P.name) } }, updateMask: { fieldPaths: ['name'] }, currentDocument: { exists: true } }] }),
    }, tok);
  }

  /** 名前を決める・変える（もう載っている記録の名前も変える） */
  async setName(name) {
    const n = cleanName(name);
    if (!n) throw Object.assign(new Error('名前は 1〜12 文字で（< > は使えません）'), { code: 'name' });
    const old = this.P.name;
    this.P.name = n;
    this.store.save(true);
    if (!enabled || !old || old === n || !this.P.uid) return n;
    const tok = await this.token();
    await Promise.all(this.P.boards.map((b) => this.rename1(b, tok).catch(() => {})));
    this.cache.clear();
    return n;
  }

  /**
   * 端末にある自己ベストのうち、サーバーよりよいものをまとめて送る（はじめて名前を決めたとき・送りそびれたとき）。
   * bestOf(board) → { g, t } または null
   */
  async syncAll(bestOf) {
    if (!enabled || !this.P.name) return;
    this.P.pending = true;
    this.store.save(true);
    for (const b of BOARDS) {
      const e = bestOf(b);
      if (e) await this.submit(b, e.g, e.t);
    }
    this.P.pending = false;
    this.store.save(true);
  }
}
