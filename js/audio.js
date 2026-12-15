/*
 * 音（Web Audio API）。BGM と効果音は audio/sounds.json に一覧があり、
 * どれも「おとだけ／かなでる」(cadmium2525/mp4mp3) の作曲・効果音エンジンで作った MP3。
 * iPhone は最初のタッチで AudioContext を作らないと鳴らないので unlock() をタッチ時に呼ぶ。
 */
export class Sound {
  constructor() {
    this.ctx = null;
    this.buf = {};
    this.meta = {};
    this.bgmVol = 0.7;
    this.seVol = 0.9;
    this.cur = null; // 再生中の BGM { name, src, gain }
    this.want = null;
    this.loading = null;
  }

  async loadManifest(url = 'audio/sounds.json') {
    try {
      const r = await fetch(url);
      this.meta = await r.json();
    } catch { this.meta = {}; }
  }

  unlock(silentPlay = false) {
    if (silentPlay && navigator.audioSession) { try { navigator.audioSession.type = 'playback'; } catch { /* 非対応 */ } }
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.seBus = this.ctx.createGain();
      this.seBus.gain.value = this.seVol;
      this.seBus.connect(this.master);
      this.bgmBus = this.ctx.createGain();
      this.bgmBus.gain.value = this.bgmVol;
      this.bgmBus.connect(this.master);
      // 無音を 1 回鳴らして iOS の再生を許可させる
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      this.loadAll();
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  async loadAll() {
    if (this.loading) return this.loading;
    const names = Object.keys(this.meta);
    // 効果音を先に、BGM はあとで
    names.sort((a, b) => (a.startsWith('bgm') ? 1 : 0) - (b.startsWith('bgm') ? 1 : 0));
    this.loading = (async () => {
      for (const n of names) {
        try {
          const r = await fetch('audio/' + this.meta[n].file);
          const ab = await r.arrayBuffer();
          const buf = await new Promise((ok, ng) => this.ctx.decodeAudioData(ab, ok, ng));
          this.buf[n] = { buf, lead: leadingSilence(buf) };
          if (this.want && this.want.name === n) this.bgm(n, this.want.opts);
        } catch (e) { console.warn('音の読み込みに失敗', n, e); }
      }
    })();
    return this.loading;
  }

  setVolumes(bgm, se) {
    this.bgmVol = bgm; this.seVol = se;
    if (this.ctx) {
      this.bgmBus.gain.setTargetAtTime(bgm, this.ctx.currentTime, 0.05);
      this.seBus.gain.setTargetAtTime(se, this.ctx.currentTime, 0.05);
    }
  }

  /** BGM を少しのあいだ下げる（大事な効果音を目立たせる）。level は下げたときの倍率、sec は下げている秒数 */
  duck(level = 0.35, sec = 1.5) {
    if (!this.ctx) return;
    const g = this.bgmBus.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(this.bgmVol * level, t + 0.03);
    g.setValueAtTime(this.bgmVol * level, t + sec);
    g.linearRampToValueAtTime(this.bgmVol, t + sec + 0.6);
  }

  /** 効果音。delay は秒 */
  play(name, { vol = 1, delay = 0, rate = 1 } = {}) {
    if (!this.ctx || !this.buf[name]) return null;
    const { buf, lead } = this.buf[name];
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = vol * (this.meta[name]?.gain ?? 1);
    s.connect(g); g.connect(this.seBus);
    s.start(this.ctx.currentTime + Math.max(0, delay), lead);
    return s;
  }

  /** BGM を切り替える（null で止める）。ループ位置は sounds.json の loop [開始秒, 終了秒] */
  bgm(name, opts = {}) {
    if (this.cur && this.cur.name === name) return;
    this.want = name ? { name, opts } : null;
    if (!this.ctx) return;
    const fade = opts.fade ?? 0.4;
    if (this.cur) {
      const { src, gain } = this.cur;
      const t = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + fade);
      try { src.stop(t + fade + 0.05); } catch { /* 停止済み */ }
      this.cur = null;
    }
    if (!name || !this.buf[name]) return;
    const { buf, lead } = this.buf[name];
    const m = this.meta[name] || {};
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (m.loop) {
      src.loop = true;
      src.loopStart = lead + m.loop[0];
      src.loopEnd = Math.min(buf.duration, lead + m.loop[1]);
    }
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(m.gain ?? 1, this.ctx.currentTime + 0.05);
    src.connect(gain); gain.connect(this.bgmBus);
    src.start(this.ctx.currentTime + (opts.delay || 0), lead);
    this.cur = { name, src, gain };
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
}

/** MP3 の先頭に入るエンコーダーの無音（完全な 0）を数える */
function leadingSilence(buf) {
  const d = buf.getChannelData(0);
  const max = Math.min(d.length, 4096);
  let i = 0;
  while (i < max && Math.abs(d[i]) < 1e-6) i++;
  return i >= max ? 0 : i / buf.sampleRate;
}
