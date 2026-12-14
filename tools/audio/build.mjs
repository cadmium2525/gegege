#!/usr/bin/env node
/*
 * BGM・効果音を作る。音を鳴らすエンジンは「おとだけ／かなでる」(https://github.com/cadmium2525/mp4mp3) の
 * daw/tools/render.mjs をそのまま使う（ブラウザ版のかなでると同じ音になる）。
 *
 *   git clone https://github.com/cadmium2525/mp4mp3 ../mp4mp3
 *   node tools/audio/build.mjs --tool ../mp4mp3 [名前 ...]
 *
 * ループする BGM は、つなぎ目でリバーブの余韻が切れないように「2 周分を描画して後半の 1 周を切り出す」。
 * 出力：audio/*.mp3 と audio/sounds.json（ファイル名・ループ位置・音量）。ffmpeg が必要。
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const tool = resolve(flag('--tool', process.env.MP4MP3 || join(root, '../mp4mp3')));
const render = join(tool, 'daw/tools/render.mjs');
if (!existsSync(render)) { console.error(`かなでるの render.mjs が見つかりません: ${render}\n--tool で mp4mp3 のフォルダを指定してください`); process.exit(1); }

const src = JSON.parse(readFileSync(join(here, 'sounds.src.json'), 'utf8'));
const only = args.length ? new Set(args) : null;
const outDir = join(root, 'audio');
const tmp = join(here, '.tmp');
mkdirSync(outDir, { recursive: true });
mkdirSync(tmp, { recursive: true });
const manifestPath = join(outDir, 'sounds.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

function run(cmd, a) {
  const r = spawnSync(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); throw new Error(`${cmd} が失敗しました`); }
  return r.stdout;
}

/** 曲を 2 周分にする（clips を 1 周ぶん後ろにずらして複製） */
function doubled(song) {
  const beats = song.bars * (song.sig ? song.sig[0] : 4);
  const s = JSON.parse(JSON.stringify(song));
  s.bars = song.bars * 2;
  s.loop = true;
  s.tail = 0;
  for (const t of s.tracks) {
    t.clips = [...t.clips, ...t.clips.map((c) => ({ ...c, at: (c.at || 0) + beats }))];
    if (t.auto) for (const k of Object.keys(t.auto)) t.auto[k] = [...t.auto[k], ...t.auto[k].map(([b, v]) => [b + beats, v])];
  }
  if (s.chords) s.chords = [...s.chords, ...s.chords.map(([b, c]) => [b + beats, c])];
  if (s.sections) delete s.sections;
  return { song: s, loopSec: (beats * 60) / song.bpm };
}

for (const [name, def] of Object.entries(src)) {
  if (name.startsWith('_') || (only && !only.has(name))) continue;
  const wav = join(tmp, `${name}.wav`);
  const mp3 = join(outDir, `${name}.mp3`);
  const kbps = def.kbps || 128;
  const entry = { file: `${name}.mp3`, gain: def.gain ?? 1 };
  if (def.loop) {
    const song = JSON.parse(readFileSync(join(here, def.src), 'utf8'));
    if (def.master != null) song.master = { ...(song.master || {}), loudness: def.master };
    const { song: two, loopSec } = doubled(song);
    const j = join(tmp, `${name}.json`);
    writeFileSync(j, JSON.stringify(two));
    run('node', [render, j, wav]);
    // 後半の 1 周を切り出す
    run('ffmpeg', ['-v', 'error', '-y', '-ss', String(loopSec), '-t', String(loopSec), '-i', wav, '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, mp3]);
    entry.loop = [0, Number(loopSec.toFixed(6))];
  } else {
    const body = def.sfx || def.song || JSON.parse(readFileSync(join(here, def.src), 'utf8'));
    const j = join(tmp, `${name}.json`);
    writeFileSync(j, JSON.stringify(body));
    run('node', [render, j, wav]);
    run('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, mp3]);
  }
  manifest[name] = entry;
  const dur = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).trim();
  console.log(`${name.padEnd(16)} ${Number(dur).toFixed(2)}s${def.loop ? `  ループ ${entry.loop[1].toFixed(2)}s` : ''}`);
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
rmSync(tmp, { recursive: true, force: true });
console.log(`書き出し: ${manifestPath}`);
