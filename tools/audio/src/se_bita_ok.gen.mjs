/*
 * ビタ押し成功の音：ズビビビ → シャ → ギュリュリュリュリューン
 *   node tools/audio/src/se_bita_ok.gen.mjs   → tools/audio/src/se_bita_ok.json（かなでるの効果音 JSON）
 *
 * ズビビビ：低い「ズ」のあとに、半音ずつ上がる「ビ・ビ・ビ」のブザー（パルスの間はすき間をあけて、響きも切る）
 * シャ    ：明るいノイズとシンバルの金属音、きらっとした高音
 * ギュ…  ：一気に 1 オクターブしゃくり上げ、うねり（音程と音量を 12 回/秒で揺らす）ながら上がり、
 *           最後はうねりが消えて 5 度・オクターブ上を重ねた「ーン」で開く
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const T = 0.24; // 「シャ」の位置（ズビビビの終わり）
// ズビビビ：4 つの電気的なパルス（最初の「ズ」が長い）
const ZU = [0, 0.07]; // ズ
const BI = [[0.088, 0.118], [0.136, 0.166], [0.184, 0.214]]; // ビ・ビ・ビ
const gate = (ps, atk = 0.0015, hold = 0.85) => {
  const pts = [[0, 0]];
  for (const [s, e] of ps) pts.push([s, 0], [s + atk, 1], [e - 0.004, hold], [e, 0]);
  return pts;
};
const ALL = [ZU, ...BI];
const ROLL = 12; // リュリュリュの速さ（Hz）
const LONG = 1.75; // ギュリュリュリュリューンの長さ
// 「リュリュリュ」の音量のうねり（ピッチのうねりと同期）。だんだん浅くして「リューン」に
const rollAmp = (() => {
  const pts = [[0, 0], [0.03, 1]];
  const step = 1 / (ROLL * 2);
  // 音程のうねりの山（sin の山＝1/(4・ROLL)）で大きく、谷で小さく
  for (let k = 0, t = 1 / (4 * ROLL); t < LONG - 0.02; k++, t += step) {
    const depth = Math.max(0, 0.5 * (1 - t / 1.05)); // 1 秒かけてうねりが消える
    const env = t < 1.05 ? 1 : Math.max(0, 1 - ((t - 1.05) / (LONG - 1.05)) ** 1.6);
    pts.push([Number(t.toFixed(4)), Number((env * (k % 2 ? 1 - depth : 1)).toFixed(3))]);
  }
  pts.push([LONG, 0]);
  return pts;
})();
const rise = [[0, 300], [0.07, 620, 'exp'], [0.95, 1245, 'in'], [1.2, 1318.5, 'out'], [LONG, 1318.5]];
const sfx = {
  layers: [
    // --- ズビビビ ---
    // ズ：低めで濁った電気のうなり
    { src: 'square', freq: [[0, 95], [0.07, 170, 'exp']], fm: { ratio: 3.01, index: [[0, 7], [0.07, 3]] }, filter: { type: 'bp', freq: [[0, 900], [0.07, 2200, 'exp']], q: 0.8 }, drive: 12, amp: gate([ZU], 0.002, 0.9), gain: -1 },
    // ビ・ビ・ビ：1 回ごとに半音ずつ上がる、とがったブザー
    { src: 'saw', voices: 2, detune: 25, freq: [[0, 440], [0.12, 440, 'hold'], [0.13, 494, 'hold'], [0.178, 494, 'hold'], [0.18, 554]], fm: { ratio: 2.01, index: 4 }, filter: { type: 'bp', freq: 1800, q: 0.9 }, drive: 10, amp: gate(BI), gain: -1, width: 0.5 },
    { src: 'square', freq: [[0, 880], [0.12, 880, 'hold'], [0.13, 988, 'hold'], [0.178, 988, 'hold'], [0.18, 1108]], hp: 2500, amp: gate(BI, 0.001, 0.6), gain: -12 },
    // 全パルスに「ジッ」という粒
    { src: 'noise', filter: { type: 'bp', freq: 4200, q: 1.4 }, amp: gate(ALL, 0.0005, 0.5), gain: -10, width: 0.5 },
    // --- シャ ---
    { at: T, src: 'noise', hp: 3000, amp: { a: 0.0015, h: 0.03, d: 0.45 }, gain: -2, width: 1 },
    { at: T, src: 'noise', filter: { type: 'bp', freq: [[0, 9000], [0.3, 4000, 'exp']], q: 1.5 }, amp: { a: 0.001, d: 0.25 }, gain: -6, width: 1 },
    { at: T, src: 'metal', freq: 560, filter: { type: 'hp', freq: 6500 }, amp: { a: 0.001, d: 0.9 }, gain: -10 },
    { at: T, src: 'sine', freq: [[0, 420], [0.06, 150, 'exp']], amp: { a: 0.001, h: 0.01, d: 0.12 }, drive: 6, gain: -3 },
    { at: T, src: 'sine', freq: 4186, amp: { a: 0.002, d: 0.35 }, gain: -17, pan: -0.4 },
    { at: T + 0.03, src: 'sine', freq: 5274, amp: { a: 0.002, d: 0.3 }, gain: -18, pan: 0.4 },
    // --- ギュリュリュリュリューン ---
    { at: T + 0.045, len: LONG, src: 'supersaw', voices: 7, detune: 22, width: 1, freq: rise, wobble: { rate: ROLL, depth: 2.5, decay: 0.6 },
      filter: { type: 'lp', freq: [[0, 900], [0.1, 4200, 'exp'], [1.0, 6500], [LONG, 2200, 'exp']], q: 2.2 }, amp: rollAmp, gain: -6,
      pan: [[0, -0.35], [0.4, 0.35], [0.8, -0.25], [1.2, 0.15], [LONG, 0]] },
    { at: T + 0.045, len: LONG, src: 'square', freq: rise.map(([t, f, s]) => [t, f / 2, s].filter((v) => v != null)), wobble: { rate: ROLL, depth: 2.5, decay: 0.6 }, lp: 2400, amp: rollAmp, gain: -11 },
    { at: T + 0.045, len: LONG, src: 'sine', freq: rise, wobble: { rate: ROLL, depth: 2.5, decay: 0.6 }, amp: rollAmp, gain: -5 },
    // 最後の「ーン」に 5 度と 1 オクターブ上を重ねて開く
    { at: T + 0.985, len: LONG - 0.94, src: 'tri', voices: 3, detune: 10, width: 0.8, freq: 1975.5, vibrato: { rate: 6, depth: 0.12 }, amp: [[0, 0], [0.12, 0.8], [0.3, 0.7], [LONG - 0.94, 0]], gain: -12 },
    { at: T + 0.985, len: LONG - 0.94, src: 'sine', freq: 2637, vibrato: { rate: 6, depth: 0.1 }, amp: [[0, 0], [0.15, 0.6], [LONG - 0.94, 0]], gain: -16 },
  ],
  fx: [
    { type: 'chorus', mix: 0.3 },
    { type: 'delay', time: 0.105, feedback: 0.25, mix: [[0, 0], [0.23, 0], [0.3, 0.14]], pingpong: true },
    { type: 'reverb', size: 1.2, decay: 1.4, mix: [[0, 0.05], [0.23, 0.05], [0.3, 0.22]], predelay: 0.01 },
  ],
  normalize: -1,
  length: 2.6,
  seed: 7,
};
writeFileSync(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'se_bita_ok.json'), JSON.stringify(sfx, null, 1));
