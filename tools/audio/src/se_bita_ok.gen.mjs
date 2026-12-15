/*
 * ビタ押し成功の音（気持ちよさ重視）
 *   node tools/audio/src/se_bita_ok.gen.mjs   → tools/audio/src/se_bita_ok.json（かなでるの効果音 JSON）
 *
 * 何度も聞く音なので、耳に痛い歪み・ブザーは使わず、次の 4 つを重ねる。調は BGM と同じ D メジャー。
 *   1. 当たりの瞬間：澄んだ「キンッ」（倍音のそろったガラスのような打音）＋ 軽い手ごたえ（中低音のトンッ）
 *   2. キュイーン：1 オクターブをなめらかにしゃくり上げる甘い音
 *   3. 上がっていくベルのアルペジオ（レ・ファ#・ラ・レ・ファ#・ラ）。左から右へ流れて広がる
 *   4. 余韻：やわらかい和音の光と、キラキラ（D のペンタトニックの高い粒）。ディレイは BGM の 16 分音符（0.1 秒）
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const nf = (m) => Number((440 * Math.pow(2, (m - 69) / 12)).toFixed(2)); // MIDI → Hz
// 毎回同じ音になるよう、決まった種の乱数
let seed = 20261215;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const r3 = (v) => Number(v.toFixed(3));

const layers = [];

// 1. 当たりの瞬間
layers.push(
  { src: 'noise', filter: { type: 'bp', freq: 6500, q: 0.8 }, amp: { a: 0.0003, d: 0.02 }, gain: -10, width: 0.6 },
  { src: 'modal', freq: nf(98), modes: [[1, 0.5, 1], [2, 0.22, 0.3], [3, 0.1, 0.1], [4.01, 0.05, 0.04]], amp: { a: 0.0005, h: 0.02, d: 0.6 }, gain: -7 },
  { src: 'sine', freq: [[0, 330], [0.05, 165, 'exp']], amp: { a: 0.001, h: 0.01, d: 0.12 }, gain: -7 },
  { src: 'sine', freq: [[0, 110], [0.08, 55, 'exp']], amp: { a: 0.002, h: 0.02, d: 0.16 }, gain: -10 },
);

// 2. キュイーン（レ 587Hz → 1 オクターブ上へ）
layers.push(
  { src: 'sine', voices: 3, detune: 8, width: 0.7, freq: [[0, nf(74)], [0.075, nf(86), 'out']], vibrato: { rate: 6, depth: 0.1 }, amp: { a: 0.002, h: 0.12, d: 0.5 }, gain: -7 },
  { src: 'tri', freq: [[0, nf(86)], [0.075, nf(98), 'out']], amp: { a: 0.002, h: 0.06, d: 0.3 }, gain: -17 },
);

// 3. 上がっていくベル（最後の音は長く）
const ARP = [86, 90, 93, 98, 102, 105];
ARP.forEach((m, k) => {
  const last = k === ARP.length - 1;
  const dur = last ? 1.0 : 0.45;
  layers.push({
    at: r3(0.06 + k * 0.048), src: 'modal', freq: nf(m),
    modes: [[1, dur, 1], [2, dur * 0.45, 0.28], [3.01, dur * 0.2, 0.1], [4.2, dur * 0.08, 0.04]],
    amp: { a: 0.001, h: last ? 0.3 : 0.05, d: dur }, gain: r3(-10.5 + k * 0.5), pan: r3(-0.55 + k * 0.22),
  });
});

// 4. 余韻：あたたかい低めのレ（スマホでも聞こえる 294Hz）と、やわらかい和音の光（レ・ファ#・ラ・レ）
layers.push({ len: 1.3, src: 'sine', voices: 2, detune: 6, width: 0.5, freq: nf(62), amp: [[0, 0], [0.03, 0.8], [0.5, 0.5], [1.3, 0, 'out']], gain: -13 });
[74, 78, 81, 86].forEach((m, k) => {
  layers.push({ at: 0.2, len: 1.2, src: 'tri', voices: 3, detune: 12, width: 0.9, freq: nf(m), lp: 5000, vibrato: { rate: 5, depth: 0.06 },
    amp: [[0, 0], [0.05, 0.8], [0.45, 0.55], [1.2, 0, 'out']], gain: -17 - k });
});
layers.push({ at: 0.2, len: 1.1, src: 'supersaw', voices: 5, detune: 14, width: 1, freq: nf(86),
  filter: { type: 'lp', freq: [[0, 2500], [0.3, 6000, 'exp'], [1.1, 2000, 'exp']], q: 0.8 }, amp: [[0, 0], [0.06, 0.6], [1.1, 0, 'out']], gain: -22 });

// キラキラ：D のペンタトニック（レ・ミ・ファ#・ラ・シ）の高い粒
const PENTA = [0, 2, 4, 7, 9];
for (let k = 0; k < 16; k++) {
  const at = 0.12 + Math.pow(rnd(), 1.4) * 0.9;
  const m = 98 + PENTA[Math.floor(rnd() * PENTA.length)] + (rnd() < 0.4 ? 12 : 0);
  layers.push({ at: r3(at), src: 'modal', freq: nf(m), modes: [[1, 0.3, 1], [2.76, 0.1, 0.15]], amp: { a: 0.001, h: 0.1, d: 0.25 },
    gain: r3(-15 - rnd() * 8 - (at - 0.12) * 10), pan: r3((rnd() - 0.5) * 1.6) });
}
layers.push({ at: 0.1, len: 1.0, src: 'noise', width: 1, hp: 9000, amp: [[0, 0], [0.25, 0.35], [1.0, 0, 'out']], gain: -22 });

const sfx = {
  layers,
  fx: [
    { type: 'chorus', mix: 0.2 },
    { type: 'delay', time: 0.1, feedback: 0.3, mix: 0.12, pingpong: true },
    { type: 'reverb', size: 1.3, decay: 1.5, mix: 0.22, predelay: 0.012 },
  ],
  normalize: -1,
  length: 1.7,
  seed: 3,
};
writeFileSync(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'se_bita_ok.json'), JSON.stringify(sfx, null, 1));
