'use strict';
/*
 * Fenêtre de sortie Point Vidéo.
 * Trois moteurs de lecture :
 *  - HtmlPlayer  : vidéo/son lus par Chromium (H.264, VP9, AAC…) — décodage matériel, très léger
 *  - FfPlayer    : ProRes, DNxHD, HEVC… décodés en direct par ffmpeg, affichés en WebGL,
 *                  son via Web Audio (l'audio sert d'horloge maître pour la synchro image)
 *  - ImagePlayer : images fixes
 * Les calques permettent fondus enchaînés et préchargement du cue suivant.
 */
const { spawn } = require('child_process');
const os = require('os');
// Priorité processeur : le décodage à l'antenne passe avant le préchargement et la régie
const PRIO = (os.constants && os.constants.priority) || {};
const setPrio = (p, high) => { try { os.setPriority(p.pid, high ? PRIO.PRIORITY_ABOVE_NORMAL : PRIO.PRIORITY_BELOW_NORMAL); } catch {} };

const params = new URLSearchParams(location.search);
const OUT_ID = params.get('id') || 'o1';
let OUT_NAME = params.get('name') || T('Sortie');
const FFMPEG = params.get('ff') || '';

const stage = document.getElementById('stage');
const layers = [];
let master = 1;
let sinkId = '';
let zTop = 1;
let tokenSeq = 0;

const clamp01 = x => Math.max(0, Math.min(1, x));
const clampVol = x => Math.max(0, Math.min(2, x));   // volume d'un cue : jusqu'à 200 % avec Web Audio
const errOnce = new Set();
const toControl = msg => api.toControl({ ...msg, out: OUT_ID });
// Contexte WebGL perdu (pilote graphique réinitialisé, mise en veille…) : la sortie est recréée et reprend la lecture
let gpuLost = false;
window.addEventListener('webglcontextlost', e => { e.preventDefault(); if (gpuLost) return; gpuLost = true; setTimeout(() => api.gpuLost && api.gpuLost(), 300); }, true);

/* ====================================================================== */
/*  Audio Web Audio (moteur ffmpeg)                                        */
/* ====================================================================== */
const WORKLET_SRC = `
class Feed extends AudioWorkletProcessor {
  constructor() {
    super();
    this.q = []; this.off = 0; this.playing = false; this.consumed = 0; this.gen = 0; this.last = 0;
    this.port.onmessage = e => {
      const m = e.data;
      if (m.chunk) { if (m.gen === this.gen) this.q.push(new Float32Array(m.chunk)); }
      else if (m.cmd === 'play') this.playing = true;
      else if (m.cmd === 'pause') this.playing = false;
      else if (m.cmd === 'end') { this.dead = true; this.q = []; }
      else if (m.cmd === 'reset') { this.q = []; this.off = 0; this.consumed = 0; this.gen = m.gen; }
    };
  }
  process(_in, outputs) {
    if (this.dead) return false;   // cue terminé : le moteur audio libère ce lecteur
    const L = outputs[0][0], R = outputs[0][1] || L, n = L.length;
    let i = 0;
    if (this.playing) {
      while (i < n && this.q.length) {
        const b = this.q[0];
        while (i < n && this.off < b.length) { L[i] = b[this.off]; R[i] = b[this.off + 1]; this.off += 2; i++; }
        if (this.off >= b.length) { this.q.shift(); this.off = 0; }
      }
      this.consumed += i;
    }
    for (let k = i; k < n; k++) { L[k] = 0; R[k] = 0; }
    const starved = this.playing && i < n;
    if (currentTime - this.last > 0.02 || starved) {
      this.last = currentTime;
      this.port.postMessage({ consumed: this.consumed, t: currentTime, starved, gen: this.gen });
    }
    return true;
  }
}
registerProcessor('feed', Feed);`;

let actx = null;
let workletReady = null;
function audioCtx() {
  if (!actx) {
    actx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    if (sinkId && actx.setSinkId) actx.setSinkId(sinkId).catch(() => {});
    const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
    workletReady = actx.audioWorklet.addModule(url);
    // Carte son débranchée, mise en veille… : le moteur audio est relancé dès que possible
    actx.onstatechange = () => { if (actx.state !== 'running' && actx.state !== 'closed') setTimeout(() => actx.resume().catch(() => {}), 200); };
  }
  if (actx.state !== 'running') actx.resume().catch(() => {});
  return actx;
}

/* ---------- Bus audio de la sortie + mesure des niveaux (vumètres) ---------- */
let busNode = null, anL = null, anR = null;
const lvlBuf = new Float32Array(1024);
function bus() {
  const ctx = audioCtx();
  if (!busNode) {
    busNode = ctx.createGain();
    busNode.channelCount = 2; busNode.channelCountMode = 'explicit'; busNode.channelInterpretation = 'speakers';
    const sp = ctx.createChannelSplitter(2);
    busNode.connect(sp);
    anL = ctx.createAnalyser(); anR = ctx.createAnalyser();
    anL.fftSize = anR.fftSize = 1024;
    sp.connect(anL, 0); sp.connect(anR, 1);
    buildRouter();
  }
  return busNode;
}

/* ---------- Routage vers les sorties de la carte son (stéréo ou mono, n'importe quel canal) ---------- */
let route = { mode: 'stereo', ch: 0 };
let router = null;
function buildRouter() {
  const ctx = actx;
  if (!ctx) return;
  const dest = ctx.destination;
  const max = Math.max(2, Math.min(32, dest.maxChannelCount || 2));
  toControl({ type: 'audio-info', channels: dest.maxChannelCount || 2 });
  if (!busNode) return;
  try { busNode.disconnect(dest); } catch {}
  if (router) { for (const n of Object.values(router)) { try { n.disconnect(); } catch {} } router = null; }
  if (route.mode === 'stereo' && route.ch === 0) {
    dest.channelCount = 2; dest.channelCountMode = 'explicit'; dest.channelInterpretation = 'speakers';
    busNode.connect(dest);
    return;
  }
  dest.channelCount = max; dest.channelCountMode = 'explicit'; dest.channelInterpretation = 'discrete';
  const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(max);
  busNode.connect(split);
  router = { split, merge };
  if (route.mode === 'mono') {
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    split.connect(mix, 0); split.connect(mix, 1);
    mix.connect(merge, 0, Math.min(route.ch, max - 1));
    router.mix = mix;
  } else {
    const a = Math.min(route.ch, max - 2);
    split.connect(merge, 0, a); split.connect(merge, 1, a + 1);
  }
  merge.connect(dest);
}
function levels() {
  if (!anL) return null;
  const peak = a => {
    a.getFloatTimeDomainData(lvlBuf);
    let m = 0;
    for (let i = 0; i < lvlBuf.length; i++) { const x = Math.abs(lvlBuf[i]); if (x > m) m = x; }
    return m > 0 ? Math.max(-90, Math.round(20 * Math.log10(m) * 10) / 10) : -90;
  };
  return [peak(anL), peak(anR)];
}

/* ====================================================================== */
/*  Effets audio : égaliseur 4 bandes + compresseur                        */
/* ====================================================================== */
const fxActive = c => !!(c && c.fx && ((c.fx.eq && c.fx.eq.on) || (c.fx.comp && c.fx.comp.on)));

function makeFx(ctx, fx) {
  const bands = [0, 1, 2, 3].map(() => ctx.createBiquadFilter());
  const comp = ctx.createDynamicsCompressor();
  comp.knee.value = 4; comp.attack.value = 0.005; comp.release.value = 0.18;
  const trim = ctx.createGain();   // annule le gain de compensation automatique du compresseur Web Audio
  bands[0].connect(bands[1]).connect(bands[2]).connect(bands[3]).connect(comp).connect(trim);
  const chain = { input: bands[0], output: trim, bands, comp, trim };
  applyFx(chain, fx);
  return chain;
}

function applyFx(chain, fx) {
  const t = actx.currentTime;
  const eq = (fx && fx.eq) || {}, cp = (fx && fx.comp) || {};
  (eq.bands || []).slice(0, 4).forEach((b, i) => {
    const f = chain.bands[i];
    f.type = b.type || 'peaking';
    f.frequency.setTargetAtTime(Math.max(20, Math.min(20000, +b.f || 1000)), t, 0.02);
    f.gain.setTargetAtTime(eq.on ? Math.max(-24, Math.min(24, +b.g || 0)) : 0, t, 0.02);
    f.Q.setTargetAtTime(Math.max(0.1, Math.min(18, +b.q || 1)), t, 0.02);
  });
  const on = !!cp.on;
  const T = on ? Math.max(-60, Math.min(0, Number.isFinite(+cp.threshold) ? +cp.threshold : -24)) : 0;
  const R = on ? Math.max(1, Math.min(20, +cp.ratio || 8)) : 1;
  chain.comp.threshold.setTargetAtTime(T, t, 0.02);
  chain.comp.ratio.setTargetAtTime(R, t, 0.02);
  // Gain de compensation automatique de Chrome ≈ -0,6 × T × (1 - 1/R) dB : on le retire pour garder le niveau
  const makeupDb = -0.6 * T * (1 - 1 / R);
  chain.trim.gain.setTargetAtTime(Math.pow(10, -makeupDb / 20), t, 0.02);
}

/* ====================================================================== */
/*  WebGL : YUV(A) 4:2:0 -> RGB(A)                                         */
/* ====================================================================== */
const VS = `attribute vec2 p; varying vec2 uv;
void main(){ uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `precision highp float; varying vec2 uv;
uniform sampler2D ty, tu, tv, ta; uniform float hasA; uniform mat3 m;
void main(){
  vec3 yuv = vec3(texture2D(ty, uv).r - 0.0627451, texture2D(tu, uv).r - 0.5019608, texture2D(tv, uv).r - 0.5019608);
  vec3 rgb = m * yuv;
  float a = hasA > 0.5 ? texture2D(ta, uv).r : 1.0;
  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), a);
}`;
// Matrices colonne par colonne (Y, U, V), plage limitée « TV »
const BT709 = [1.1644, 1.1644, 1.1644, 0, -0.2132, 2.1124, 1.7927, -0.5329, 0];
const BT601 = [1.1644, 1.1644, 1.1644, 0, -0.3918, 2.0172, 1.5960, -0.8130, 0];

/* ====================================================================== */
/*  Lecteurs                                                               */
/* ====================================================================== */
const isNativeLoop = c => c.loopMode === 'infinite' && !(c.in > 0) && !(c.out > 0);

class HtmlPlayer {
  constructor(cue) {
    this.cue = cue;
    this.start = cue.in || 0;
    const v = this.el = document.createElement(cue.type === 'audio' ? 'audio' : 'video');
    v.className = 'media';
    v.preload = 'auto';
    v.playsInline = true;
    v.disablePictureInPicture = true;
    v.disableRemotePlayback = true;
    v.muted = !!cue.muted;
    v.loop = isNativeLoop(cue);
    v.addEventListener('ended', () => this.onEnded && this.onEnded());
    v.addEventListener('error', () => this.onError && this.onError(T('Lecture impossible (fichier absent ou format non pris en charge)')));
    v.addEventListener('loadedmetadata', () => {
      if (this.start > 0) v.currentTime = this.start;
      this.onMeta && this.onMeta();
    }, { once: true });
    this.ready = new Promise(res => {
      v.addEventListener(cue.type === 'audio' ? 'canplay' : 'loadeddata', () => res(), { once: true });
      v.addEventListener('error', () => res(), { once: true });
    });
    v.src = cue.url;
    // Le son passe par Web Audio : effets, volume, bus de sortie et vumètres
    if (!cue.muted) {
      try {
        const ctx = audioCtx();
        this.src = ctx.createMediaElementSource(v);
        this.fx = makeFx(ctx, this.cue.fx);
        this.gainNode = ctx.createGain();
        this.gainNode.gain.value = 0;
        this.src.connect(this.fx.input);
        this.fx.output.connect(this.gainNode).connect(bus());
      } catch { this.fx = null; this.gainNode = null; }
    }
  }
  natural() { return { w: this.el.videoWidth || 0, h: this.el.videoHeight || 0 }; }
  get time() { return Math.max(0, this.el.currentTime - this.start); }
  get duration() { return this.el.duration; }
  get paused() { return this.el.paused; }
  play() { this.el.play().catch(() => {}); }
  pause() { this.el.pause(); }
  restart() { this.el.currentTime = this.start; this.el.play().catch(() => {}); }
  seekTo(t) { this.el.currentTime = this.start + Math.max(0, t); }
  get dropped() { try { return this.el.getVideoPlaybackQuality().droppedVideoFrames; } catch { return 0; } }
  setVolume(x) {
    const v = this.cue.muted ? 0 : this.gainNode ? clampVol(x) : clamp01(x);
    if (this.gainNode) {
      if (Math.abs((this.lastVol ?? -1) - v) > 0.002) { this.lastVol = v; this.gainNode.gain.setTargetAtTime(v, actx.currentTime, 0.012); }
      return;
    }
    if (Math.abs(this.el.volume - v) > 0.001) this.el.volume = v;
  }
  setSink(id) { if (!this.gainNode && this.el.setSinkId) this.el.setSinkId(id || '').catch(() => {}); }
  update(cue) {
    this.cue = cue;
    if (this.fx) applyFx(this.fx, cue.fx);
    this.el.loop = isNativeLoop(cue);
    const s = cue.in || 0;
    if (s !== this.start) { this.start = s; if (this.el.paused) this.el.currentTime = s; }
  }
  destroy() {
    const v = this.el; v.pause(); v.removeAttribute('src'); v.load(); v.remove();
    try { if (this.src) { this.src.disconnect(); this.gainNode.disconnect(); this.fx.output.disconnect(); } } catch {}
  }
}

class ImagePlayer {
  constructor(cue) {
    this.cue = cue;
    const im = this.el = document.createElement('img');
    im.className = 'media';
    this.acc = 0; this.t0 = 0; this.playing = false;
    this.ready = new Promise(res => {
      im.addEventListener('load', () => { res(); this.onMeta && this.onMeta(); }, { once: true });
      im.addEventListener('error', () => { res(); this.onError && this.onError(T('Image illisible')); }, { once: true });
    });
    im.src = cue.url;
  }
  natural() { return { w: this.el.naturalWidth || 0, h: this.el.naturalHeight || 0 }; }
  get time() { return this.acc + (this.playing ? (performance.now() - this.t0) / 1000 : 0); }
  get paused() { return !this.playing; }
  play() { if (!this.playing) { this.playing = true; this.t0 = performance.now(); } }
  pause() { if (this.playing) { this.acc = this.time; this.playing = false; } }
  restart() { this.acc = 0; this.t0 = performance.now(); this.playing = true; }
  seekTo(t) { this.acc = Math.max(0, t); this.t0 = performance.now(); }
  setVolume() {}
  setSink() {}
  update(cue) { this.cue = cue; }
  destroy() { this.el.remove(); }
}

// Cue « compte à rebours » : texte + temps restant, posé sur l'image de fond
function cdTotal(cue) {
  const cd = cue.cd || {};
  if (cd.mode === 'clock') {
    const m = /^(\d{1,2})[:hH](\d{2})$/.exec(String(cd.at || '').trim());
    if (!m) return 0;
    const now = new Date(), t = new Date(now);
    t.setHours(+m[1], +m[2], 0, 0);
    if (now - t > 12 * 3600e3) t.setDate(t.getDate() + 1);   // « 00:00 » réglé le soir : c'est minuit prochain
    return Math.max(0, (t - now) / 1000);
  }
  return Math.max(0, +cd.dur || 0);
}
const fmtCd = t => {
  t = Math.max(0, Math.ceil(t - 0.001));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};
class CountdownPlayer {
  constructor(cue) {
    this.cue = cue;
    const el = this.el = document.createElement('div');
    el.className = 'media countdown size-' + ((cue.cd && cue.cd.size) || 'm');
    el.innerHTML = '<div class="cdl"></div><div class="cdt"></div>';
    this.acc = 0; this.t0 = 0; this.playing = false; this.done = false;
    this.total = cdTotal(cue);
    this.ready = Promise.resolve();
    this.render();
    this.timer = setInterval(() => this.render(), 100);
  }
  render() {
    const rem = this.total - this.time;
    this.el.querySelector('.cdl').textContent = (this.cue.cd && this.cue.cd.label) || '';
    this.el.querySelector('.cdt').textContent = fmtCd(rem);
    if (this.playing && rem <= 0 && !this.done) { this.done = true; this.onEnded && this.onEnded(); }
  }
  natural() { return { w: 0, h: 0 }; }
  get time() { return this.acc + (this.playing ? (performance.now() - this.t0) / 1000 : 0); }
  get duration() { return this.total; }
  get paused() { return !this.playing; }
  play() {
    if (this.playing) return;
    if (!this.started) { this.started = true; this.total = cdTotal(this.cue); }
    this.playing = true; this.t0 = performance.now();
  }
  pause() { if (this.playing) { this.acc = this.time; this.playing = false; } }
  restart() { this.acc = 0; this.done = false; this.total = cdTotal(this.cue); this.t0 = performance.now(); this.playing = true; }
  seekTo(t) { this.acc = Math.max(0, Math.min(this.total, t)); this.t0 = performance.now(); this.done = false; this.render(); }
  setVolume() {}
  setSink() {}
  update(cue) {
    this.cue = cue;
    this.el.className = 'media countdown size-' + ((cue.cd && cue.cd.size) || 'm');
    if (!this.started) this.total = cdTotal(cue);
    this.render();
  }
  destroy() { clearInterval(this.timer); this.el.remove(); }
}

class FfPlayer {
  constructor(cue, size) {
    this.cue = cue;
    const m = cue.meta || {};
    this.fps = m.fps || 25;
    this.hasVideo = !!(m.w && m.h);
    this.hasAudio = !!m.hasAudio && !cue.muted;
    this.alpha = !!m.alpha;
    this.start = cue.in || 0;
    this.setLength(cue);
    this.looping = false;
    this.playing = false;
    this.ended = false;
    this.destroyed = false;
    this.decoders = [];
    this.aQueue = [];
    this.aPushed = 0; this.aConsumed = 0; this.aReportT = 0; this.aStarved = true; this.gen = 0;
    this.audioDone = !this.hasAudio;
    this.lastAudioT = 0;
    this.wall = { acc: 0, start: performance.now() };
    this.aReportW = performance.now(); this.stallTicks = 0; this.stalled = null;
    this.firstFrame = false;
    this.volume = -1;
    this.ready = new Promise(res => { this._ready = res; });
    setTimeout(() => this._ready(), 4000);
    this.hd = m.h >= 720;
    if (this.hasVideo) this.setupGL(size.w, size.h);
    this.init();
  }

  // Durée d'une passe ; inconnue pour certains fichiers (flux, enregistrement interrompu) : on lit jusqu'au bout
  setLength(cue) {
    const d = (cue.meta && cue.meta.duration) || 0;
    const end = cue.out > 0 ? Math.min(cue.out, d || cue.out) : d;
    this.known = end > 0;
    this.passLen = this.known ? Math.max(0.04, end - this.start) : 360000;
  }

  async init() {
    if (this.hasAudio) {
      const ctx = audioCtx();
      try { await workletReady; } catch { this.hasAudio = false; this.audioDone = true; }
      if (this.destroyed) return;
      if (this.hasAudio) {
        this.node = new AudioWorkletNode(ctx, 'feed', { numberOfInputs: 0, outputChannelCount: [2] });
        this.gainNode = ctx.createGain();
        this.gainNode.gain.value = 0;
        this.fx = makeFx(ctx, this.cue.fx);
        this.node.connect(this.fx.input);
        this.fx.output.connect(this.gainNode).connect(bus());
        this.node.port.onmessage = e => {
          const d = e.data;
          this.aReportW = performance.now(); this.stallTicks = 0;
          if (this.stalled) { this.stalledEnd(); return; }
          if (d.gen !== this.gen) return;
          this.aConsumed = d.consumed; this.aReportT = d.t; this.aStarved = d.starved;
          this.pumpAudio();
        };
      }
    }
    if (this.destroyed) return;
    this.decoders.push(this.spawnDecoder(this.start));
    if (this.playing) this.play();
  }

  /* ---------- WebGL ---------- */
  setSize(w, h) {
    this.w = w; this.h = h;
    this.cw = w >> 1; this.ch = h >> 1;
    this.frameSize = w * h + 2 * this.cw * this.ch + (this.alpha ? w * h : 0);
  }
  setupGL(w, h) {
    this.setSize(w, h);
    this.texW = w; this.texH = h;
    this.poolSize = Math.max(6, Math.ceil(this.fps * 0.3));
    const c = this.el = document.createElement('canvas');
    c.className = 'media';
    c.width = w; c.height = h;
    const gl = this.gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: !!window.MAPPING });   // en mapping, l'image est recopiée dans la composition
    if (!gl) { this.glFail = true; setTimeout(() => this.fail(T('Affichage vidéo impossible (carte graphique)')), 0); return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.tex = ['ty', 'tu', 'tv', 'ta'].map((name, i) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const pw = i === 1 || i === 2 ? this.cw : w, ph = i === 1 || i === 2 ? this.ch : h;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, pw, ph, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, null);
      gl.uniform1i(gl.getUniformLocation(prog, name), i);
      return t;
    });
    gl.uniform1f(gl.getUniformLocation(prog, 'hasA'), this.alpha ? 1 : 0);
    gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'm'), false, new Float32Array(this.hd ? BT709 : BT601));
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  upload(d, buf) {
    const gl = this.gl;
    if (!gl) return;
    const { w, h } = d, cw = w >> 1, ch = h >> 1;
    if (this.texW !== w || this.texH !== h) {   // la sortie a changé de taille : nouvelle définition à partir de cette image
      this.texW = this.el.width = w; this.texH = this.el.height = h;
      for (let i = 0; i < 4; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, i === 1 || i === 2 ? cw : w, i === 1 || i === 2 ? ch : h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, null);
      }
      gl.viewport(0, 0, w, h);
    }
    const ab = buf.buffer, o = buf.byteOffset;
    const planes = [[0, w, h], [w * h, cw, ch], [w * h + cw * ch, cw, ch]];
    if (this.alpha) planes.push([w * h + 2 * cw * ch, w, h]);
    planes.forEach(([off, pw, ph], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, pw, ph, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(ab, o + off, pw * ph));
    });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  natural() { return this.hasVideo ? { w: this.w, h: this.h } : { w: 0, h: 0 }; }

  /* ---------- Décodeurs ffmpeg ---------- */
  spawnDecoder(start, len) {
    const d = { abs: start, len: len ?? this.passLen, w: this.w, h: this.h, frameSize: this.frameSize, aReal: 0, aTot: 0, vq: [], free: [], cur: null, fill: 0, stash: null, frameCount: 0, vEOF: !this.hasVideo,
                aq: [], aBytes: 0, aLeft: null, aEOF: !this.hasAudio, base: null, procs: [], killed: false };
    const t = d.len.toFixed(3);
    const head = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', start.toFixed(3), '-i', this.cue.path, '-t', t];
    if (this.hasVideo) {
      const pf = this.alpha ? 'yuva420p' : 'yuv420p';
      // Préchargement : 2 images suffisent (le reste arrive au GO), pour ne pas gêner la vidéo à l'antenne
      d.alloc = this.playing ? this.poolSize : 2;
      for (let i = 0; i < d.alloc; i++) d.free.push(Buffer.allocUnsafeSlow(d.frameSize));
      // Sources RVB (Animation, PNG…) : conversion avec la même matrice que celle de l'affichage
      const rgb = /^(rgb|bgr|gbr|argb|abgr|0rgb|0bgr|pal8|x2rgb|x2bgr)/.test((this.cue.meta && this.cue.meta.pixfmt) || '');
      const args = [...head, '-map', '0:v:0', '-an', '-sn', '-dn',
        '-vf', `scale=${this.w}:${this.h}:flags=bicubic${rgb ? ':out_color_matrix=' + (this.hd ? 'bt709' : 'bt601') : ''},format=${pf}`,
        // cadence imposée : l'horloge compte les images à this.fps (fichiers à cadence variable, téléphones, captures d'écran)
        '-r', String(this.fps), '-f', 'rawvideo', '-pix_fmt', pf, 'pipe:1'];
      const p = this.run(d, args, true);
      d.vproc = p;
      p.stdout.on('data', c => this.onVData(d, c));
      p.stdout.on('end', () => { d.cur = null; d.vEOF = true; });   // une image incomplète en fin de fichier est abandonnée
    }
    if (this.hasAudio) {
      const args = [...head, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', 'aresample=async=1:first_pts=0', '-ac', '2', '-ar', String(actx.sampleRate), '-f', 'f32le', 'pipe:1'];
      const p = this.run(d, args, !this.hasVideo);
      d.aproc = p;
      p.stdout.on('data', c => this.onAData(d, c));
      p.stdout.on('end', () => { d.aEOF = true; this.pumpAudio(); });
      this.aQueue.push(d);
    }
    return d;
  }

  run(d, args, main) {
    const p = spawn(FFMPEG, args, { windowsHide: true });
    setPrio(p, this.playing);
    d.procs.push(p);
    let err = '';
    p.stderr.on('data', x => { err = (err + x).slice(-800); });
    p.on('error', e => this.fail('ffmpeg : ' + e.message));
    p.on('close', code => {
      if (code && main && !d.killed && !this.destroyed && (this.hasVideo ? d.frameCount : d.aReal) === 0) {
        this.fail(T('Décodage impossible : ') + (err.trim().split('\n').pop() || T('erreur ffmpeg')));
      }
    });
    return p;
  }

  onVData(d, chunk) {
    let off = 0;
    while (off < chunk.length) {
      if (!d.cur) {
        d.cur = d.free.pop();
        d.fill = 0;
        if (!d.cur) { d.stash = chunk.subarray(off); d.vproc.stdout.pause(); return; }
      }
      const n = Math.min(chunk.length - off, d.frameSize - d.fill);
      chunk.copy(d.cur, d.fill, off, off + n);
      d.fill += n; off += n;
      if (d.fill === d.frameSize) { d.vq.push({ buf: d.cur, idx: d.frameCount++ }); d.cur = null; }
    }
  }

  release(d, buf) {
    d.free.push(buf);
    if (d.stash && !d.killed) {
      const s = d.stash; d.stash = null;
      this.onVData(d, s);
      if (!d.stash) d.vproc.stdout.resume();
    }
  }

  onAData(d, chunk) {
    if (d.aLeft) { chunk = Buffer.concat([d.aLeft, chunk]); d.aLeft = null; }
    const usable = chunk.length - (chunk.length % 8);
    if (usable < chunk.length) d.aLeft = Buffer.from(chunk.subarray(usable));
    if (usable) {
      const ab = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + usable);
      d.aq.push(ab);
      d.aBytes += usable; d.aReal += usable / 8;
    }
    this.pumpAudio();
  }

  pumpAudio() {
    if (!this.node || this.destroyed) return;
    const sr = actx.sampleRate;
    const ahead = this.playing ? 2.5 : 0.6;
    while (this.aPushed - this.aConsumed < ahead * sr) {
      const d = this.aQueue[0];
      if (!d) break;
      if (d.base === null) d.base = this.aPushed / sr;
      if (d.aq.length) {
        const ab = d.aq.shift();
        d.aBytes -= ab.byteLength;
        this.aPushed += ab.byteLength / 8; d.aTot += ab.byteLength / 8;
        this.node.port.postMessage({ chunk: ab, gen: this.gen }, [ab]);
      } else if (d.aEOF && this.padLeft(d) > 0) {
        // Son plus court que l'image : complété par du silence, l'horloge ne s'arrête pas et les boucles restent calées
        const n = Math.min(4800, this.padLeft(d)), ab = new ArrayBuffer(n * 8);
        this.aPushed += n; d.aTot += n;
        this.node.port.postMessage({ chunk: ab, gen: this.gen }, [ab]);
      } else if (d.aEOF) {
        d.aEnd = this.aPushed;
        this.aQueue.shift();
      } else break;
    }
    for (const d of this.decoders) {
      if (!d.aproc || d.aEOF || d.killed) continue;
      if (d.aBytes > 1.5e6) d.aproc.stdout.pause(); else d.aproc.stdout.resume();
    }
    if (!this.firstFrame && !this.hasVideo && (this.aPushed > 0.3 * sr || (this.decoders[0] && this.decoders[0].aEOF))) {
      this.firstFrame = true; this._ready();
    }
    if (!this.audioDone && !this.looping && !this.aQueue.length && this.decoders.every(d => d.aEOF) && this.aConsumed >= this.aPushed && this.aPushed > 0) {
      // plus de son : l'horloge passe sur l'horloge système pour finir l'image
      this.audioDone = true;
      this.wall = { acc: this.lastAudioT, start: performance.now() };
    }
  }

  padLeft(d) {
    if (!this.hasVideo) return 0;
    const sr = actx.sampleRate, frames = Math.ceil(d.frameCount / this.fps * sr);
    const want = d.vEOF ? (this.known ? Math.min(frames, Math.ceil(d.len * sr)) : frames) : this.known ? Math.ceil(d.len * sr) : Infinity;
    return Math.max(0, want - d.aTot);
  }

  // Moteur audio arrêté (carte son disparue) : l'image continue sur l'horloge système, puis se recale au retour du son
  checkStall() {
    if (!this.playing || !this.node || this.audioDone || this.stalled) return;
    if (++this.stallTicks > 20 && performance.now() - this.aReportW > 800) this.stalled = { acc: this.lastAudioT, start: performance.now() };
  }
  stalledEnd() {
    const t = this.time;
    this.stalled = null;
    if (this.playing && !this.ended) this.seekTo(t);
  }

  clock() {
    if (this.stalled) return this.stalled.acc + (this.playing ? (performance.now() - this.stalled.start) / 1000 : 0);
    if (this.hasAudio && !this.audioDone) {
      const sr = actx.sampleRate;
      let f = this.aConsumed;
      if (this.playing && !this.aStarved) f += Math.max(0, actx.currentTime - this.aReportT) * sr;
      f = Math.min(f, this.aPushed);
      const lat = (actx.outputLatency || 0) + (actx.baseLatency || 0);
      this.lastAudioT = Math.max(0, f / sr - lat);
      return this.lastAudioT;
    }
    return this.wall.acc + (this.playing ? (performance.now() - this.wall.start) / 1000 : 0);
  }

  tick() {
    if (this.destroyed || this.glFail) return;
    const d = this.decoders[0];
    if (!d) return;
    this.checkStall();
    const now = this.clock();
    if (this.hasVideo) {
      if (d.base === null && !this.hasAudio) d.base = 0;
      const base = d.base === null ? 0 : d.base;
      let show = null;
      while (d.vq.length && (base + d.vq[0].idx / this.fps <= now + 0.004 || !this.firstFrame)) {
        if (show) { this.release(d, show.buf); this.dropped = (this.dropped || 0) + 1; }
        show = d.vq.shift();
        if (!this.firstFrame) break;
      }
      if (show) {
        this.upload(d, show.buf);
        this.release(d, show.buf);
        if (!this.firstFrame) { this.firstFrame = true; this._ready(); }
      }
      if (d.vEOF && !d.vq.length && !d.cur && now >= base + d.frameCount / this.fps &&
          (!this.hasAudio || (d.aEOF && !d.aq.length && now >= base + d.aReal / actx.sampleRate - 0.06))) {
        if (d.frameCount === 0 && !d.killed) { this.fail(T('Aucune image décodée')); return; }
        this.passEnded();
        return;
      }
    } else if (d.aEnd != null && this.aConsumed >= d.aEnd && this.playing) {
      this.passEnded();
      return;
    }
    // Point de sortie avancé pendant la lecture
    if (this.playing && this.shortened && this.time >= this.passLen - 0.01) { this.shortened = false; this.passEnded(); return; }
    // Préchargement de la passe suivante pour une boucle sans coupure
    if (this.looping && this.known && this.decoders.length === 1 && now >= (d.base || 0) + d.len - 2.5) {
      this.decoders.push(this.spawnDecoder(this.start));
    }
  }

  passEnded() {
    this.endT = this.time;
    const d = this.decoders.shift();
    this.killDecoder(d);
    this.aQueue = this.aQueue.filter(x => x !== d);
    if (this.looping) {
      // Rien de lisible : ne pas relancer ffmpeg sans fin
      if (!(this.hasVideo ? d.frameCount : d.aReal)) { this.ended = true; this.fail(T('Aucune image décodée')); return; }
      if (!this.decoders.length) this.decoders.push(this.spawnDecoder(this.start));
      const n = this.decoders[0];
      if (n.base === null && !this.hasAudio) n.base = (d.base || 0) + d.frameCount / this.fps;
      this.onPass && this.onPass();
    } else {
      this.ended = true;
      this.onEnded && this.onEnded();
    }
  }

  killDecoder(d) {
    if (!d || d.killed) return;
    d.killed = true;
    d.procs.forEach(p => { try { p.stdout.destroy(); p.kill('SIGKILL'); } catch {} });
  }

  get time() {
    const d = this.decoders[0];
    if (this.ended && !d) return this.endT || 0;   // cue figé : dernière position, y compris après une avance dans le cue
    const base = d && d.base !== null ? d.base : 0;
    return Math.max(0, Math.min(this.passLen, this.clock() - base + (d ? d.abs - this.start : 0)));
  }
  get duration() { return this.known ? this.passLen : 0; }
  get paused() { return !this.playing; }
  setLooping(v) { this.looping = !!v; if (!v && this.decoders.length > 1) this.decoders.splice(1).forEach(x => { this.killDecoder(x); this.aQueue = this.aQueue.filter(y => y !== x); }); }

  play() {
    if (this.ended) return;
    if (!this.playing) { this.wall.start = this.aReportW = performance.now(); this.stallTicks = 0; if (this.stalled) this.stalled.start = this.wall.start; }
    this.playing = true;
    // À l'antenne : priorité haute et tampon complet
    for (const d of this.decoders) { d.procs.forEach(p => setPrio(p, true)); this.topUp(d); }
    if (this.node) { audioCtx(); this.node.port.postMessage({ cmd: 'play' }); }
  }
  pause() {
    if (this.playing) {
      this.wall.acc += (performance.now() - this.wall.start) / 1000;
      if (this.stalled) this.stalled.acc += (performance.now() - this.stalled.start) / 1000;
    }
    this.playing = false;
    if (this.node) this.node.port.postMessage({ cmd: 'pause' });
  }
  topUp(d) {
    if (!this.hasVideo || d.killed) return;
    while ((d.alloc || 0) < this.poolSize) { d.free.push(Buffer.allocUnsafeSlow(d.frameSize)); d.alloc = (d.alloc || 0) + 1; }
    if (d.stash) { const s = d.stash; d.stash = null; this.onVData(d, s); if (!d.stash && d.vproc) d.vproc.stdout.resume(); }
  }
  resetPipeline() {
    this.decoders.forEach(d => this.killDecoder(d));
    this.decoders = []; this.aQueue = [];
    this.gen++;
    if (this.node) this.node.port.postMessage({ cmd: 'reset', gen: this.gen });
    this.aPushed = 0; this.aConsumed = 0; this.aStarved = true; this.lastAudioT = 0;
    this.audioDone = !this.hasAudio;
    this.ended = false; this.stalled = null; this.shortened = false;
    this.wall = { acc: 0, start: performance.now() };
  }
  restart() { this.seek(this.start); this.play(); }
  seek(t) {
    this.resetPipeline();
    this.start = t;
    this.decoders.push(this.spawnDecoder(t));
  }
  // Aller à t secondes dans la passe en cours, sans changer le point de départ des boucles
  seekTo(t) {
    const was = this.playing;
    t = Math.max(0, Math.min(this.passLen - 0.05, t));
    this.resetPipeline();
    this.playing = false;
    const d = this.spawnDecoder(this.start + t, this.passLen - t);
    this.decoders.push(d);
    if (was) this.play();
  }
  setVolume(x) {
    if (!this.gainNode) return;
    const v = clampVol(x);
    if (Math.abs(v - this.volume) < 0.002) return;
    this.volume = v;
    this.gainNode.gain.setTargetAtTime(v, actx.currentTime, 0.012);
  }
  setSink() { /* la sortie audio est celle de l'AudioContext de la fenêtre */ }
  update(cue) {
    if (this.fx) applyFx(this.fx, cue.fx);
    const sIn = cue.in || 0, sOut = cue.out || 0;
    const changed = sIn !== (this.cue.in || 0) || sOut !== (this.cue.out || 0);
    this.cue = cue;
    if (changed) {
      if (!this.playing) { this.start = sIn; this.setLength(cue); if (!this.ended) this.seek(sIn); return; }
      // À l'antenne : le nouveau point de sortie s'applique tout de suite
      const abs = this.start + this.time, d = this.decoders[0];
      this.start = sIn; this.setLength(cue);
      const end = sIn + this.passLen;
      if (abs < sIn || this.looping || (d && d.abs + d.len < end - 0.02)) this.seekTo(Math.max(0, abs - sIn));
      else this.shortened = !!d && d.abs + d.len > end + 0.02;
    }
  }
  // La sortie a changé de taille (passage en plein écran…) : décoder à la bonne définition
  resize(w, h) {
    if (!this.hasVideo || (w === this.w && h === this.h)) return;
    const t = this.time, ended = this.ended;
    if (ended) return;
    this.setSize(w, h);
    this.seekTo(t);
  }
  fail(msg) { this._ready(); if (!this.failed) { this.failed = true; this.onError && this.onError(msg); } }
  destroy() {
    this.destroyed = true;
    this.decoders.forEach(d => this.killDecoder(d));
    this.decoders = [];
    if (this.node) {
      // Sans arrêt explicite, chaque cue joué resterait en mémoire (son et images en attente) jusqu'à la fermeture
      try {
        this.node.port.onmessage = null;
        this.node.port.postMessage({ cmd: 'end' });
        this.node.disconnect(); this.fx.output.disconnect(); this.gainNode.disconnect();
      } catch {}
      this.node = null;
    }
    this.aQueue = [];
    if (this.gl) { const ext = this.gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    if (this.el) this.el.remove();
  }
}

/* ====================================================================== */
/*  Mise en page : recadrage + ajustement                                  */
/* ====================================================================== */
function cropValues(crop) {
  const c = crop || {};
  let l = Math.max(0, Math.min(90, +c.l || 0)), r = Math.max(0, Math.min(90, +c.r || 0));
  let t = Math.max(0, Math.min(90, +c.t || 0)), b = Math.max(0, Math.min(90, +c.b || 0));
  if (l + r > 95) { const k = 95 / (l + r); l *= k; r *= k; }
  if (t + b > 95) { const k = 95 / (t + b); t *= k; b *= k; }
  return { l, r, t, b };
}

function computeLayout(W, H, nw, nh, crop, fit) {
  const { l, r, t, b } = cropValues(crop);
  const sw = nw * (1 - (l + r) / 100), sh = nh * (1 - (t + b) / 100);
  let sx, sy;
  if (fit === 'stretch') { sx = W / sw; sy = H / sh; }
  else { const s = fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh); sx = sy = s; }
  const dw = sw * sx, dh = sh * sy;
  const dx = (W - dw) / 2, dy = (H - dh) / 2;
  return {
    x: dx - nw * l / 100 * sx, y: dy - nh * t / 100 * sy, w: nw * sx, h: nh * sy, sx, sy,
    clip: (l || r || t || b) ? `inset(${t}% ${r}% ${b}% ${l}%)` : 'none'
  };
}

function layout(L) {
  const p = L.player;
  if (!p || !p.el || !L.cue) return;
  if (L.cue.engine === 'countdown') return;
  const n = p.natural();
  if (!n.w || !n.h) return;
  const r = computeLayout(stage.clientWidth, stage.clientHeight, n.w, n.h, L.cue.crop, L.cue.fit);
  const s = p.el.style;
  s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px'; s.clipPath = r.clip;
}

// Taille de décodage ffmpeg : jamais plus que ce que la sortie affiche réellement (économise CPU et bande passante)
function decodeSize(cue) {
  const m = cue.meta || {};
  if (!m.w || !m.h) return { w: 0, h: 0 };
  const dpr = window.devicePixelRatio || 1;
  const r = computeLayout(stage.clientWidth * dpr, stage.clientHeight * dpr, m.w, m.h, cue.crop, cue.fit);
  const k = Math.min(1, Math.max(r.sx, r.sy));
  const even = x => Math.max(2, Math.round(x / 2) * 2);
  return { w: even(m.w * k), h: even(m.h * k) };
}

/* ====================================================================== */
/*  Calques                                                                */
/* ====================================================================== */
function makeLayer() {
  const el = document.createElement('div');
  el.className = 'layer';
  stage.append(el);
  const L = { el, player: null, role: 'idle', cue: null, gain: 0, gFrom: 0, gTo: 0, gT0: 0, gDur: 0, env: 1,
              timers: [], ended: false, pass: 0, token: 0, fadeInDone: false };
  layers.push(L);
  return L;
}

function setOpacity(L, value, secs) {
  if (secs > 0) {
    const cur = getComputedStyle(L.el).opacity;
    L.el.style.transition = 'none';
    L.el.style.opacity = cur;
    void L.el.offsetWidth;
    L.el.style.transition = `opacity ${secs}s linear`;
  } else {
    L.el.style.transition = 'none';
  }
  L.el.style.opacity = value;
}

function tweenGain(L, to, secs) {
  L.gFrom = L.gain; L.gTo = to; L.gT0 = performance.now(); L.gDur = Math.max(0, secs) * 1000;
  if (!L.gDur) L.gain = to;
}

function later(L, ms, fn) { L.timers.push(setTimeout(fn, ms)); }
function clearTimers(L) { L.timers.forEach(clearTimeout); L.timers = []; }

function destroyPlayer(L) {
  if (L.player) { try { L.player.destroy(); } catch {} }
  L.player = null;
}

function clearLayer(L) {
  clearTimers(L);
  destroyPlayer(L);
  L.token = ++tokenSeq;
  setOpacity(L, 0, 0);
  L.role = 'idle'; L.cue = null; L.gain = 0; L.gTo = 0; L.gDur = 0; L.ended = false; L.pass = 0;
  L.live = false; L.hold = false; L.fading = false;
}

const sameMedia = (a, b) => !!(a && b && a.id === b.id && a.url === b.url && a.engine === b.engine && !!a.muted === !!b.muted);

function createPlayer(L, cue) {
  destroyPlayer(L);
  L.cue = cue;
  let p;
  if (cue.engine === 'image') p = new ImagePlayer(cue);
  else if (cue.engine === 'countdown') p = new CountdownPlayer(cue);
  else if (cue.engine === 'ff') {
    if (!FFMPEG) { toControl({ type: 'error', cueId: cue.id, msg: T('ffmpeg absent : lecture directe impossible') }); }
    p = new FfPlayer(cue, decodeSize(cue));
  } else p = new HtmlPlayer(cue);
  p.onEnded = () => onPlayerEnded(L);
  p.onPass = () => onPlayerPass(L);
  p.onError = msg => toControl({ type: 'error', cueId: cue.id, msg });
  p.onMeta = () => layout(L);
  L.player = p;
  // Fond noir derrière la vidéo (bandes noires), sauf pour les médias transparents et le son seul
  const transparent = cue.type === 'audio' || cue.engine === 'countdown' || (cue.engine === 'ff' && cue.meta && cue.meta.alpha) ||
                      (cue.type === 'image' && /\.(png|gif|webp)$/i.test(cue.path || ''));
  L.transparent = transparent;
  L.el.style.background = transparent ? 'transparent' : '#000';
  if (p.el) L.el.append(p.el);
  p.setSink(sinkId);
  layout(L);
}

function passes(c) {
  if (!c || c.engine === 'image' || c.engine === 'countdown') return 1;
  if (c.loopMode === 'infinite') return Infinity;
  if (c.loopMode === 'count') return Math.max(1, c.loopCount | 0);
  return 1;
}

function passDuration(L) {
  const c = L.cue, p = L.player;
  if (!c || !p) return 0;
  if (c.engine === 'image') return c.dur > 0 ? c.dur : 0;
  if (c.engine === 'countdown') return p.duration || 0;
  const d = (c.meta && c.meta.duration) || p.duration || 0;
  if (!isFinite(d) || d <= 0) return 0;
  const end = c.out > 0 ? Math.min(c.out, d) : d;
  return Math.max(0, end - (c.in || 0));
}

function waitReady(p, ms) {
  return Promise.race([p.ready, new Promise(r => setTimeout(r, ms))]);
}

/* ---------- Commandes ---------- */
let preloadJob = null, pendingPreload = null, preloadWhilePlaying = false;
// Une vidéo est-elle en train de jouer sur cette sortie ? (ouvrir un nouveau décodeur pendant ce temps peut faire saccader l'image)
const busy = () => layers.some(l => l.cue && !['image', 'countdown'].includes(l.cue.engine) &&
  ((l.role === 'active' && !l.ended && l.player && !l.player.paused) || l.role === 'out'));
function preload(cue) {
  if (preloadJob) { cancelIdleCallback(preloadJob); preloadJob = null; }
  // Pendant la lecture, le préchargement attend que la sortie soit libre (fin, noir ou pause)
  if (!preloadWhilePlaying && busy()) { pendingPreload = cue; return; }
  pendingPreload = null;
  // Différé au moment où la fenêtre est libre : n'interrompt pas l'image à l'antenne
  preloadJob = requestIdleCallback(() => { preloadJob = null; doPreload(cue); }, { timeout: 300 });
}
function doPreload(cue) {
  let L = layers.find(l => l.role === 'preload');
  if (L && sameMedia(L.cue, cue)) { L.cue = cue; L.player.update(cue); layout(L); return; }
  if (!L) L = layers.find(l => l.role === 'idle') || (layers.length < 4 ? makeLayer() : null);
  if (!L) return;
  clearLayer(L);
  createPlayer(L, cue);
  L.role = 'preload';
}

async function go(cue) {
  if (preloadJob) { cancelIdleCallback(preloadJob); preloadJob = null; }
  if (pendingPreload && pendingPreload.id === cue.id) pendingPreload = null;
  // GO très rapprochés : un cue lancé juste avant et pas encore affiché est abandonné
  layers.forEach(l => { if ((l.role === 'active' || l.role === 'out') && !l.live) clearLayer(l); });
  let L = layers.find(l => l.role === 'preload' && sameMedia(l.cue, cue));
  if (L) { L.cue = cue; L.player.update(cue); layout(L); }
  else {
    L = layers.find(l => l.role === 'idle') || (layers.length < 4 ? makeLayer() : null) ||
        layers.find(l => l.role === 'preload') || layers.find(l => l.role === 'out') || layers.find(l => l.role !== 'active');
    clearLayer(L);
    createPlayer(L, cue);
  }
  const fade = Math.max(0, Number(cue.fade) || 0);
  const token = L.token = ++tokenSeq;
  clearTimers(L);
  layers.forEach(l => { if (l.role === 'active' && l !== L) l.role = 'out'; });
  L.role = 'active'; L.ended = false; L.pass = 0; L.fadeInDone = false; L.env = cue.afIn > 0 ? 0 : 1;
  L.live = false; L.hold = false; L.fading = false;
  L.el.style.zIndex = ++zTop;
  setOpacity(L, 0, 0);
  L.gain = 0; L.gTo = 0; L.gDur = 0;
  if (L.player.setLooping) L.player.setLooping(passes(cue) > 1);

  await waitReady(L.player, 3000);   // l'image précédente reste affichée tant que la nouvelle n'est pas prête
  if (L.token !== token || L.role !== 'active') return;
  L.live = true;
  if (!L.hold) L.player.play();
  setOpacity(L, 1, fade);
  tweenGain(L, 1, fade);
  // Tout ce qui était à l'antenne et ne disparaît pas déjà s'efface, y compris après plusieurs GO rapprochés
  layers.filter(P => P !== L && P.role === 'out' && !P.fading).forEach(P => {
    const t = P.token = ++tokenSeq;
    P.fading = true;
    clearTimers(P);
    tweenGain(P, 0, fade);
    if (L.transparent) setOpacity(P, 0, fade);   // rien ne la recouvre : l'image précédente se fond elle aussi
    later(P, fade * 1000 + 80, () => { if (P.token === t && P.role === 'out') clearLayer(P); });
  });
}

function black(fade, only) {
  fade = Math.max(0, Number(fade) || 0);
  const list = only || layers.filter(l => l.role === 'active' || l.role === 'out');
  list.forEach(L => {
    L.role = 'out';
    clearTimers(L);
    const t = L.token = ++tokenSeq;
    if (fade > 0 && L.live) {
      L.fading = true;
      setOpacity(L, 0, fade);
      tweenGain(L, 0, fade);
      later(L, fade * 1000 + 80, () => { if (L.token === t) clearLayer(L); });
    } else clearLayer(L);
  });
}

function setPaused(paused, noRestart) {
  layers.filter(l => l.role === 'active').forEach(L => {
    L.hold = !!paused;
    if (paused) L.player.pause();
    else if (!L.live) return;   // encore en chargement : partira tout seul
    else if (L.ended && noRestart) return;
    else if (L.ended) { L.ended = false; L.pass = 0; L.fadeInDone = false; if (L.player.setLooping) L.player.setLooping(passes(L.cue) > 1); L.player.restart(); }
    else L.player.play();
  });
}

function update(cue) {
  layers.forEach(L => {
    if (!sameMedia(L.cue, cue)) return;
    L.cue = cue;
    L.player.update(cue);
    if (L.role === 'active' && L.player.setLooping) L.player.setLooping(L.pass + 1 < passes(cue));
    layout(L);
  });
}

function onPlayerPass(L) {
  L.pass++;
  if (L.player.setLooping) L.player.setLooping(L.pass + 1 < passes(L.cue));
}

function onPlayerEnded(L) {
  if (L.role !== 'active' || L.ended || !L.cue) return;
  const c = L.cue, p = L.player;
  if (L.pass + 1 < passes(c)) {
    L.pass++;
    if (p.setLooping) p.setLooping(L.pass + 1 < passes(c));
    p.restart();
    return;
  }
  L.ended = true;
  p.pause();
  toControl({ type: 'cue-ended', cueId: c.id });
  if (c.end === 'black') black(c.fadeOut > 0 ? c.fadeOut : 0, [L]);
  else if (c.end === 'next') toControl({ type: 'auto-next', cueId: c.id });
}

/* ---------- Boucle d'animation : volumes, enveloppes, points de sortie ---------- */
function envelope(L, pd) {
  const c = L.cue;
  if (!c || c.engine === 'image' || c.engine === 'countdown') return 1;
  const t = L.player.time;
  const elapsed = L.pass * pd + t;
  let e = 1;
  if (c.afIn > 0 && !L.fadeInDone) {
    e = Math.min(e, elapsed / c.afIn);
    if (elapsed >= c.afIn) L.fadeInDone = true;
  }
  const n = passes(c);
  if (c.afOut > 0 && isFinite(n) && pd > 0) e = Math.min(e, (n * pd - elapsed) / c.afOut);
  return clamp01(e);
}

function frameLayer(L, now) {
  const p = L.player;
  if (!p) return;
  if (p.tick) p.tick();
  if (L.gDur) {
    const k = Math.min(1, (now - L.gT0) / L.gDur);
    L.gain = L.gFrom + (L.gTo - L.gFrom) * k;
    if (k >= 1) L.gDur = 0;
  }
  if (L.role === 'active' && !L.ended && L.cue) {
    const c = L.cue, pd = passDuration(L);
    if (c.engine === 'html' && c.out > 0 && pd > 0 && !p.paused && p.time >= pd - 0.02) onPlayerEnded(L);
    else if (c.engine === 'image' && c.dur > 0 && p.time >= c.dur) onPlayerEnded(L);
    if (L.player) L.env = envelope(L, pd);
  }
  if (L.player && L.cue) L.player.setVolume(L.gain * L.env * (L.cue.vol ?? 100) / 100 * master);
}

function frame() {
  const now = performance.now();
  for (const L of layers) {
    // Une erreur sur un calque ne doit jamais arrêter les autres ni la boucle d'affichage
    try { frameLayer(L, now); } catch (e) { const k = String(e && e.message || e); if (!errOnce.has(k)) { errOnce.add(k); toControl({ type: 'oerror', msg: k }); } }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- Statut envoyé à la régie ---------- */
setInterval(() => {
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  if (pendingPreload && !busy()) { const c = pendingPreload; pendingPreload = null; preload(c); }
  const act = layers.filter(l => l.role === 'active' && l.player && l.cue);
  const L = act.sort((a, b) => (+b.el.style.zIndex) - (+a.el.style.zIndex))[0];
  if (!L) { toControl({ type: 'status', cueId: null, lvl: levels() }); return; }
  const n = passes(L.cue);
  toControl({
    type: 'status', cueId: L.cue.id, time: L.player.time, duration: passDuration(L),
    paused: (L.live ? L.player.paused : !!L.hold) && !L.ended, ended: L.ended, pass: L.pass, passes: isFinite(n) ? n : -1,
    gr: L.player.fx && L.cue.fx && L.cue.fx.comp && L.cue.fx.comp.on ? L.player.fx.comp.reduction : null,
    lvl: levels()
  });
}, 100);

/* ---------- Mire + mesure de la fréquence d'affichage ---------- */
let hz = 0;
(function measureHz() {
  let n = 0, t0 = 0;
  const step = t => {
    if (!t0) t0 = t;
    n++;
    if (t - t0 >= 1000) { hz = Math.round(n * 1000 / (t - t0)); n = 0; t0 = t; refreshTest(); }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})();

function refreshTest() {
  const t = document.getElementById('test');
  if (!t.classList.contains('on')) return;
  const r = window.devicePixelRatio || 1;
  document.getElementById('testInfo').innerHTML =
    `${OUT_NAME.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}<br>${Math.round(innerWidth * r)} × ${Math.round(innerHeight * r)} px · ${hz || '…'} Hz`;
}
function setTest(on) { document.getElementById('test').classList.toggle('on', !!on); refreshTest(); }

let resizeT = null;
window.addEventListener('resize', () => {
  layers.forEach(layout); refreshTest();
  clearTimeout(resizeT);
  resizeT = setTimeout(resizeDecoders, 300);
});
// Un cue ffmpeg est décodé à la taille de la sortie : à refaire si la fenêtre passe en plein écran
function resizeDecoders() {
  for (const L of layers) {
    if (!L.player || !L.cue || L.cue.engine !== 'ff' || !L.player.resize) continue;
    const z = decodeSize(L.cue);
    if (z.w) { L.player.resize(z.w, z.h); layout(L); }
  }
}

/* ---------- Correction de trapèze : homographie des 4 coins ---------- */
let warp = null;
function solve8(A, B) {
  const n = 8, M = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map(r => r[n]);
}
function applyWarp() {
  const el = document.getElementById('warp');
  const w = warp;
  const zero = !w || ['tl', 'tr', 'br', 'bl'].every(k => !w[k][0] && !w[k][1]);
  if (zero) { el.style.transform = ''; return; }   // sans correction : chemin d'affichage vidéo le plus léger
  const W = innerWidth, H = innerHeight;
  const dst = [[w.tl[0] * W, w.tl[1] * H], [W + w.tr[0] * W, w.tr[1] * H], [W + w.br[0] * W, H + w.br[1] * H], [w.bl[0] * W, H + w.bl[1] * H]];
  const src = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  const [a, b, c, d, e, f, g, h] = solve8(A, B);
  el.style.transform = `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1].map(x => +x.toFixed(10)).join(',')})`;
}
window.addEventListener('resize', applyWarp);

/* ---------- Erreurs internes : signalées à la régie, la lecture continue ---------- */
window.addEventListener('error', e => { try { toControl({ type: 'oerror', msg: String(e.message || e.error || 'erreur') }); } catch {} });
window.addEventListener('unhandledrejection', e => { try { toControl({ type: 'oerror', msg: String((e.reason && e.reason.message) || e.reason || 'erreur') }); } catch {} });

/* ---------- Réception des commandes ---------- */
api.onCmd(m => {
  switch (m.type) {
    case 'preload': preload(m.cue); break;
    case 'policy': preloadWhilePlaying = !!m.preloadWhilePlaying; break;
    case 'warp': if (!window.MAPPING) { warp = m.warp || null; applyWarp(); } break;
    case 'mapping': case 'mapviews': case 'mapids': if (window.mappingCommand) window.mappingCommand(m); break;
    case 'seek':
      layers.forEach(L => {
        if (L.role !== 'active' || !L.cue || L.cue.id !== m.cueId || !L.player.seekTo) return;
        L.player.seekTo(Math.max(0, +m.t || 0));
        L.fadeInDone = true;
        if (L.ended) { L.ended = false; L.hold = false; L.player.play(); }
      });
      break;
    case 'go': go(m.cue); break;
    case 'black': black(m.fade); break;
    case 'pause': setPaused(!!m.paused, !!m.noRestart); break;
    case 'update': update(m.cue); break;
    case 'master': master = clamp01(m.value); break;
    case 'sink':
      sinkId = m.id || '';
      layers.forEach(L => L.player && L.player.setSink(sinkId));
      audioCtx();
      if (actx.setSinkId) actx.setSinkId(sinkId).then(buildRouter, buildRouter); else buildRouter();
      break;
    case 'route':
      route = { mode: m.mode === 'mono' ? 'mono' : 'stereo', ch: Math.max(0, m.ch | 0) };
      audioCtx();
      buildRouter();
      break;
    case 'test': setTest(m.on); break;
    case 'background': {
      const bg = document.getElementById('bg'), img = document.getElementById('bgImg');
      if (m.url) { if (img.getAttribute('src') !== m.url) img.src = m.url; } else img.removeAttribute('src');
      bg.classList.toggle('on', !!(m.url && m.on));
      break;
    }
    case 'name': OUT_NAME = m.name; document.title = OUT_NAME; refreshTest(); break;
  }
});

document.title = OUT_NAME;
toControl({ type: 'ready' });

// Mesure : images perdues par la vidéo à l'antenne (diagnostic)
window.__dropped = () => layers.filter(l => l.role === 'active' && l.player).reduce((n, l) => n + (l.player.dropped || 0), 0);
