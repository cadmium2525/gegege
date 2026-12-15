/*
 * リール配列（3 本 × 20 コマ）。
 * 配列（STRIPS）の添字は上から下へ増える。リールは下向きに回るので、中段に次に来るのは「いまの添字 - 1」のコマ。
 * 止まった位置 s の窓は 上段 s-1 / 中段 s / 下段 s+1（枠上は s-2、枠下は s+2）。
 * 画面の配列表の番号（いちばん下が 1、いちばん上が 20）は「20 - 添字」。
 */

export const N = 20;
// 上（20 番）から下（1 番）へ
export const STRIPS = [
  'SCLS7PSLPLUSLPCPLBSP', // 左
  'MPLS7CPLSBCPLLUMPLLC', // 中
  'SLPC7SLPLBSLPMCSLPUC', // 右
].map((s) => s.split(''));

// 図柄：7 赤7 / U 青7 / B BAR / L ベル / P リプレイ / S スイカ / C チェリー / M 彗星
export const SYMBOL_NAMES = { 7: '赤7', U: '青7', B: 'BAR', L: 'ベル', P: 'リプレイ', S: 'スイカ', C: 'チェリー', M: '彗星' };
/** ビタ押しで狙う図柄（リールで目立たせる） */
export const isSeven = (k) => k === '7' || k === 'U';

export const mod = (a) => ((a % N) + N) % N;
/** 添字 → 配列表の番号（1〜20、下から数える） */
export const stripNo = (i) => N - i;
export const windowOf = (reel, stop) => [STRIPS[reel][mod(stop - 1)], STRIPS[reel][mod(stop)], STRIPS[reel][mod(stop + 1)]];

/**
 * ビタ押しのずれ：止まった位置 s と、図柄 sym が row（-2 枠上・-1 上段・0 中段・1 下段・2 枠下）に来る位置との差（コマ）。
 * 0 なら成功。正は「早く押した」、負は「遅く押した」（リールは下向きに回るので、早く押すほど添字が大きい）
 */
export function bitaOffset(reel, s, sym, row = 0) {
  let best = null;
  for (let p = 0; p < N; p++) {
    if (STRIPS[reel][mod(p + row)] !== sym) continue;
    let d = mod(s - p);
    if (d > N / 2) d -= N;
    if (best == null || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best ?? 0;
}
