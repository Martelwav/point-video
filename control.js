'use strict';
I18N.translateDom();   // traduit le HTML statique si la langue est l'anglais (et ⌘ au lieu de Ctrl sur Mac)
// Sur Mac, la touche Commande remplace Ctrl pour les raccourcis
const cmdKey = e => e.ctrlKey || (I18N.isMac && e.metaKey);
if (I18N.isMac) document.body.classList.add('mac');
// Les alertes et bandeaux se placent toujours sous la barre du haut, même quand elle passe sur deux lignes
try { new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', document.getElementById('topbar').getBoundingClientRect().bottom + 'px')).observe(document.getElementById('topbar')); } catch {}
const $ = id => document.getElementById(id);
// Écritures minimales dans la page : on ne touche au DOM que si la valeur change,
// et les barres bougent par transformation (sans recalcul de mise en page ni redessin)
const setT = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
const setBar = (el, f) => {
  if (!el) return;
  f = Math.max(0, Math.min(1, f || 0));
  if (el._f !== undefined && Math.abs(el._f - f) < 0.002) return;
  el._f = f;
  el.style.transform = `scaleX(${f.toFixed(4)})`;
};
const setV = (el, v) => { v = String(v ?? ''); if (el && el.value !== v) el.value = v; };
const setCls = (el, c) => { if (el && el.className !== c) el.className = c; };

const EXT = {
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'avi', 'mxf', 'mpg', 'mpeg', 'ts', 'm2ts', 'mts', 'wmv', 'flv'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'aif', 'aiff']
};
const END_LABELS = { hold: T('Figer'), black: T('Noir'), next: T('Enchaîner') };
const CODEC_LABELS = { prores: 'ProRes', dnxhd: 'DNxHD', hevc: 'HEVC', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', mjpeg: 'MJPEG',
  hap: 'HAP', vc1: 'VC-1', wmv3: 'WMV', wmv2: 'WMV', h264: 'H.264', cfhd: 'CineForm', qtrle: T('Animation'), png: 'PNG' };
const DEFAULT_FADE = 0.5;
const defFx = () => ({
  eq: { on: false, bands: [
    { type: 'lowshelf', f: 120, g: 0, q: 0.7 }, { type: 'peaking', f: 500, g: 0, q: 1 },
    { type: 'peaking', f: 2500, g: 0, q: 1 }, { type: 'highshelf', f: 8000, g: 0, q: 0.7 }] },
  comp: { on: false, threshold: -24, ratio: 8 }
});
const defAtemAct = audio => ({ on: false, input: 1, transition: 'auto', audio, delay: 0 });
const defAtem = () => ({ start: defAtemAct('on'), end: defAtemAct('none') });
const fxActive = c => !!(c && c.fx && (c.fx.eq.on || c.fx.comp.on));
const isSimple = () => S.config.uiMode === 'simple';
const atemOn = () => !isSimple() && !!(S.config.atem && S.config.atem.enabled);
const COLORS = { red: '#e2433f', orange: '#f08a24', yellow: '#e6c13a', green: '#2dbe6c', blue: '#4c8dff', purple: '#b072e8' };
const isPlayable = c => !!c && c.type !== 'section';
const playable = () => S.cues.filter(isPlayable);
const cueNum = c => playable().indexOf(c) + 1;
function nextPlayableIndex(from, dir = 1) {
  for (let i = from + dir; i >= 0 && i < S.cues.length; i += dir) if (isPlayable(S.cues[i])) return i;
  return -1;
}
// Cue qui partira au prochain GO (un séparateur sélectionné renvoie au cue qui le suit)
function armedCue() {
  const c = selCue();
  if (!c || isPlayable(c)) return c;
  const i = nextPlayableIndex(selIndex());
  return i >= 0 ? S.cues[i] : null;
}
function normFx(fx) {
  const d = defFx();
  if (!fx || typeof fx !== 'object') return d;
  const eq = fx.eq || {}, cp = fx.comp || {};
  return {
    eq: { on: !!eq.on, bands: d.eq.bands.map((b, i) => {
      const x = (eq.bands || [])[i] || {};
      return { type: b.type, f: +x.f > 0 ? +x.f : b.f, g: isFinite(+x.g) ? +x.g : 0, q: +x.q > 0 ? +x.q : b.q };
    }) },
    comp: { on: !!cp.on, threshold: isFinite(+cp.threshold) ? +cp.threshold : -24, ratio: 8 }
  };
}
function normAtem(a) {
  const d = defAtem();
  if (!a || typeof a !== 'object') return d;
  const one = (x, def) => ({ on: !!(x && x.on), input: Number(x && x.input) || def.input,
    transition: ['cut', 'auto', 'preview'].includes(x && x.transition) ? x.transition : def.transition,
    audio: ['none', 'on', 'afv'].includes(x && x.audio) ? x.audio : def.audio, delay: Math.max(0, Number(x && x.delay) || 0) });
  return { start: one(a.start, d.start), end: one(a.end, d.end) };
}
const NOT_FOUND = T('Fichier introuvable');

const S = {
  cues: [], selId: null, showPath: null, dirty: false,
  outs: {}, focusOut: null, lastGo: 0, master: 100, sinkId: '', test: false, dragId: null,
  config: { mode: 'mirror', outputs: [{ id: 'o1', name: T('Sortie 1') }], monitorFps: 15 },
  displays: [], resolved: {}, ffmpeg: true, platform: '', monitoring: false, streams: [], modes: null, lastAuto: {},
  view: 'list', locked: false, backgrounds: {}, bgOn: true, bgThumbs: {},
  atem: { status: 'off', inputs: [] }, atemEndDone: new Set()
};

// Mode live : tout ce qui modifie le show passe par ce garde-fou
function editable() {
  if (!S.locked) return true;
  toast(T('Mode live : l\'édition est verrouillée (cadenas en haut à droite)'));
  return false;
}

/* ====================================================================== */
/*  Utilitaires                                                            */
/* ====================================================================== */
const uid = () => Math.random().toString(36).slice(2, 10);
const extOf = p => (/\.([^.\\/]+)$/.exec(p) || [, ''])[1].toLowerCase();
const fileName = p => p.split(/[\\/]/).pop();
const baseName = p => fileName(p).replace(/\.[^.]+$/, '');
const typeOf = p => Object.keys(EXT).find(t => EXT[t].includes(extOf(p))) || null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (v, def = 0) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n >= 0 ? n : def; };
const isMapping = () => !isSimple() && S.config.mode === 'mapping';
const isSplit = () => !isSimple() && S.config.mode === 'split' && S.config.outputs.length > 1;
// Sorties réellement ouvertes : en mapping, une seule fenêtre « Mapping » couvre tous les projecteurs
const liveOuts = () => (isSimple() ? S.config.outputs.slice(0, 1) : isMapping() ? [{ id: 'map', name: T('Mapping') }] : S.config.outputs);
const outIds = () => liveOuts().map(o => o.id);
const outName = id => (liveOuts().find(o => o.id === id) || S.config.outputs.find(o => o.id === id) || {}).name || id;
const shortOut = id => 'S' + id.slice(1);

function fmt(t) {
  if (!isFinite(t) || t < 0) t = 0;
  t = Math.floor(t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
const fmtRemain = t => (isFinite(t) ? fmt(Math.ceil(Math.max(0, t) - 0.001)) : '--:--');
const fmtCs = t => { t = Math.max(0, t || 0); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`; };

function effDuration(c) {
  if (c.type === 'section') return 0;
  if (c.type === 'countdown') return c.cd && c.cd.mode === 'duration' ? +c.cd.dur || 0 : 0;
  if (c.type === 'image') return c.dur || 0;
  if (!c.duration) return 0;
  const end = c.out > 0 ? Math.min(c.out, c.duration) : c.duration;
  return Math.max(0, end - (c.in || 0));
}

const selIndex = () => S.cues.findIndex(c => c.id === S.selId);
const selCue = () => S.cues[selIndex()] || null;
const cueById = id => S.cues.find(c => c.id === id) || null;
const playPath = c => c.playPath || c.path;

function wire(c, muted) {
  return {
    id: c.id, name: c.name, type: c.type, engine: c.engine,
    url: c.path ? api.fileUrl(playPath(c)) : '', path: c.path ? playPath(c) : '', cd: c.cd,
    fade: c.fade, fadeOut: c.fadeOut, end: c.end, loopMode: c.type === 'image' ? 'none' : c.loopMode, loopCount: c.loopCount,
    vol: c.vol, afIn: c.afIn, afOut: c.afOut, in: c.in, out: c.out, dur: c.dur,
    crop: c.crop, fit: c.fit, meta: c.meta, muted: !!muted, fx: c.fx
  };
}

function targetsFor(c) {
  const all = outIds();
  if (!isSplit()) return all;
  const t = (c.outputs || []).filter(id => all.includes(id));
  return t.length ? t : [all[0]];
}

// Envoie un cue à ses sorties ; le son ne sort que sur la première (pas de doublage audio)
function sendCue(type, c) {
  targetsFor(c).forEach((id, i) => api.toOutput([id], { type, cue: wire(c, i > 0) }));
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// Copie du travail en cours gardée en mémoire par l'application : si la fenêtre de régie plante et se recharge,
// elle retrouve le show, le volume, le muet et le mode live, sans question
let sessTimer = null;
function keepSession() {
  if (!S.booted) return;
  clearTimeout(sessTimer);
  sessTimer = setTimeout(() => api.invoke('session-keep', { data: showData(), showPath: S.showPath, dirty: S.dirty, master: S.master, muted: !!S.muted,
    locked: !!S.locked, selId: S.selId, bgOn: S.bgOn }).catch(() => {}), 500);
}
function setDirty(v = true) {
  if (v) S.rev = (S.rev || 0) + 1;
  S.dirty = v; api.setDirty(v); updateTitle();
  keepSession();
  if (v) {
    if (!H.restoring) scheduleCommit();
    // Sauvegarde automatique 3 s après la dernière modification (et toutes les minutes)
    clearTimeout(S.autoTimer);
    S.autoTimer = setTimeout(() => { if (S.dirty && S.cues.length) api.invoke('autosave', { data: showData(), showPath: S.showPath }); }, 3000);
  }
}

/* ---------- Annuler / rétablir ---------- */
const RT = ['thumb', 'meta', 'engine', 'duration', 'playPath', 'converted', 'err'];
const H = { past: [], future: [], current: null, timer: null, restoring: false, rt: new Map() };
const cloneCue = c => ({ ...c, crop: { ...(c.crop || {}) }, outputs: [...(c.outputs || [])], cd: c.cd ? { ...c.cd } : c.cd,
  fx: c.fx ? JSON.parse(JSON.stringify(c.fx)) : c.fx, atem: c.atem ? JSON.parse(JSON.stringify(c.atem)) : c.atem, conv: null, probing: false });
function snapshot() {
  for (const c of S.cues) { const r = { path: c.path }; RT.forEach(k => { r[k] = c[k]; }); H.rt.set(c.id, r); }
  return { cues: S.cues.map(cloneCue), backgrounds: { ...S.backgrounds }, selId: S.selId };
}
function historyReset() { clearTimeout(H.timer); H.timer = null; H.past = []; H.future = []; H.current = snapshot(); updateUndoUi(); }
function scheduleCommit() { clearTimeout(H.timer); H.timer = setTimeout(commit, 400); }
function commit() {
  H.timer = null;
  if (!H.current) { H.current = snapshot(); return; }
  H.past.push(H.current);
  if (H.past.length > 100) H.past.shift();
  H.future = [];
  H.current = snapshot();
  updateUndoUi();
}
function restore(snap) {
  H.restoring = true;
  const now = new Map(S.cues.map(c => [c.id, c]));
  S.cues = snap.cues.map(c => {
    const n = cloneCue(c);
    const live = now.get(c.id), rt = live && live.path === c.path ? live : H.rt.get(c.id);
    if (rt && rt.path === c.path) { RT.forEach(k => { n[k] = rt[k]; }); if (rt === live) n.conv = live.conv; }
    // Fichier changé, ou analyse encore en cours au moment de l'annulation : (re)faire l'analyse
    if (n.path && (!(rt && rt.path === c.path) || (rt === live && live.probing) || (!n.meta && !n.err))) setTimeout(() => probe(n));
    return n;
  });
  S.backgrounds = { ...snap.backgrounds };
  sendBackgrounds(null);
  const keep = S.cues.some(c => c.id === S.selId) ? S.selId : (S.cues.some(c => c.id === snap.selId) ? snap.selId : (S.cues[0] && S.cues[0].id));
  S.selId = null;
  setDirty(true);
  select(keep || null);
  // Le cue à l'antenne suit l'annulation, comme il suit les modifications
  const air = playingIds();
  S.cues.forEach(c => { if (air.has(c.id)) sendCue('update', c); });
  H.restoring = false;
  updateUndoUi();
}
function undo() {
  if (!editable()) return;
  if (H.timer) commit();
  if (!H.past.length) { toast(T('Rien à annuler')); return; }
  H.future.push(H.current);
  H.current = H.past.pop();
  restore(H.current);
  toast(T('Modification annulée'));
}
function redo() {
  if (!editable()) return;
  if (!H.future.length) { toast(T('Rien à rétablir')); return; }
  H.past.push(H.current);
  H.current = H.future.pop();
  restore(H.current);
  toast(T('Modification rétablie'));
}
function updateUndoUi() {
  const u = $('btnUndo'), r = $('btnRedo');
  if (u) u.disabled = !H.past.length && !H.timer;
  if (r) r.disabled = !H.future.length;
}
function updateTitle() {
  const n = S.showPath ? baseName(S.showPath) : T('Sans titre');
  $('showName').textContent = n + (S.dirty ? ' •' : '');
  document.title = `${n}${S.dirty ? ' *' : ''} – Point Vidéo`;
}

/* ====================================================================== */
/*  Cues                                                                   */
/* ====================================================================== */
function makeCue(p) {
  const type = typeOf(p);
  if (!type) return null;
  return {
    id: uid(), name: baseName(p), path: p, type,
    fade: DEFAULT_FADE, fadeOut: 1, end: 'hold', loopMode: 'none', loopCount: 2,
    vol: 100, afIn: 0, afOut: 0, in: 0, out: 0, dur: 0,
    crop: { l: 0, r: 0, t: 0, b: 0 }, fit: 'contain', outputs: [outIds()[0]],
    fx: defFx(), atem: defAtem(), note: '', color: '',
    engine: type === 'image' ? 'image' : 'html'
  };
}

function makeSpecial(kind) {
  const base = { id: uid(), path: '', fade: 0.5, fadeOut: 1, end: 'hold', loopMode: 'none', loopCount: 2, vol: 100, afIn: 0, afOut: 0,
    in: 0, out: 0, dur: 0, crop: { l: 0, r: 0, t: 0, b: 0 }, fit: 'contain', outputs: [outIds()[0]], fx: defFx(), atem: defAtem(), note: '', color: '' };
  if (kind === 'section') return { ...base, type: 'section', engine: 'section', name: T('Nouvelle partie') };
  return { ...base, type: 'countdown', engine: 'countdown', name: T('Compte à rebours'), cd: { mode: 'duration', dur: 600, at: '', label: T('Reprise dans'), size: 'm' } };
}

function addSpecial(kind) {
  if (!editable()) return;
  const c = makeSpecial(kind);
  const i = selIndex();
  S.cues.splice(i >= 0 ? i + 1 : S.cues.length, 0, c);
  setDirty();
  select(c.id);
  if (kind === 'section') setTimeout(() => { $('fName').focus(); $('fName').select(); }, 50);
}

function addFiles(paths, atIndex) {
  if (!editable()) return;
  const cues = paths.map(makeCue).filter(Boolean);
  if (paths.length > cues.length) toast(L`${paths.length - cues.length} fichier(s) ignoré(s) : format non pris en charge`);
  if (!cues.length) return;
  const at = atIndex == null || atIndex < 0 ? S.cues.length : atIndex;
  S.cues.splice(at, 0, ...cues);
  cues.forEach(probe);
  setDirty();
  if (!selCue()) select(cues[0].id); else render();
}

// Fichier remplacé par un plus court : les points d'entrée et de sortie doivent rester dans le média
function clampInOut(c) {
  const d = c.duration;
  if (!(d > 0)) return;
  const i = c.in, o = c.out;
  if (c.in > d - 0.1) c.in = 0;
  if (c.out > d + 0.05 || (c.out > 0 && c.out <= c.in)) c.out = 0;
  if (i !== c.in || o !== c.out) toast(L`« ${c.name} » : début ou fin au-delà du fichier, réglage effacé`);
}

async function probe(c) {
  c.err = null; c.thumb = null; c.conv = null; c.playPath = null; c.converted = false; c.meta = null;
  c.engine = c.type === 'image' ? 'image' : 'html';
  if (c.type === 'image') { probeBrowser(c); return; }
  const src = c.path;
  c.probing = true;
  const info = await api.invoke('media-info', src, c.type);
  if (c.path !== src) return;
  c.probing = false;
  if (!info.exists) { c.err = NOT_FOUND; renderSoon(); return; }
  if (c.err === NOT_FOUND) c.err = null;
  if (info.ffmpeg) {
    c.meta = { w: info.w, h: info.h, fps: info.fps, duration: info.duration, hasAudio: info.hasAudio,
               alpha: info.alpha, vcodec: info.vcodec, acodec: info.acodec, pixfmt: info.pixfmt };
    if (info.duration) { c.duration = info.duration; clampInOut(c); }
  }
  c.engine = info.engine || 'html';
  if (c.engine === 'ff' && info.cached) { c.playPath = info.cached; c.engine = 'html'; c.converted = true; }
  if (c.engine === 'ff' || (info.ffmpeg && c.type === 'video')) await ffThumb(c);
  else if (!info.ffmpeg) probeBrowser(c);
  if (c.id === S.selId) { updatePreview(); updateInspector(false); }
  if (c === armedCue()) sendPreload();
  renderSoon();
}

async function ffThumb(c) {
  if (!c.meta || !c.meta.w) { renderSoon(); return; }
  const t = Math.min(1, (c.meta.duration || 0) / 3);
  const img = await api.invoke('frame-at', c.path, t, 144);
  if (img) c.thumb = img;
  renderSoon();
}

function probeBrowser(c) {
  const url = api.fileUrl(playPath(c));
  if (c.type === 'image') {
    const im = new Image();
    im.onload = () => { c.thumb = url; c.meta = { w: im.naturalWidth, h: im.naturalHeight }; renderSoon(); };
    im.onerror = () => api.invoke('exists', c.path).then(ex => { c.err = ex ? T('Image illisible') : NOT_FOUND; renderSoon(); });
    im.src = url;
    return;
  }
  // Si Chromium n'arrive pas à lire le fichier, on bascule automatiquement sur ffmpeg
  const fallback = async msg => {
    if (S.ffmpeg && c.meta && !c.playPath) { c.engine = 'ff'; await ffThumb(c); if (c.id === S.selId) updatePreview(); if (c === armedCue()) sendPreload(); return; }
    const ex = await api.invoke('exists', c.path);
    c.err = ex ? msg : NOT_FOUND;
    renderSoon();
  };
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'metadata';
  v.onloadedmetadata = () => {
    if (!c.duration) c.duration = v.duration;
    if (c.type === 'video') {
      if (!v.videoWidth) { fallback(T('Vidéo non décodable')); return; }
      v.currentTime = Math.min(1, v.duration / 3);
    } else renderSoon();
  };
  v.onseeked = () => {
    try {
      const cv = document.createElement('canvas');
      cv.width = 144; cv.height = 80;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 144, 80);
      const r = Math.min(144 / v.videoWidth, 80 / v.videoHeight);
      const w = v.videoWidth * r, h = v.videoHeight * r;
      ctx.drawImage(v, (144 - w) / 2, (80 - h) / 2, w, h);
      c.thumb = cv.toDataURL('image/jpeg', 0.7);
    } catch { /* pas de vignette */ }
    v.removeAttribute('src'); v.load();
    renderSoon();
  };
  v.onerror = () => fallback(T('Format ou codec non pris en charge'));
  v.src = url;
}

function codecLabel(c) {
  const m = c.meta || {};
  if (c.type === 'video' && m.vcodec && !['h264', 'vp8', 'vp9', 'av1'].includes(m.vcodec)) return CODEC_LABELS[m.vcodec] || m.vcodec.toUpperCase();
  if (m.acodec) return T('Audio ') + m.acodec.replace(/^pcm_/, 'PCM ').toUpperCase();
  return T('Format');
}

async function convertCue(c) {
  if (!c || c.conv || c.engine !== 'ff' || !editable()) return;
  const ok = confirm(L`« ${c.name} » (${codecLabel(c)}) est lu en direct par ffmpeg.\n\n` +
    T(`Convertir une copie en H.264 ? La lecture sera plus légère pour l'ordinateur.\n`) +
    T(`Le fichier d'origine n'est pas modifié. Le cue reste jouable pendant la conversion.`) +
    (c.meta && c.meta.alpha ? T(`\n\nAttention : la transparence (couche alpha) sera perdue.`) : ''));
  if (!ok) return;
  const src = c.path;
  // Tous les cues qui utilisent ce fichier profitent de la copie (cue dupliqué, ou recréé par une annulation)
  const same = () => S.cues.filter(x => x.path === src && x.engine === 'ff');
  same().forEach(x => { x.conv = { pct: -1 }; });
  render();
  let r;
  try { r = await api.invoke('convert', src); } catch (e) { r = { ok: false, error: e.message }; }
  const list = same();
  S.cues.forEach(x => { if (x.path === src) x.conv = null; });
  if (!list.length) { render(); return; }
  if (!r.ok) { toast(`« ${c.name} » : ${r.error}`); render(); return; }
  list.forEach(x => { x.playPath = r.out; x.engine = 'html'; x.converted = true; });
  toast(L`« ${c.name} » converti : la version H.264 sera utilisée au prochain GO`);
  render();
  const sel = selCue();
  if (sel && list.includes(sel)) { updatePreview(); updateInspector(false); }
  if (list.includes(armedCue())) sendPreload();
}

function removeCue(id) {
  if (!editable()) return;
  const i = S.cues.findIndex(c => c.id === id);
  if (i < 0) return;
  S.cues.splice(i, 1);
  setDirty();
  const n = S.cues[i] || S.cues[i - 1];
  select(n ? n.id : null);
}

function duplicateCue(id) {
  if (!editable()) return;
  const i = S.cues.findIndex(c => c.id === id);
  if (i < 0) return;
  const src = S.cues[i];
  const c = { ...src, id: uid(), name: src.name + T(' (copie)'), crop: { ...src.crop }, outputs: [...(src.outputs || [])], conv: null, probing: false, key: '',
    cd: src.cd ? { ...src.cd } : src.cd, fx: JSON.parse(JSON.stringify(src.fx)), atem: JSON.parse(JSON.stringify(src.atem)) };
  S.cues.splice(i + 1, 0, c);
  if (c.path && src.probing) probe(c);   // copié pendant l'analyse du fichier
  setDirty();
  select(c.id);
}

async function replaceFile(c) {
  if (!c || !editable()) return;
  const [p] = await api.invoke('open-media', { single: true });
  if (!p) return;
  const t = typeOf(p);
  if (!t) { toast(T('Format non pris en charge')); return; }
  c.path = p; c.type = t; c.duration = 0;
  setDirty();
  await probe(c);
  render(); updateInspector(); updatePreview(); sendPreload();
}

function moveCue(id, toIndex) {
  if (!editable()) return;
  const from = S.cues.findIndex(c => c.id === id);
  if (from < 0) return;
  const [c] = S.cues.splice(from, 1);
  if (toIndex > from) toIndex--;
  S.cues.splice(toIndex, 0, c);
  setDirty();
  render();
}

/* ====================================================================== */
/*  Liste                                                                  */
/* ====================================================================== */
let renderPending = false;
function renderSoon() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => { renderPending = false; render(); updateInspector(false); });
}

function playingIds() {
  const ids = new Set();
  for (const id of outIds()) { const s = S.outs[id]; if (s && s.cueId) ids.add(s.cueId); }
  return ids;
}

function badges(c) {
  let b = '';
  if (c.conv) {
    const pct = c.conv.pct;
    const txt = pct < 0 ? T('Conversion H.264 en attente…') : L`Conversion H.264… ${pct}%`;
    b += `<span class="convtxt">${esc(txt)}</span><div class="convbar"><div style="width:${Math.max(0, pct)}%"></div></div>`;
    return { inline: c.engine === 'ff' ? `<span class="badge warn" title="${T("Lu en direct par ffmpeg")}">${esc(codecLabel(c))}</span>` : '', below: b };
  }
  let inline = '';
  if (c.engine === 'ff') inline += `<span class="badge warn" data-conv="1" title="${T("Lu en direct par ffmpeg : plus gourmand en processeur.\nCliquer pour convertir une copie en H.264.")}">${esc(codecLabel(c))}${T(", lecture directe")}</span>`;
  if (c.converted) inline += `<span class="badge ok" title="${T("Lu depuis la copie H.264 convertie")}">${T("H.264 converti")}</span>`;
  if (c.engine === 'ff' && c.meta && c.meta.alpha) inline += `<span class="badge info" title="${T("Transparence conservée")}">Alpha</span>`;
  const cr = c.crop || {};
  if (cr.l || cr.r || cr.t || cr.b) inline += `<span class="badge info" title="${T("Recadré")}">${T("Recadré")}</span>`;
  if (fxActive(c) && c.type !== 'image') inline += `<span class="badge info" title="${T("Égaliseur ou compresseur actif")}">${[c.fx.eq.on && 'EQ', c.fx.comp.on && 'Comp'].filter(Boolean).join(' + ')}</span>`;
  if (atemOn() && c.atem && (c.atem.start.on || c.atem.end.on)) inline += `<span class="badge info" title="${mx(T("Envoie des commandes à l'ATEM"))}">${isGs() ? 'GoStream' : 'ATEM'}</span>`;
  return { inline, below: '' };
}

const capture = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch {} };

// Met à jour la liste sans tout reconstruire : seules les lignes qui changent sont remplacées
const tpl = document.createElement('template');
function patchChildren(box, htmls) {
  const old = new Map();
  for (const el of box.children) old.set(el.dataset.id, el);
  htmls.forEach((html, i) => {
    const m = /data-id="([^"]+)"/.exec(html);
    const id = m ? m[1] : String(i);
    let el = old.get(id);
    if (!el || el._html !== html) {
      tpl.innerHTML = html.trim();
      const n = tpl.content.firstElementChild;
      n._html = html;
      if (el) el.replaceWith(n);
      el = n;
    }
    old.delete(id);
    const at = box.children[i];
    if (at !== el) box.insertBefore(el, at || null);
  });
  while (box.children.length > htmls.length) box.lastElementChild.remove();
}

const listSig = () => S.cues.map(c => c.id).join(',');
function render() {
  S.renderedSig = listSig();
  $('emptyHint').hidden = S.cues.length > 0;
  const playing = playingIds();
  const split = isSplit();
  const cols = split ? 9 : 8;
  patchChildren($('cueBody'), S.cues.map(c => {
    const colorBar = c.color && COLORS[c.color] ? `<span class="cbar" style="background:${COLORS[c.color]}"></span>` : '';
    const note = c.note ? `<span class="notetxt">${esc(c.note)}</span>` : '';
    if (c.type === 'section') {
      return `<tr data-id="${c.id}" draggable="true" class="section">
        <td colspan="${cols + 1}">${colorBar}<span class="sectitle" style="${c.color ? 'color:' + COLORS[c.color] : ''}">${esc(c.name)}</span>${note}</td></tr>`;
    }
    const cls = c.err ? 'bad' : '';
    let thumb;
    if (c.type === 'countdown') thumb = `<div class="ph cd">${c.cd.mode === 'clock' ? esc(c.cd.at || '--:--') : fmt(c.cd.dur)}</div>`;
    else {
      const icon = c.type === 'audio' ? '♪' : c.type === 'image' ? '▣' : '▶';
      thumb = c.thumb ? `<img src="${esc(c.thumb)}" alt="">` : `<div class="ph">${icon}</div>`;
    }
    const d = effDuration(c);
    const dur = c.type === 'countdown' && c.cd.mode === 'clock' ? L`à ${esc(c.cd.at || '?')}` : d ? fmt(d) : (c.type === 'image' ? '∞' : (c.err ? '—' : '…'));
    const still = c.type === 'image' || c.type === 'countdown';
    const vol = still ? '—' : c.vol + '%';
    const loop = still || c.loopMode === 'none' ? '—' : c.loopMode === 'infinite' ? '∞' : '×' + c.loopCount;
    const end = !still && c.loopMode === 'infinite' ? '—' : END_LABELS[c.end] || '';
    const b = badges(c);
    const outs = split ? targetsFor(c).map(id => `<span class="outtag" title="${esc(outName(id))}">${shortOut(id)}</span>`).join('') : '';
    return `<tr data-id="${c.id}" draggable="true" class="${cls}">
      <td class="num">${colorBar}${cueNum(c)}</td><td class="th">${thumb}</td>
      <td class="name"><span class="title">${esc(c.name)}</span>${c.key ? `<span class="keyb" title="${T("Touche de lancement")}">${esc(c.key)}</span>` : ''}${b.inline}${c.err ? `<span class="errtxt">${esc(c.err)}</span>` : ''}${note}${b.below}<div class="prog"><div></div></div></td>
      <td class="col-out">${outs}</td>
      <td>${dur}</td><td>${c.fade > 0 ? (+c.fade).toFixed(1) + ' s' : 'Cut'}</td><td>${loop}</td><td>${end}</td><td>${vol}</td></tr>`;
  }));
  const s = armedCue();
  setT($('nextName'), s ? `${cueNum(s)}. ${s.name}` + (split ? L`, sur ${targetsFor(s).map(outName).join(T(' et '))}` : '') : T('aucun'));
  setT($('nextNote'), s && s.note ? s.note : '');
  $('cueTable').hidden = S.view !== 'list';
  $('padGrid').hidden = S.view !== 'pads';
  if (S.view === 'pads') renderPads(playing);
  syncStates(playing);
  updateProgram();
}

// Sélection et lecture : simples changements de classe sur les lignes concernées
function syncStates(playing = playingIds()) {
  const box = S.view === 'pads' ? $('padGrid') : $('cueBody');
  for (const el of box.children) {
    const id = el.dataset.id;
    const sel = id === S.selId, pl = playing.has(id);
    if (el.classList.contains('sel') !== sel) el.classList.toggle('sel', sel);
    if (el.classList.contains('playing') !== pl) el.classList.toggle('playing', pl);
  }
}

const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
function renderPads(playing) {
  const split = isSplit();
  patchChildren($('padGrid'), S.cues.map(c => {
    if (c.type === 'section') {
      return `<div class="padsec" data-id="${c.id}" style="${c.color ? 'color:' + COLORS[c.color] : ''}">${esc(c.name)}</div>`;
    }
    const n = cueNum(c);
    const cls = ['pad', c.err ? 'bad' : '', c.thumb ? '' : 'noimg'].join(' ');
    const d = effDuration(c);
    const still = c.type === 'image' || c.type === 'countdown';
    const loop = !still && c.loopMode === 'infinite' ? T('boucle') : (!still && c.loopMode === 'count' ? '×' + c.loopCount : '');
    const kind = c.type === 'countdown' ? (c.cd.mode === 'clock' ? T('jusqu\'à ') + (c.cd.at || '?') : T('compte à rebours')) : (c.type === 'image' ? 'image' : '');
    const meta = [d ? fmt(d) : '', kind, loop, split ? targetsFor(c).map(shortOut).join('+') : '',
      c.engine === 'ff' ? '<span class="pwarn">' + esc(codecLabel(c)) + '</span>' : ''].filter(Boolean).join('<span>/</span>');
    return `<button class="${cls}" data-id="${c.id}" title="${esc(c.name)}${c.note ? ' : ' + esc(c.note) : ''}">
      ${c.thumb ? `<img class="pthumb" src="${esc(c.thumb)}" alt="">` : ''}<span class="pshade"></span><span class="ptally"></span>
      ${c.color ? `<span class="pcolor" style="background:${COLORS[c.color]}"></span>` : ''}
      <span class="pnum" title="${n <= 10 ? T('Touche ') + PAD_KEYS[n - 1] : ''}">${n}</span>${c.key ? `<span class="pkey">${esc(c.key)}</span>` : ''}
      <span class="pedit" data-edit="1" title="${T("Sélectionner pour régler")}">✎</span>
      <span class="pname">${esc(c.name)}</span><span class="pmeta">${meta}</span><span class="pprog"><i></i></span></button>`;
  }));
}

function setView(v) {
  S.view = v === 'pads' ? 'pads' : 'list';
  try { localStorage.setItem('view', S.view); } catch {}
  $('viewList').classList.toggle('on', S.view === 'list');
  $('viewPads').classList.toggle('on', S.view === 'pads');
  render();
}
$('viewList').onclick = () => setView('list');
$('viewPads').onclick = () => setView('pads');
$('padGrid').addEventListener('click', e => {
  const sec = e.target.closest('.padsec');
  if (sec) { select(sec.dataset.id); return; }
  const pad = e.target.closest('.pad');
  if (!pad) return;
  const c = cueById(pad.dataset.id);
  if (!c) return;
  if (e.target.closest('[data-edit]')) { select(c.id); return; }
  goCue(c, false);
});

function scrollToSel() {
  const tr = document.querySelector(S.view === 'pads' ? `#padGrid [data-id="${S.selId}"]` : `#cueBody tr[data-id="${S.selId}"]`);
  if (tr) tr.scrollIntoView({ block: 'nearest' });
}

/* ====================================================================== */
/*  Sélection / preview / inspecteur                                       */
/* ====================================================================== */
// Quand on parcourt les cues, le préchargement et l'aperçu attendent que la sélection se pose
let preloadTimer = null, previewTimer = null;
function select(id) {
  // Un champ du cue précédent encore actif est validé (et quitté) avant de changer de cue :
  // sinon sa modification, ou la barre Espace, partirait sur le nouveau cue
  if (id !== S.selId) {
    const a = document.activeElement;
    if (a && a !== document.body && a.closest && a.closest('#sidePane') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
    pvLive = null;
  }
  S.selId = id;
  if (!$('fxModal').hidden) setTimeout(renderFx);
  if (!$('atemModal').hidden) setTimeout(renderAtemModal);
  if (cropEdit) toggleCropEdit(false);
  // Cue ajouté, supprimé ou déplacé : la liste est redessinée tout de suite
  if (S.renderedSig !== listSig()) render();
  syncStates();
  const s = armedCue();
  setT($('nextName'), s ? `${cueNum(s)}. ${s.name}` + (isSplit() ? L`, sur ${targetsFor(s).map(outName).join(T(' et '))}` : '') : T('aucun'));
  setT($('nextNote'), s && s.note ? s.note : '');
  const c = selCue();
  setT($('pvName'), c ? c.name : '');
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { updateInspector(); updatePreview(); }, 100);
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(sendPreload, 180);
  scrollToSel();
}

function sendPreload() {
  const c = armedCue();   // le prochain GO, y compris quand une partie (séparateur) est sélectionnée
  if (c && isPlayable(c) && !c.probing && c.err !== NOT_FOUND) sendCue('preload', c);
}

let pvPath = null, scrubTimer = null, pvFrameFor = null, pvLive = null;
// Aperçu en image fixe (extraite par ffmpeg en arrière-plan) : pas de décodeur vidéo ouvert à chaque sélection,
// donc rien qui puisse faire saccader la sortie. La vraie vidéo se charge seulement sur demande.
const stillPreview = c => !!(c && c.type === 'video' && c.meta && c.meta.w && pvLive !== c.id);
function updatePreview() {
  const c = selCue();
  const v = $('pvVideo'), im = $('pvImg');
  $('pvName').textContent = c ? c.name : '';
  const ffVideo = stillPreview(c);
  $('pvScrubRow').hidden = !ffVideo;
  const canLive = !!(c && c.type === 'video' && c.engine === 'html' && c.meta && c.meta.w);
  $('pvModeRow').hidden = !canLive;
  $('btnPvLive').textContent = pvLive === (c && c.id) ? T('Revenir à l\'image fixe') : T('Lire l\'aperçu');
  $('pvEmpty').textContent = T('Aucun cue sélectionné');
  $('pvEmpty').style.display = c ? 'none' : 'grid';
  if (!c) { v.pause(); v.removeAttribute('src'); v.load(); v.style.display = im.style.display = 'none'; pvPath = null; updateCropOverlay(); return; }
  if (c.type === 'countdown' || c.type === 'section') {
    v.pause(); v.style.display = im.style.display = 'none'; pvPath = null;
    $('pvEmpty').textContent = c.type === 'section' ? L`Séparateur : ${c.name}`
      : `${c.cd.label || ''} ${c.cd.mode === 'clock' ? T('jusqu\'à ') + (c.cd.at || '?') : fmt(c.cd.dur)}`.trim() + (S.backgrounds[outIds()[0]] ? T(', sur l\'image de fond') : '');
    $('pvEmpty').style.display = 'grid';
    updateCropOverlay();
    return;
  }
  if (c.type === 'image') {
    v.pause(); v.style.display = 'none'; pvPath = null;
    im.src = api.fileUrl(c.path); im.style.display = 'block';
  } else if (ffVideo || c.engine === 'ff') {
    v.pause(); v.style.display = 'none';
    if (pvPath) { v.removeAttribute('src'); v.load(); pvPath = null; }
    if (ffVideo) {
      im.style.display = 'block';
      const sc = $('pvScrub');
      sc.max = String(c.meta.duration || 0);
      // Vignette tout de suite ; image nette seulement quand la sélection est posée
      if (pvFrameFor !== c.id) { sc.value = String(c.in || 0); pvFrameFor = c.id; if (c.thumb) im.src = c.thumb; else im.removeAttribute('src'); }
      requestFrame(c, num(sc.value), 700);
    } else {
      im.style.display = 'none';
      $('pvEmpty').textContent = T('Son lu par ffmpeg — pas d\'aperçu');
      $('pvEmpty').style.display = 'grid';
    }
  } else {
    im.style.display = 'none';
    v.style.display = 'block';
    if (pvPath !== playPath(c)) {
      v.src = api.fileUrl(playPath(c));
      v.addEventListener('loadedmetadata', () => { v.currentTime = c.in || 0; updateCropOverlay(); }, { once: true });
    } else { v.pause(); v.currentTime = c.in || 0; }
    pvPath = playPath(c);
  }
  updateCropOverlay();
}

const frameCache = new Map();
function requestFrame(c, t, delay = 110, width = 640) {
  $('pvScrubT').textContent = fmtCs(t);
  clearTimeout(scrubTimer);
  const key = c.path + '@' + t.toFixed(2) + '@' + width;
  if (frameCache.has(key)) { $('pvImg').src = frameCache.get(key); return; }
  scrubTimer = setTimeout(async () => {
    const img = await api.invoke('frame-at', c.path, t, width);
    if (!img) return;
    frameCache.set(key, img);
    if (frameCache.size > 60) frameCache.delete(frameCache.keys().next().value);
    if (selCue() === c && stillPreview(c)) $('pvImg').src = img;
  }, delay);
}
$('btnPvLive').onclick = () => {
  const c = selCue();
  if (!c) return;
  const t = num($('pvScrub').value);
  pvLive = pvLive === c.id ? null : c.id;
  updatePreview();
  if (pvLive === c.id) {
    const v = $('pvVideo');
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; }, { once: true });
  } else { $('pvScrub').value = String(t); requestFrame(c, t); }
};
let scrubLast = 0;
$('pvScrub').addEventListener('input', e => {
  const c = selCue(); if (!c) return;
  const now = performance.now(), t = num(e.target.value);
  $('pvScrubT').textContent = fmtCs(t);
  if (now - scrubLast < 250) return;
  scrubLast = now;
  requestFrame(c, t, 0, 320);
});
$('pvScrub').addEventListener('change', e => { const c = selCue(); if (c) requestFrame(c, num(e.target.value), 60); });
// Aperçu : son coupé en permanence (muet + volume à 0), quoi qu'il arrive
$('pvVideo').volume = 0;
$('pvVideo').setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback');
$('pvVideo').disablePictureInPicture = true;
$('pvVideo').addEventListener('volumechange', e => { if (!e.target.muted || e.target.volume) { e.target.muted = true; e.target.volume = 0; } });
$('pvImg').addEventListener('load', updateCropOverlay);

function previewTime() {
  const c = selCue();
  if (stillPreview(c)) return num($('pvScrub').value);
  // Pas d'aperçu vidéo (son lu par ffmpeg…) : position réglée à distance, sinon le début du cue
  if ($('pvVideo').style.display === 'none') return c && S.pvRemote && S.pvRemote.id === c.id ? S.pvRemote.t : (c && c.in) || 0;
  return $('pvVideo').currentTime || 0;
}

// Déplace la tête de lecture de l'aperçu (télécommande : molette « timeline du cue »)
function setPreviewTime(t) {
  const c = selCue(); if (!c) return;
  if (stillPreview(c)) {
    $('pvScrub').value = String(t);
    $('pvScrubT').textContent = fmtCs(t);
    requestFrame(c, t, 120, 640);
  } else if ($('pvVideo').style.display !== 'none') {
    const v = $('pvVideo'); v.pause(); v.currentTime = t;
  }
  S.pvRemote = { id: c.id, t };
}

function updateCropOverlay() {
  const c = selCue(), o = $('pvCrop');
  const cr = c && c.crop;
  if (!c || !cr || c.type === 'audio' || c.type === 'countdown' || c.type === 'section' || (!cropEdit && !(cr.l || cr.r || cr.t || cr.b))) { o.hidden = true; return; }
  let nw = 0, nh = 0;
  if (c.type === 'image') { nw = $('pvImg').naturalWidth; nh = $('pvImg').naturalHeight; }
  else if (c.meta && c.meta.w) { nw = c.meta.w; nh = c.meta.h; }
  else { nw = $('pvVideo').videoWidth; nh = $('pvVideo').videoHeight; }
  if (!nw || !nh) { o.hidden = true; return; }
  const box = $('pvBox'), W = box.clientWidth, H = box.clientHeight;
  const s = Math.min(W / nw, H / nh), dw = nw * s, dh = nh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  S.pvRect = { dw, dh };
  o.style.left = dx + dw * cr.l / 100 + 'px';
  o.style.top = dy + dh * cr.t / 100 + 'px';
  o.style.width = Math.max(0, dw * (1 - (cr.l + cr.r) / 100)) + 'px';
  o.style.height = Math.max(0, dh * (1 - (cr.t + cr.b) / 100)) + 'px';
  o.hidden = false;
}

function updateInspector(full = true) {
  const c = selCue();
  const kind = c ? c.type : 'none';
  $('inspector').className = 'panel k-' + kind + (c ? '' : ' disabled');
  if (!c) { $('fPath').textContent = ''; return; }
  if (c.type === 'countdown') {
    $('lblCdDur').style.display = c.cd.mode === 'clock' ? 'none' : '';
    $('lblCdAt').style.display = c.cd.mode === 'clock' ? '' : 'none';
  }
  const isImg = c.type === 'image', isAudio = c.type === 'audio';
  document.querySelectorAll('#inspector .av').forEach(el => { el.style.display = isImg ? 'none' : ''; });
  document.querySelectorAll('#inspector .visual').forEach(el => { el.style.display = isAudio ? 'none' : ''; });
  document.querySelectorAll('#inspector .vid-only').forEach(el => { el.style.visibility = isImg ? 'hidden' : ''; });
  const loopMode = isImg ? 'none' : c.loopMode;
  $('lblDur').style.display = isImg ? '' : 'none';
  $('lblLoopCount').style.display = loopMode === 'count' ? '' : 'none';
  $('lblEnd').style.display = loopMode === 'infinite' ? 'none' : '';
  $('lblFadeOut').style.display = c.end === 'black' && loopMode !== 'infinite' ? '' : 'none';
  $('btnSetIn').disabled = $('btnSetOut').disabled = $('btnClearIO').disabled = isImg;
  $('outPick').hidden = !isSplit();
  $('atemPick').hidden = !atemOn();
  setT($('atemSummary'), atemSummary(c));
  let p = c.path || (c.type === 'countdown' ? T('Compte à rebours, sans fichier') : '');
  if (c.converted) p += L`\n→ lu depuis la copie H.264 : ${c.playPath}`;
  else if (c.engine === 'ff') p += L`\n→ lecture directe ffmpeg (${codecLabel(c)})`;
  if (c.meta && c.meta.w) p += `\n${c.meta.w}×${c.meta.h}${c.meta.fps ? ', ' + (+c.meta.fps).toFixed(2).replace(/\.00$/, '') + ' i/s' : ''}`;
  if (c.err) p += `\n${c.err}`;
  setT($('fPath'), p);
  if (!full) return;
  setV($('fName'), c.name);
  setV($('fNote'), c.note || '');
  if (document.activeElement !== $('fKey')) setV($('fKey'), c.key || '');
  $('fColors').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.color || '') === (c.color || '')));
  if (c.type === 'countdown') {
    setV($('cdMode'), c.cd.mode); setV($('cdDur'), fmt(c.cd.dur)); setV($('cdAt'), c.cd.at || '');
    setV($('cdLabel'), c.cd.label || ''); setV($('cdSize'), c.cd.size || 'm');
  }
  setV($('fFade'), c.fade);
  setV($('fFadeOut'), c.fadeOut);
  setV($('fLoop'), loopMode);
  setV($('fLoopCount'), c.loopCount);
  setV($('fEnd'), c.end);
  setV($('fVol'), c.vol);
  setT($('fVolVal'), c.vol + '%');
  setV($('fAfIn'), c.afIn);
  setV($('fAfOut'), c.afOut);
  setV($('fIn'), c.in || 0);
  setV($('fOut'), c.out || 0);
  setV($('fDur'), c.dur || 0);
  setV($('fFit'), c.fit || 'contain');
  setV($('fCropL'), c.crop.l); setV($('fCropR'), c.crop.r); setV($('fCropT'), c.crop.t); setV($('fCropB'), c.crop.b);
  const t = targetsFor(c);
  const oc = S.config.outputs.map(o =>
    `<label><input type="checkbox" value="${o.id}" ${t.includes(o.id) ? 'checked' : ''}> ${esc(o.name)}</label>`).join('');
  if ($('outChecks')._html !== oc) { $('outChecks').innerHTML = oc; $('outChecks')._html = oc; }
}

// Applique un changement : sauvegarde, rafraîchit, met à jour preload et lecture en cours
function cueChanged(c) {
  setDirty();
  render();
  if (c === armedCue()) sendPreload();
  if (playingIds().has(c.id)) sendCue('update', c);
}

function bindField(id, apply, evt = 'change') {
  $(id).addEventListener(evt, () => {
    const c = selCue();
    if (!c) return;
    apply(c, $(id).value);
    cueChanged(c);
    updateInspector(id !== 'fName');
  });
}
bindField('fName', (c, v) => { c.name = v.trim() || T('Sans nom'); }, 'input');
bindField('fNote', (c, v) => { c.note = v.slice(0, 300); }, 'input');
const parseMs = v => { const m = /^\s*(?:(\d+):)?(\d+)(?::(\d+))?\s*$/.exec(v || ''); if (!m) return null;
  return m[3] !== undefined ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : (m[1] !== undefined ? (+m[1]) * 60 + (+m[2]) : (+m[2]) * 60); };
bindField('cdMode', (c, v) => { c.cd = { ...c.cd, mode: v }; });
bindField('cdDur', (c, v) => { const t = parseMs(v); if (t != null) c.cd = { ...c.cd, dur: Math.min(86399, t) }; else toast(T('Durée attendue au format minutes:secondes, ex. 10:00')); });
bindField('cdAt', (c, v) => { c.cd = { ...c.cd, at: v }; });
bindField('cdLabel', (c, v) => { c.cd = { ...c.cd, label: v.slice(0, 80) }; }, 'input');
bindField('cdSize', (c, v) => { c.cd = { ...c.cd, size: v }; });
$('fColors').innerHTML = ['', ...Object.keys(COLORS)].map(k => `<button data-color="${k}" class="${k ? '' : 'none'}" title="${k ? k : T('Aucune couleur')}" style="${k ? 'background:' + COLORS[k] : ''}"></button>`).join('');
$('fColors').addEventListener('click', e => {
  const b = e.target.closest('button'); const c = selCue();
  if (!b || !c) return;
  c.color = b.dataset.color || '';
  cueChanged(c); updateInspector();
});
bindField('fFade', (c, v) => { c.fade = Math.min(30, num(v, 0)); });
bindField('fFadeOut', (c, v) => { c.fadeOut = Math.min(30, num(v, 0)); });
bindField('fLoop', (c, v) => { c.loopMode = v; if (v === 'count' && !(c.loopCount >= 2)) c.loopCount = 2; });
bindField('fLoopCount', (c, v) => { c.loopCount = Math.max(2, Math.min(999, Math.round(num(v, 2)))); });
bindField('fEnd', (c, v) => { c.end = v; });
bindField('fVol', (c, v) => { c.vol = Math.min(200, Math.round(num(v, 100))); $('fVolVal').textContent = c.vol + '%'; }, 'input');
bindField('fAfIn', (c, v) => { c.afIn = Math.min(60, num(v, 0)); });
bindField('fAfOut', (c, v) => { c.afOut = Math.min(60, num(v, 0)); });
bindField('fIn', (c, v) => {
  c.in = num(v, 0);
  if (c.duration > 0 && c.in > c.duration - 0.1) { c.in = Math.max(0, Math.round((c.duration - 0.1) * 100) / 100); toast(T('Le début ne peut pas dépasser la durée du média')); }
  if (c.out > 0 && c.out <= c.in) { c.out = 0; toast(T('La fin doit être après le début')); }
});
bindField('fOut', (c, v) => {
  c.out = num(v, 0);
  if (c.duration > 0 && c.out >= c.duration) c.out = 0;
  if (c.out > 0 && c.out <= c.in) { c.out = 0; toast(T('La fin doit être après le début')); }
});
bindField('fDur', (c, v) => { c.dur = num(v, 0); });
bindField('fFit', (c, v) => { c.fit = v; });
['L', 'R', 'T', 'B'].forEach(k => bindField('fCrop' + k, (c, v) => {
  c.crop = { ...c.crop, [k.toLowerCase()]: Math.min(90, num(v, 0)) };
  updateCropOverlay();
}));
$('btnCropReset').onclick = () => {
  const c = selCue(); if (!c) return;
  c.crop = { l: 0, r: 0, t: 0, b: 0 }; c.fit = 'contain';
  updateInspector(); updateCropOverlay(); cueChanged(c);
};
$('outChecks').addEventListener('change', () => {
  const c = selCue(); if (!c) return;
  const ids = [...document.querySelectorAll('#outChecks input:checked')].map(i => i.value);
  if (!ids.length) { toast(T('Un cue doit avoir au moins une sortie')); updateInspector(); return; }
  c.outputs = ids;
  cueChanged(c);
});

$('btnSetIn').onclick = () => {
  const c = selCue(); if (!c) return;
  c.in = Math.round(previewTime() * 100) / 100;
  if (c.duration > 0 && c.in > c.duration - 0.1) { c.in = Math.max(0, Math.round((c.duration - 0.1) * 100) / 100); toast(T('Le début ne peut pas dépasser la durée du média')); }
  if (c.out > 0 && c.out <= c.in) c.out = 0;
  updateInspector(); cueChanged(c);
};
$('btnSetOut').onclick = () => {
  const c = selCue(); if (!c) return;
  const t = Math.round(previewTime() * 100) / 100;
  if (t <= (c.in || 0)) { toast(T('La fin doit être après le début')); return; }
  c.out = c.duration > 0 && t >= c.duration - 0.01 ? 0 : t;
  updateInspector(); cueChanged(c);
};
$('btnClearIO').onclick = () => {
  const c = selCue(); if (!c) return;
  c.in = 0; c.out = 0;
  pvFrameFor = null;
  updateInspector(); updatePreview(); cueChanged(c);
};
$('btnRemove').onclick = () => { const c = selCue(); if (c) removeCue(c.id); };
$('btnDup').onclick = () => { const c = selCue(); if (c) duplicateCue(c.id); };
$('btnReplace').onclick = () => replaceFile(selCue());

/* ---------- Cadrage à la souris dans la preview ---------- */
let cropEdit = false, cropDrag = null, cropSent = 0;
function toggleCropEdit(on) {
  const c = selCue();
  cropEdit = on === undefined ? !cropEdit : !!on;
  if (cropEdit && (!c || !['video', 'image'].includes(c.type) || !editable())) cropEdit = false;
  $('pvBox').classList.toggle('cropping', cropEdit);
  $('pvVideo').controls = !cropEdit;
  $('btnCropEdit').classList.toggle('on', cropEdit);
  $('btnCropEdit').textContent = cropEdit ? T('Terminer le cadrage') : T('Cadrer à la souris');
  updateCropOverlay();
}
$('btnCropEdit').onclick = () => toggleCropEdit();
$('pvCrop').addEventListener('pointerdown', e => {
  const c = selCue();
  if (!cropEdit || !c || !S.pvRect) return;
  e.preventDefault();
  capture($('pvCrop'), e);
  cropDrag = { mode: e.target.dataset.h || 'move', x0: e.clientX, y0: e.clientY, c0: { ...c.crop } };
});
$('pvCrop').addEventListener('pointermove', e => {
  const c = selCue();
  if (!cropDrag || !c) return;
  const dx = (e.clientX - cropDrag.x0) / S.pvRect.dw * 100, dy = (e.clientY - cropDrag.y0) / S.pvRect.dh * 100;
  const k = { ...cropDrag.c0 }, m = cropDrag.mode, MIN = 5;
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (m === 'move') {
    const nl = cl(k.l + dx, 0, k.l + k.r), nt = cl(k.t + dy, 0, k.t + k.b);
    k.r = k.r - (nl - k.l); k.l = nl; k.b = k.b - (nt - k.t); k.t = nt;
  } else {
    if (m.includes('w')) k.l = cl(cropDrag.c0.l + dx, 0, 100 - k.r - MIN);
    if (m.includes('e')) k.r = cl(cropDrag.c0.r - dx, 0, 100 - k.l - MIN);
    if (m.includes('n')) k.t = cl(cropDrag.c0.t + dy, 0, 100 - k.b - MIN);
    if (m.includes('s')) k.b = cl(cropDrag.c0.b - dy, 0, 100 - k.t - MIN);
  }
  for (const x of ['l', 'r', 't', 'b']) k[x] = Math.round(k[x] * 10) / 10;
  c.crop = k;
  $('fCropL').value = k.l; $('fCropR').value = k.r; $('fCropT').value = k.t; $('fCropB').value = k.b;
  updateCropOverlay();
  const now = performance.now();
  if (now - cropSent > 90 && playingIds().has(c.id)) { cropSent = now; sendCue('update', c); }
});
const cropEnd = () => { const c = selCue(); if (cropDrag) { cropDrag = null; if (c) cueChanged(c); } };
$('pvCrop').addEventListener('pointerup', cropEnd);
$('pvCrop').addEventListener('pointercancel', cropEnd);

/* ====================================================================== */
/*  Transport                                                              */
/* ====================================================================== */
function goCue(c, advance = true, fromPeer = false) {
  if (!c || !isPlayable(c)) return;
  // Anti-rafale : un même cue relancé en moins de 0,3 s (double appui, contrôleur qui rebondit) est ignoré
  const now = performance.now();
  S.goAt = S.goAt || {};
  if (now - (S.goAt[c.id] || 0) < 300) return;
  S.goAt[c.id] = now;
  const seq = S.goSeq = (S.goSeq || 0) + 1;
  if (c.err === NOT_FOUND) {
    // Disque ou clé USB rebranché depuis : le fichier est peut-être revenu
    api.invoke('exists', c.path).then(async ex => {
      if (!ex) { toast(L`« ${c.name} » : fichier introuvable`); return; }
      await probe(c);
      if (c.err || S.goSeq !== seq || !S.cues.includes(c)) return;
      S.goAt[c.id] = 0; goCue(c, advance, fromPeer);
    });
    return;
  }
  if (c.probing) { toast(L`« ${c.name} » : analyse du fichier en cours…`); return; }
  const targets = targetsFor(c);
  targets.forEach((id, i) => api.toOutput([id], { type: 'go', cue: wire(c, i > 0) }));
  S.focusOut = targets[0];
  S.atemEndDone.delete(c.id);
  if (atemOn() && peerRole() !== 'backup' && c.atem && c.atem.start.on) runAtem(c.atem.start);
  if (!fromPeer) peerTell({ type: 'go', cueId: c.id });
  document.body.classList.add('live');
  const ni = nextPlayableIndex(S.cues.indexOf(c));
  if (advance && ni >= 0) select(S.cues[ni].id); else render();
}

function go() {
  const now = performance.now();
  if (now - S.lastGo < 250) return;
  S.lastGo = now;
  goCue(armedCue());
}

const blackFade = () => num($('fBlackFade').value, 1);
function toBlack(cut, only, fade) {
  for (const id of (only || outIds())) { const st = S.outs[id]; if (st && st.cueId) fireAtemEnd(st.cueId); }
  const f = fade ?? (cut ? 0 : blackFade());
  api.toOutput(only || null, { type: 'black', fade: f });
  peerTell({ type: 'black', fade: f, only: only || null });
}
function togglePause() {
  const any = outIds().some(id => { const s = S.outs[id]; return s && s.cueId && !s.paused && !s.ended; });
  api.toOutput(null, { type: 'pause', paused: any });
  peerTell({ type: 'pause', paused: any });
}

$('btnGo').onclick = go;
$('btnPause').onclick = togglePause;
$('btnBlack').onclick = () => toBlack(false);
$('btnCut').onclick = () => toBlack(true);

function statusInfo(m) {
  // Calcule temps restant / état d'un statut de sortie
  if (!m || !m.cueId) return null;
  const hasDur = m.duration > 0;
  const finite = m.passes !== -1;
  const n = finite ? (m.passes || 1) : 1;
  const rem = hasDur ? (finite ? (n - m.pass - 1) * m.duration + (m.duration - m.time) : m.duration - m.time) : NaN;
  let state = '';
  if (m.ended) state = T('Figé');
  else if (m.paused) state = T('En pause');
  else if (m.passes === -1) state = T('Boucle infinie');
  else if (n > 1) state = L`Boucle ${m.pass + 1} sur ${n}`;
  const pct = hasDur ? Math.min(100, (m.time / m.duration) * 100) : 0;
  const cls = m.passes === -1 ? 'loop' : (hasDur && !m.ended && rem <= 5 ? 'crit' : (hasDur && !m.ended && rem <= 10 ? 'warn' : ''));
  return { hasDur, rem, state, pct, cls };
}

function focusOutId() {
  const ids = outIds();
  if (isSplit() && S.focusOut && ids.includes(S.focusOut)) return S.focusOut;
  return ids[0];
}

let progFrame = 0;
function scheduleProgram() { if (!progFrame) progFrame = requestAnimationFrame(() => { progFrame = 0; updateProgram(); }); }
function updateProgram() {
  const fo = focusOutId();
  const m = S.outs[fo];
  const anyLive = outIds().some(id => S.outs[id] && S.outs[id].cueId);
  if (document.body.classList.contains('live') !== anyLive) document.body.classList.toggle('live', anyLive);
  setT($('pgOut'), isSplit() ? outName(fo) : '');
  const r = $('pgRemain');
  const info = statusInfo(m);
  if (!info) {
    setT($('pgName'), S.bgOn && S.backgrounds[fo] ? T('Image de fond') : T('Noir'));
    setT($('pgState'), '');
    setBar($('pgFill'), 0);
    setT($('pgElapsed'), '00:00'); setT($('pgDuration'), '00:00');
    setT(r, '--:--');
    setCls(r, '');
  } else {
    const c = cueById(m.cueId);
    setT($('pgName'), c ? c.name : T('(cue supprimé)'));
    setT(r, info.hasDur ? fmtRemain(info.rem) : fmt(m.time));
    setT($('pgElapsed'), fmt(m.time));
    setT($('pgDuration'), info.hasDur ? fmt(m.duration) : '∞');
    if (!seekDrag) setBar($('pgFill'), info.pct / 100);
    setT($('pgState'), info.state);
    setCls(r, info.cls || '');
  }
  // Barres de progression dans la liste et les pads
  for (const id of outIds()) {
    const st = S.outs[id], i = statusInfo(st);
    if (!i) continue;
    setBar(document.querySelector(`#cueBody tr[data-id="${st.cueId}"] .prog > div`), i.pct / 100);
    setBar(document.querySelector(`#padGrid .pad[data-id="${st.cueId}"] .pprog i`), i.pct / 100);
  }
  updateTiles();
  sendStage();
}

/* ---------- Avancer dans le cue en cours (mode édition) ---------- */
let seekDrag = false, seekLast = 0;
function seekAt(e, final) {
  const m = S.outs[focusOutId()];
  if (S.locked || !m || !m.cueId || !(m.duration > 0)) return;
  const r = $('pgBar').getBoundingClientRect();
  const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  setBar($('pgFill'), f);
  setT($('pgElapsed'), fmt(f * m.duration));
  const now = performance.now();
  if (!final && now - seekLast < 150) return;
  seekLast = now;
  api.toOutput(null, { type: 'seek', cueId: m.cueId, t: f * m.duration });
  if (final) peerTell({ type: 'seek', cueId: m.cueId, t: f * m.duration });
}
$('pgBar').addEventListener('pointerdown', e => {
  if (S.locked) return;
  seekDrag = true; capture($('pgBar'), e); seekLast = 0; seekAt(e, true);
});
$('pgBar').addEventListener('pointermove', e => { if (seekDrag) seekAt(e, false); });
$('pgBar').addEventListener('pointerup', e => { if (seekDrag) { seekDrag = false; seekAt(e, true); } });
$('pgBar').addEventListener('pointercancel', () => { seekDrag = false; });

/* ---------- Vumètres ---------- */
function updateVu(l) {
  const w = db => Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
  setBar($('vuL'), 1 - (l ? parseFloat(w(l[0])) / 100 : 0));
  setBar($('vuR'), 1 - (l ? parseFloat(w(l[1])) / 100 : 0));
}

/* ---------- Retour plateau ---------- */
S.stage = { message: '', flash: false, showName: true };
let lastStage = 0;
function sendStage(force) {
  if (isSimple() || !S.config.stage || !S.config.stage.enabled) return;
  const now = performance.now();
  if (!force && now - lastStage < 200) return;
  lastStage = now;
  const fo = focusOutId(), m = S.outs[fo], info = statusInfo(m);
  const c = m && m.cueId ? cueById(m.cueId) : null;
  api.toStage({
    type: 'stage', live: !!info, name: c ? c.name : '', showName: S.stage.showName,
    remain: info ? (info.hasDur ? fmtRemain(info.rem) : fmt(m.time)) : '--:--',
    cls: info && info.cls !== 'loop' ? info.cls : '', state: info ? info.state : '',
    message: S.stage.message, flash: S.stage.flash
  });
}
$('btnStageSend').onclick = () => { S.stage.message = $('stageMsg').value.trim(); sendStage(true); };
$('btnStageClear').onclick = () => { S.stage.message = ''; $('stageMsg').value = ''; sendStage(true); };
$('stageFlash').addEventListener('change', e => { S.stage.flash = e.target.checked; sendStage(true); });
$('stageName').addEventListener('change', e => { S.stage.showName = e.target.checked; sendStage(true); });
$('stageMsg').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || !e.shiftKey)) { e.preventDefault(); $('btnStageSend').click(); } });

/* ====================================================================== */
/*  Master : retour des sorties                                            */
/* ====================================================================== */
function stripOutputs() {
  const outs = liveOuts();
  if (isSplit()) return outs;
  return S.monitoring ? [outs[0]] : [];
}

function stopCaptures() {
  S.streams.forEach(st => st.getTracks().forEach(t => t.stop()));
  S.streams = [];
}

async function startCapture(tile, id) {
  const off = tile.querySelector('.toff');
  try {
    const sid = await api.invoke('output-source-id', id);
    if (!sid || !S.monitoring) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sid, maxWidth: 640, maxHeight: 360, maxFrameRate: S.config.monitorFps } }
    });
    if (!S.monitoring || !tile.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
    S.streams.push(stream);
    const v = tile.querySelector('video');
    v.srcObject = stream;
    v.play().catch(() => {});
    off.style.display = 'none';
  } catch (e) {
    off.textContent = T('Retour vidéo indisponible');
  }
}

function buildStrip() {
  stopCaptures();
  const strip = $('monitorStrip');
  const outs = stripOutputs();
  strip.hidden = !outs.length;
  strip.innerHTML = outs.map(o => {
    const label = isMapping() ? T('Mapping') : isSplit() ? o.name : T('Programme') + (S.config.outputs.length > 1 ? L`, ${S.config.outputs.length} sorties en miroir` : '');
    return `<div class="tile ${S.monitoring ? '' : 'small'}" data-out="${o.id}">
      <div class="tvid"><video muted playsinline></video><div class="toff">${T("Connexion au retour…")}</div></div>
      <div class="tinfo"><b>${esc(label)}</b><span class="tcue">${T("Noir")}</span><span class="trem">--:--</span></div>
      <div class="tfoot"><div class="tbar"><div></div></div><button class="small tblack" title="${T("Fondu au noir sur cette sortie")}">${T("Noir")}</button></div>
    </div>`;
  }).join('');
  $('btnMonitor').classList.toggle('on', S.monitoring);
  if (S.monitoring) strip.querySelectorAll('.tile').forEach(t => startCapture(t, t.dataset.out));
  updateTiles();
}

function updateTiles() {
  document.querySelectorAll('#monitorStrip .tile').forEach(t => {
    const id = isSplit() ? t.dataset.out : outIds()[0];
    const s = S.outs[id], info = statusInfo(s);
    const c = s && s.cueId ? cueById(s.cueId) : null;
    if (t.classList.contains('live') !== !!info) t.classList.toggle('live', !!info);
    setT(t.querySelector('.tcue'), info ? (c ? c.name : '…') + (info.state ? ` (${info.state.toLowerCase()})` : '') : (S.bgOn && S.backgrounds[id] ? T('Image de fond') : T('Noir')));
    const rem = t.querySelector('.trem');
    setT(rem, info ? (info.hasDur ? fmtRemain(info.rem) : fmt(s.time)) : '--:--');
    setCls(rem, 'trem ' + (info && info.cls !== 'loop' ? info.cls : ''));
    setBar(t.querySelector('.tbar > div'), info ? info.pct / 100 : 0);
  });
}

$('monitorStrip').addEventListener('click', e => {
  const b = e.target.closest('.tblack');
  if (!b) return;
  const id = b.closest('.tile').dataset.out;
  toBlack(false, isSplit() ? [id] : null);
});

function toggleMonitor() { S.monitoring = !S.monitoring; buildStrip(); }
$('btnMonitor').onclick = toggleMonitor;

/* ====================================================================== */
/*  Messages des sorties                                                   */
/* ====================================================================== */
api.onStatus(m => {
  switch (m.type) {
    case 'status': {
      const before = playingIds();
      S.outs[m.out] = m;
      if (m.out === focusOutId()) updateVu(m.lvl);
      if (!$('fxModal').hidden) updateGr();
      const after = playingIds();
      const changed = before.size !== after.size || [...after].some(x => !before.has(x));
      if (changed) render(); else scheduleProgram();
      break;
    }
    case 'auto-next': {
      if (!isSplit() && m.out !== outIds()[0]) break;
      const now = performance.now();
      if (S.lastAuto[m.cueId] && now - S.lastAuto[m.cueId] < 800) break;
      S.lastAuto[m.cueId] = now;
      const i = S.cues.findIndex(c => c.id === m.cueId);
      const ni = i >= 0 ? nextPlayableIndex(i) : -1;
      if (ni < 0) break;
      // PC de secours : c'est le principal qui enchaîne ; le secours ne le fait seul que si rien n'arrive
      if (peerRole() === 'backup' && !S.peer.takenOver && S.peer.seen && now - S.peer.seen < 3500) {
        const nx = S.cues[ni];
        setTimeout(() => { if ((S.peer.goAt || 0) < now - 1500 && S.cues.includes(nx)) goCue(nx, true, true); }, 700);
        break;
      }
      goCue(S.cues[ni]);
      break;
    }
    case 'error': {
      const c = cueById(m.cueId);
      if (c && !c.err) { c.err = m.msg; render(); toast(`« ${c.name} » : ${m.msg}`); }
      break;
    }
    case 'conv-progress':
      S.cues.forEach(c => { if (c.conv && c.path === m.src) c.conv.pct = m.pct; });
      renderSoon();
      break;
    case 'ready': resyncOutput(m.out); break;
    case 'remote': remoteAction(m.action, m.arg); break;
    case 'web-remote': webRemoteUi(m); break;
    case 'audio-info': if (m.out === outIds()[0]) { S.audioChannels = m.channels; renderAudioRoute(); } break;
    case 'cue-ended': {
      if (!isSplit() && m.out !== outIds()[0]) break;
      fireAtemEnd(m.cueId);
      break;
    }
    case 'cpu': updateCpu(m); break;
    case 'display-alert': displayAlert(m); break;
    case 'output-crashed': {
      S.recover = S.recover || {};
      const st = S.outs[m.out];
      S.recover[m.out] = st ? { ...st, at: performance.now() } : { at: performance.now() };
      delete S.outs[m.out];
      showAlert('bad', L`${outName(m.out)} relancée`, T('La fenêtre de sortie a rencontré un problème et vient d\'être relancée automatiquement. La lecture reprend là où elle en était.'), 12000);
      break;
    }
    case 'update-progress': {
      const bar = $('updProg').firstChild; if (bar) bar.style.width = Math.round((m.p || 0) * 100) + '%';
      if (m.total) $('updStatus').textContent = L`Téléchargement… ${fmtMo(m.got)} / ${fmtMo(m.total)}`;
      break;
    }
    case 'update-open': if (!S.locked) openUpdateSettings(); break;
    case 'update-available':
      UPD.info = m.info; $('btnSettings').classList.add('updDot');
      if (!S.locked && !playingIds().size) showAlert('ok', L`Point Vidéo ${m.info.version} est disponible`, T('Paramètres > Mise à jour pour l\'installer.'), 10000);
      break;
    case 'gpu-restart': showAlert('bad', T('Moteur graphique relancé'), T('Windows a redémarré le moteur graphique (pilote de la carte vidéo). Vérifier l\'image sur les sorties.'), 12000); break;
    case 'open-show': if (S.locked) toast(T('Mode live : déverrouiller avant d\'ouvrir un show')); else if (confirmDiscard()) loadShowData(m.show); break;
    case 'ndi': if (m.ok) toast(L`Source NDI active : ${m.name}`); else showAlert('bad', T('NDI indisponible'), m.error, 15000); break;
    case 'oerror': console.warn('Erreur sortie', m.out, m.msg); break;
    case 'peer': onPeer(m.msg); break;
    case 'peer-error': showAlert('bad', T('PC de secours'), m.error, 12000); break;
    case 'atem': S.atem = m; updateAtemUi(); break;
    case 'displays-changed': refreshConfig(); break;
    case 'map-layout':
      if (m.reason && m.reason !== S.mapReason) {
        showAlert('bad', T('Mapping : écran de la régie protégé'), m.reason === 'covers'
          ? T('Les projecteurs choisis entourent l\'écran de la régie : la fenêtre du mapping le recouvrirait. Elle s\'affiche en aperçu à la place. Choisir des écrans voisins (ou déplacer les écrans dans les paramètres d\'affichage).')
          : L`L'écran de la régie ne peut pas servir de projecteur : ${m.blocked.join(', ')} n'est pas affiché. Choisir un autre écran dans les réglages du mapping.`, 15000);
      }
      S.mapReason = m.reason;
      break;
    case 'map-hidden': toast(m.hidden ? T('Sorties masquées (Ctrl+Maj+F12 pour les réafficher)') : T('Sorties réaffichées')); break;
  }
});

function resyncOutput(id) {
  const t = id ? [id] : null;
  api.toOutput(t, { type: 'master', value: masterOut() });
  api.toOutput(t, { type: 'sink', id: S.sinkId });
  sendRoute(t);
  api.toOutput(t, { type: 'policy', preloadWhilePlaying: !!S.config.preloadWhilePlaying });
  api.toOutput(t, { type: 'test', on: S.test });
  sendBackgrounds(id);
  for (const o of S.config.outputs) if (!id || o.id === id) api.toOutput([o.id], { type: 'warp', warp: isSimple() ? null : o.warp || null });
  const c = armedCue();
  if (c && !c.probing && (!id || targetsFor(c).includes(id))) sendPreload();
  if (S.monitoring) setTimeout(buildStrip, 600);
  // Sortie relancée après un plantage : on reprend le cue là où il en était
  const rec = id && S.recover && S.recover[id];
  if (rec) {
    delete S.recover[id];
    const cue = rec.cueId && cueById(rec.cueId);
    // Un cue qui fait planter la sortie à répétition n'est plus relancé tout seul
    const now = performance.now(), log = S.crashLog = (S.crashLog || []).filter(x => now - x.at < 60000);
    if (cue) log.push({ at: now, id: cue.id });
    if (cue && log.filter(x => x.id === cue.id).length > 3) {
      showAlert('bad', L`${outName(id)} relancée`, L`« ${cue.name} » fait planter la sortie à répétition : il n'est plus relancé automatiquement. Passer à un autre cue.`, 0);
    } else if (cue && isPlayable(cue)) {
      const idx = targetsFor(cue).indexOf(id);
      const elapsed = rec.paused || rec.ended ? 0 : (performance.now() - rec.at) / 1000;
      const t = rec.duration > 0 ? Math.min(rec.time + elapsed, rec.duration - 0.1) : rec.time + elapsed;
      api.toOutput([id], { type: 'go', cue: { ...wire(cue, idx > 0), fade: 0, afIn: 0 } });
      setTimeout(() => {
        if (!(cue.type === 'countdown' && cue.cd.mode === 'clock')) api.toOutput([id], { type: 'seek', cueId: cue.id, t: Math.max(0, t) });
        if (rec.paused) api.toOutput([id], { type: 'pause', paused: true });
      }, 400);
    }
  }
}

/* ====================================================================== */
/*  Paramètres                                                             */
/* ====================================================================== */
async function refreshConfig(r) {
  if (!r) r = await api.invoke('get-config');
  S.config = r.config;
  S.displays = r.displays || S.displays;
  if (r.ffmpeg !== undefined) S.ffmpeg = r.ffmpeg;
  if (r.platform) S.platform = r.platform;
  if (r.version) S.version = r.version;
  if (r.beta) { document.body.classList.add('beta'); const b = document.querySelector('.brand-txt b'); if (b && !b.querySelector('.betaTag')) b.insertAdjacentHTML('beforeend', ` <span class="betaTag" title="${esc(r.version || '')}">${T('bêta')}</span>`); }
  if (r.resolved) S.resolvedDisplays = r.resolved;
  Object.keys(S.outs).forEach(id => { if (!outIds().includes(id)) delete S.outs[id]; });
  document.body.classList.toggle('split', isSplit());
  document.body.classList.toggle('mapping', isMapping());
  if (window.mapEditorRefresh) window.mapEditorRefresh();
  document.body.classList.toggle('simple', isSimple());
  $('modeSimple').classList.toggle('on', isSimple());
  $('modeAdv').classList.toggle('on', !isSimple());
  if (isSimple() && S.monitoring) S.monitoring = false;
  $('stagePanel').hidden = !(S.config.stage && S.config.stage.enabled) || isSimple();
  initMidi();
  const mb = $('modeBadge');
  mb.textContent = !isSimple() && S.config.outputs.length > 1 ? L`${S.config.outputs.length} sorties, ${isSplit() ? T('éclaté') : T('miroir')}` : '';
  mb.classList.toggle('split', isSplit());
  render();
  updateInspector();
  buildStrip();
  updateAtemUi();
  if (!$('settings').hidden) renderSettings();
}

async function saveConfig(partial) {
  const r = await api.invoke('set-config', { ...S.config, ...partial });
  if (r.warning) toast(r.warning);
  await refreshConfig({ ...r });
  for (const o of S.config.outputs) api.toOutput([o.id], { type: 'warp', warp: isSimple() ? null : o.warp || null });
  sendPreload();
}

/* ---------- Correction de trapèze ---------- */
const warpOn = o => !!o.warp && ['tl', 'tr', 'br', 'bl'].some(k => o.warp[k] && (o.warp[k][0] || o.warp[k][1]));
const W0 = () => ({ tl: [0, 0], tr: [0, 0], br: [0, 0], bl: [0, 0] });
const WARP = { id: null, w: null, testBefore: false };
function openWarp(id) {
  const o = S.config.outputs.find(x => x.id === id);
  if (!o) return;
  WARP.id = id; WARP.w = JSON.parse(JSON.stringify(o.warp || W0()));
  WARP.testBefore = S.test;
  $('warpTitle').textContent = L`Correction de trapèze — ${o.name}`;
  $('warpModal').hidden = false;
  api.toOutput([id], { type: 'test', on: true });   // la mire aide à aligner les coins
  drawWarp();
}
function drawWarp() {
  const pad = $('warpPad'), r = pad.getBoundingClientRect(), w = WARP.w;
  const pos = { tl: [w.tl[0], w.tl[1]], tr: [1 + w.tr[0], w.tr[1]], br: [1 + w.br[0], 1 + w.br[1]], bl: [w.bl[0], 1 + w.bl[1]] };
  // la zone affiche le cadre de l'écran au centre, avec une marge pour pouvoir sortir des bords
  const M = 0.12, X = v => (M + v * (1 - 2 * M)) * 100, Y = v => (M + v * (1 - 2 * M)) * 100;
  for (const k of ['tl', 'tr', 'br', 'bl']) { const h = pad.querySelector(`.h[data-k=${k}]`); h.style.left = X(pos[k][0]) + '%'; h.style.top = Y(pos[k][1]) + '%'; }
  pad.querySelector('polygon').setAttribute('points', ['tl', 'tr', 'br', 'bl'].map(k => `${X(pos[k][0])},${Y(pos[k][1])}`).join(' '));
  pad.querySelector('rect').setAttribute('x', X(0)); pad.querySelector('rect').setAttribute('y', Y(0));
  pad.querySelector('rect').setAttribute('width', X(1) - X(0)); pad.querySelector('rect').setAttribute('height', Y(1) - Y(0));
  api.toOutput([WARP.id], { type: 'warp', warp: w });
  void r;
}
(() => {
  const pad = $('warpPad');
  let drag = null;
  pad.addEventListener('pointerdown', e => {
    const h = e.target.closest('.h');
    if (!h) return;
    drag = h.dataset.k;
    try { pad.setPointerCapture(e.pointerId); } catch {}
  });
  pad.addEventListener('pointermove', e => {
    if (!drag) return;
    const r = pad.getBoundingClientRect(), M = 0.12;
    const fx = ((e.clientX - r.left) / r.width - M) / (1 - 2 * M), fy = ((e.clientY - r.top) / r.height - M) / (1 - 2 * M);
    const bx = drag === 'tr' || drag === 'br' ? 1 : 0, by = drag === 'bl' || drag === 'br' ? 1 : 0;
    const cl = v => Math.max(-0.45, Math.min(0.45, v));
    WARP.w[drag] = [cl(fx - bx), cl(fy - by)];
    drawWarp();
  });
  const end = () => { drag = null; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  // Réglage fin au clavier : coin choisi + flèches
  $('warpCorner').addEventListener('change', () => {});
  document.querySelectorAll('[data-nudge]').forEach(b => b.onclick = () => {
    const k = $('warpCorner').value, [dx, dy] = b.dataset.nudge.split(',').map(Number), st = 0.002;
    const cl = v => Math.max(-0.45, Math.min(0.45, v));
    WARP.w[k] = [cl(WARP.w[k][0] + dx * st), cl(WARP.w[k][1] + dy * st)];
    drawWarp();
  });
  $('warpReset').onclick = () => { WARP.w = W0(); drawWarp(); };
  const close = async save => {
    $('warpModal').hidden = true;
    api.toOutput([WARP.id], { type: 'test', on: WARP.testBefore });
    if (save) await saveConfig({ outputs: S.config.outputs.map(o => o.id === WARP.id ? { ...o, warp: WARP.w } : o) });
    else { const o = S.config.outputs.find(x => x.id === WARP.id); api.toOutput([WARP.id], { type: 'warp', warp: o && o.warp || null }); }
    renderSettings();
  };
  $('warpOk').onclick = () => close(true);
  $('warpCancel').onclick = () => close(false);
})();

function renderSettings() {
  document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === S.config.mode; });
  const n = S.config.outputs.length;
  const hint = $('modeHint');
  if (S.config.mode === 'mirror') {
    hint.textContent = n > 1
      ? L`Chaque sortie décode la vidéo séparément : la charge est multipliée par ${n}. Pour afficher la même image sur plusieurs écrans sans coût, la duplication d'écran de Windows (Win+P) ou un splitter HDMI reste le plus léger.`
      : T('Ajouter une deuxième sortie pour diffuser sur plusieurs écrans.');
  } else if (S.config.mode === 'mapping') {
    const m = S.config.mapping || { outputs: [] };
    hint.textContent = L`Composition ${m.comp.w} × ${m.comp.h} px sur ${m.outputs.length} projecteur(s). La vidéo n'est décodée qu'une fois : tous les projecteurs restent parfaitement synchronisés. Les écrans des projecteurs se choisissent dans les réglages du mapping.`;
  } else {
    hint.textContent = T(`Chaque média joué en même temps a son propre décodage. Un PC récent lit sans problème 3 à 4 vidéos H.264 1080p simultanées (décodage par la carte graphique). Les fichiers lus en direct par ffmpeg (ProRes…) sont bien plus gourmands : compte environ 1 à 2 cœurs de processeur par flux ProRes 1080p.`);
  }
  hint.className = 'hint' + (n > 1 && S.config.mode !== 'mapping' ? ' warn' : '');
  const stageId = S.config.stage && S.config.stage.enabled && S.config.stage.displayId != null ? String(S.config.stage.displayId) : null;
  const dispOpts = sel => [`<option value="">${T("Auto")}</option>`, ...S.displays.map(d => {
    const taken = stageId === String(d.id) && String(sel) !== String(d.id);
    return `<option value="${d.id}" ${String(sel) === String(d.id) ? 'selected' : ''} ${taken ? 'disabled' : ''}>${esc(d.label)}${taken ? T(' (retour plateau)') : ''}</option>`;
  })].join('');
  $('outTable').querySelector('tbody').innerHTML = (isSimple() ? S.config.outputs.slice(0, 1) : S.config.outputs).map(o => {
    const full = o.fullscreen === true ? 'full' : o.fullscreen === false ? 'win' : 'auto';
    return `<tr data-id="${o.id}">
      <td><input class="oname" value="${esc(o.name)}" maxlength="40"></td>
      <td><select class="odisp">${dispOpts(o.displayId)}</select></td>
      <td><select class="ofull"><option value="auto" ${full === 'auto' ? 'selected' : ''}>${T("Auto")}</option><option value="full" ${full === 'full' ? 'selected' : ''}>${T("Plein écran")}</option><option value="win" ${full === 'win' ? 'selected' : ''}>${T("Fenêtre")}</option></select></td>
      <td>${bgCell(o.id)}</td>
      <td class="adv"><div class="modeCell">${modeCell(o)}</div></td>
      <td class="adv-only"><div class="ocorr"><button class="small owarp" title="${T("Correction de trapèze (vidéoprojecteur de biais)")}">${T("Trapèze")}${warpOn(o) ? ' ●' : '…'}</button>
        <label class="chk" title="${T("Diffuser aussi cette sortie sur le réseau en NDI")}"><input type="checkbox" class="ondi" ${o.ndi ? 'checked' : ''}> NDI</label></div></td>
      <td>${o.id !== 'o1' && !isSimple() ? `<button class="small danger orem">${T("Retirer")}</button>` : ''}</td></tr>`;
  }).join('');
  $('btnAddOut').disabled = n >= 4;
  $('selMonFps').value = String(S.config.monitorFps);
  renderRemote();
  renderAudioRoute();
  renderPeer();
  renderLang();
  $('chkPreload').checked = !!S.config.preloadWhilePlaying;
  renderUpdate();
  const st = S.config.stage || {};
  $('stageOn').checked = !!st.enabled;
  // Écrans pris par les sorties vidéo : grisés pour le retour plateau
  const usedBy = {};
  outIds().forEach(id => { const did = S.resolvedDisplays && S.resolvedDisplays[id]; const o = S.config.outputs.find(x => x.id === id);
    const prim = S.displays.find(d => d.primary);
    if (did != null && !(prim && String(prim.id) === String(did) && !(o && o.displayId != null))) usedBy[String(did)] = (usedBy[String(did)] ? usedBy[String(did)] + ', ' : '') + outName(id); });
  $('stageDisp').innerHTML = [`<option value="">${T("Fenêtre sur l'écran de la régie")}</option>`, ...S.displays.map(d => {
    const by = usedBy[String(d.id)];
    return `<option value="${d.id}" ${String(st.displayId) === String(d.id) ? 'selected' : ''} ${by ? 'disabled' : ''}>${esc(d.label)}${by ? T(' (utilisé par ') + esc(by) + ')' : ''}</option>`;
  })].join('');
  $('stageFull').value = st.fullscreen === true ? 'full' : st.fullscreen === false ? 'win' : 'auto';
  const osc = S.config.osc || {};
  $('oscOn').checked = !!osc.enabled;
  $('oscPort').value = osc.port || 8000;
  const rs = S.remoteStatus || {};
  $('oscInfo').innerHTML = osc.enabled ? (rs.oscError ? `<span class="warn">${T("OSC indisponible :")} ${esc(rs.oscError)}</span>` :
    `${T("Adresses :")} <code>/pv/go</code> <code>/pv/pause</code> <code>/pv/stop</code> <code>/pv/next</code> <code>/pv/prev</code> <code>/pv/cut</code> <code>/pv/cue 3</code>${T(", à envoyer à")} ${esc(rs.ip || T('l\'adresse du PC'))}:${osc.port}${T(". Un argument 0 (bouton relâché) est ignoré.")}`) : '';
  renderMidi();
  const at = S.config.atem || {};
  $('atemEnabled').checked = !!at.enabled;
  $('atemIp').value = at.ip || '';
  $('atemMe').value = String(at.me || 0);
  $('atemKind').value = at.kind === 'gostream' ? 'gostream' : 'atem';
  $('atemMeLbl').hidden = isGs(); $('gsHint').hidden = !isGs();
  updateAtemUi();
  document.querySelectorAll('.themes button').forEach(b => b.classList.toggle('on', b.dataset.theme === document.documentElement.dataset.theme));
}

function displayIdFor(o) { return S.resolvedDisplays && S.resolvedDisplays[o.id]; }

function modeCell(o) {
  if (S.platform && S.platform !== 'win32') return `<span class="hint">${T("Disponible sous Windows uniquement")}</span>`;
  if (!S.modes) return `<span class="hint">${T("Chargement des modes…")}</span>`;
  if (S.modes.error) return `<span class="hint warn">${esc(S.modes.error)}</span>`;
  const did = o.displayId != null ? o.displayId : displayIdFor(o);
  const d = S.modes.displays && S.modes.displays[did];
  if (!d) return `<span class="hint">${T("Écran non identifié")}</span>`;
  const cur = d.current;
  const opts = [`<option value="">${T("Actuel :")} ${cur.w}×${cur.h} @ ${cur.hz} Hz</option>`,
    ...d.modes.filter(m => !(m.w === cur.w && m.h === cur.h && m.hz === cur.hz))
      .map(m => `<option value="${m.w},${m.h},${m.hz}">${m.w} × ${m.h} @ ${m.hz} Hz</option>`)];
  return `<select class="omode" data-device="${esc(d.device)}" data-cur="${cur.w},${cur.h},${cur.hz}">${opts.join('')}</select>`;
}

async function loadModes() {
  if (S.platform !== 'win32') { S.modes = { supported: false }; return; }
  S.modes = null;
  renderSettings();
  const [modes, cfg] = await Promise.all([api.invoke('display-modes'), api.invoke('get-config')]);
  S.modes = modes;
  S.resolvedDisplays = cfg.resolved || {};
  renderSettings();
}

function readOutputsFromTable() {
  const rows = [...$('outTable').querySelectorAll('tbody tr')].map(tr => {
    const full = tr.querySelector('.ofull').value;
    const d = tr.querySelector('.odisp').value;
    const prev = S.config.outputs.find(o => o.id === tr.dataset.id) || {};
    const ndi = tr.querySelector('.ondi');
    return { ...prev, id: tr.dataset.id, name: tr.querySelector('.oname').value.trim() || T('Sortie'),
             displayId: d ? Number(d) : null, fullscreen: full === 'auto' ? null : full === 'full', ndi: ndi ? ndi.checked : !!prev.ndi };
  });
  return S.config.outputs.map(o => rows.find(r => r.id === o.id) || o).concat(rows.filter(r => !S.config.outputs.some(o => o.id === r.id)));
}

$('outTable').addEventListener('change', async e => {
  if (e.target.classList.contains('omode')) { applyMode(e.target); return; }
  await saveConfig({ outputs: readOutputsFromTable() });
  if (document.body.classList.contains('advanced')) loadModes();
});
$('outTable').addEventListener('click', async e => {
  const pick = e.target.closest('.bgpick'), clr = e.target.closest('.bgclear');
  if (pick || clr) {
    const id = e.target.closest('tr').dataset.id;
    if (pick) {
      const [p] = await api.invoke('open-media', { single: true, images: true });
      if (!p) return;
      S.backgrounds[id] = p;
    } else delete S.backgrounds[id];
    setDirty(); sendBackgrounds(id); renderSettings(); updateProgram();
    return;
  }
  const w = e.target.closest('.owarp');
  if (w) { openWarp(w.closest('tr').dataset.id); return; }
  const b = e.target.closest('.orem');
  if (!b) return;
  const id = b.closest('tr').dataset.id;
  if (!confirm(L`Retirer « ${outName(id)} » ?`)) return;
  await saveConfig({ outputs: S.config.outputs.filter(o => o.id !== id) });
});
$('btnAddOut').onclick = async () => {
  const used = S.config.outputs.map(o => o.id);
  const id = ['o1', 'o2', 'o3', 'o4'].find(x => !used.includes(x));
  if (!id) return;
  await saveConfig({ outputs: [...S.config.outputs, { id, name: L`Sortie ${id.slice(1)}`, displayId: null, fullscreen: null }] });
  if (document.body.classList.contains('advanced')) loadModes();
};
document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => saveConfig({ mode: r.value })));
$('chkPreload').addEventListener('change', async e => {
  await saveConfig({ preloadWhilePlaying: e.target.checked });
  api.toOutput(null, { type: 'policy', preloadWhilePlaying: e.target.checked });
});
$('selMonFps').addEventListener('change', e => saveConfig({ monitorFps: Number(e.target.value) }));
$('chkAdvanced').addEventListener('change', e => {
  document.body.classList.toggle('advanced', e.target.checked);
  try { localStorage.setItem('advanced', e.target.checked ? '1' : ''); } catch {}
  if (e.target.checked) loadModes();
});

let keepTimer = null;
async function applyMode(selEl) {
  if (!selEl.value) return;
  const [w, h, hz] = selEl.value.split(',').map(Number);
  const [cw, ch, chz] = selEl.dataset.cur.split(',').map(Number);
  const device = selEl.dataset.device;
  const current = { w: cw, h: ch, hz: chz };
  selEl.disabled = true;
  const r = await api.invoke('set-display-mode', { device, w, h, hz, current });
  selEl.disabled = false;
  if (!r.ok) { toast(T('Changement refusé : ') + r.msg); loadModes(); return; }
  // Comme Windows : retour automatique si on ne confirme pas (écran noir, mode non supporté…)
  let left = 12;
  const box = $('keepMode');
  const upd = () => { $('keepText').textContent = L`${w}×${h} @ ${hz} Hz appliqué. Garder ce mode ? Retour automatique dans ${left} s`; };
  upd();
  box.hidden = false;
  clearInterval(keepTimer);
  const revert = async () => {
    clearInterval(keepTimer); box.hidden = true;
    await api.invoke('set-display-mode', { device, w: cw, h: ch, hz: chz });
    toast(T('Mode précédent rétabli'));
    loadModes();
  };
  keepTimer = setInterval(() => { left--; upd(); if (left <= 0) revert(); }, 1000);
  $('btnKeepMode').onclick = () => { clearInterval(keepTimer); box.hidden = true; toast(T('Mode conservé (rétabli à la fermeture de l\'appli)')); loadModes(); };
  $('btnRevertMode').onclick = revert;
}

$('btnSettings').onclick = async () => {
  $('settings').hidden = false;
  await refreshConfig();
  renderSettings();
  if (document.body.classList.contains('advanced')) loadModes();
};
$('btnCloseSettings').onclick = () => { $('settings').hidden = true; };
$('settings').addEventListener('mousedown', e => { if (e.target.id === 'settings') $('settings').hidden = true; });

/* ---------- Mise à jour (site French AV) ---------- */
const UPD = { info: null, state: 'idle', ready: false };
const fmtMo = n => (n / 1048576).toFixed(n > 1e8 ? 0 : 1).replace('.', I18N.getLang() === 'en' ? '.' : ',') + T(' Mo');
function renderUpdate() {
  $('updVersion').textContent = L`Version installée : ${S.version || '?'}`;
  $('chkUpdAuto').checked = S.config.updateCheck !== false;
  const i = UPD.info, busy = UPD.state === 'download';
  $('btnUpdCheck').disabled = UPD.state === 'check' || busy;
  $('updAvail').hidden = !(i && i.ok && i.available);
  if (i && i.ok && i.available) {
    $('updTitle').textContent = L`Point Vidéo ${i.version} est disponible` + (i.date ? ' (' + i.date.slice(0, 10) + ')' : '');
    $('updNotes').textContent = (I18N.getLang() === 'en' ? i.notes_en : i.notes_fr) || '';
    $('btnUpdGo').textContent = UPD.ready ? (S.platform === 'win32' ? T('Installer (ouvre l\'installateur et ferme Point Vidéo)') : T('Installer et redémarrer'))
      : busy ? T('Téléchargement…') : T('Télécharger la mise à jour');
    $('btnUpdGo').disabled = busy || !i.url;
    $('btnUpdCancel').hidden = !busy;
    $('updProg').hidden = !busy && !UPD.ready;
  }
}
async function checkUpdate(quiet) {
  if (UPD.state === 'download') return;
  UPD.state = 'check'; UPD.ready = false;
  if (!quiet) $('updStatus').textContent = T('Recherche en cours…');
  renderUpdate();
  let r;
  try { r = await api.invoke('update-check'); } catch (e) { r = { ok: false, error: e.message }; }
  UPD.state = 'idle'; UPD.info = r;
  if (r.version || r.current) S.version = r.current || S.version;
  $('updStatus').textContent = !r.ok ? T('Impossible de joindre le site French AV. Vérifier la connexion Internet, puis réessayer.')
    : r.available ? (r.url ? '' : T('Pas de téléchargement prévu pour cet ordinateur : utiliser « Voir sur le site ».'))
    : L`Point Vidéo est à jour (dernière version : ${r.version}).`;
  $('btnSettings').classList.toggle('updDot', !!(r.ok && r.available));
  renderUpdate();
}
$('btnUpdCheck').onclick = () => checkUpdate(false);
$('btnUpdPage').onclick = () => api.invoke('update-open-page');
$('btnUpdCancel').onclick = () => api.invoke('update-cancel');
$('chkUpdAuto').addEventListener('change', e => saveConfig({ updateCheck: e.target.checked }));
$('btnUpdGo').onclick = async () => {
  if (S.locked) { toast(T('Impossible en mode live : quitter le mode live d\'abord')); return; }
  if (playingIds().size) { toast(T('Arrêter la lecture avant de mettre à jour')); return; }
  if (!UPD.ready) {
    UPD.state = 'download'; $('updProg').firstChild.style.width = '0%'; $('updStatus').textContent = T('Téléchargement…');
    renderUpdate();
    const r = await api.invoke('update-download');
    UPD.state = 'idle';
    if (!r.ok) { $('updStatus').textContent = L`Échec du téléchargement : ${r.error}`; UPD.ready = false; renderUpdate(); return; }
    UPD.ready = true;
    $('updStatus').textContent = L`Téléchargé (${fmtMo(r.size)})` + (r.verified ? T(', fichier vérifié.') : '.');
    renderUpdate();
    return;
  }
  if (S.dirty) {
    if (confirm(T('Le show contient des modifications non enregistrées.\n\nL\'enregistrer avant la mise à jour ?'))) { await saveShow(false); if (S.dirty) return; }
    else if (!confirm(T('Mettre à jour sans enregistrer ? Les modifications du show seront perdues.'))) return;
  }
  const msg = S.platform === 'win32'
    ? T('Point Vidéo va se fermer et l\'installateur de la nouvelle version va s\'ouvrir. Suivre ses étapes : vos réglages et vos shows sont conservés.\n\nContinuer ?')
    : T('Point Vidéo va se fermer, installer la nouvelle version à la place de l\'ancienne et se rouvrir. Vos réglages et vos shows sont conservés.\n\nContinuer ?');
  if (!confirm(msg)) return;
  const r = await api.invoke('update-install');
  if (!r.ok) { $('updStatus').textContent = L`Installation impossible : ${r.error}`; UPD.ready = false; renderUpdate(); return; }
  if (r.kind === 'mac-manual') { $('updStatus').textContent = T('Point Vidéo ne peut pas remplacer l\'appli à son emplacement actuel. La nouvelle version est affichée dans le Finder : la glisser dans Applications à la place de l\'ancienne.'); return; }
  $('updStatus').textContent = T('Installation… Point Vidéo va se fermer.');
};
function openUpdateSettings() {
  $('btnSettings').click();
  setTimeout(() => { $('updSec').scrollIntoView({ block: 'start', behavior: 'smooth' }); if (UPD.state === 'idle') checkUpdate(false); }, 150);
}

/* ====================================================================== */
/*  Audio / mire / volume                                                  */
/* ====================================================================== */
$('btnTest').onclick = () => { if (!editable()) return; S.test = !S.test; $('btnTest').classList.toggle('on', S.test); api.toOutput(null, { type: 'test', on: S.test }); };
// Image de fond : choisie directement depuis le bouton Fond ou le menu Show (plusieurs sorties : réglage par sortie dans Paramètres)
async function pickBackground() {
  if (!editable()) return false;
  if (outIds().length > 1) {
    $('btnSettings').click();
    toast(T('Choisir l\'image de fond de chaque sortie dans la colonne « Image de fond »'));
    return false;
  }
  const [p] = await api.invoke('open-media', { single: true, images: true });
  if (!p) return false;
  S.backgrounds[outIds()[0]] = p;
  S.bgOn = true;
  $('btnBg').classList.add('on');
  setDirty(); sendBackgrounds(null); updateProgram();
  toast(L`Image de fond : ${fileName(p)}`);
  return true;
}
$('btnBgPick').onclick = pickBackground;
$('btnBg').onclick = async () => {
  if (!editable()) return;
  if (!outIds().some(id => S.backgrounds[id])) { await pickBackground(); return; }
  S.bgOn = !S.bgOn; $('btnBg').classList.toggle('on', S.bgOn); sendBackgrounds(null); updateProgram();
};

/* ====================================================================== */
/*  Images de fond (enregistrées avec le show)                             */
/* ====================================================================== */
function sendBackgrounds(only) {
  for (const id of outIds()) {
    if (only && only !== id) continue;
    const p = S.backgrounds[id] || (id === 'map' ? S.backgrounds.o1 : null);
    api.toOutput([id], { type: 'background', url: p ? api.fileUrl(p) : null, on: S.bgOn });
  }
}
function bgCell(id) {
  const p = S.backgrounds[id];
  return `<div class="bgCell">${p ? `<img src="${esc(api.fileUrl(p))}" alt=""><span title="${esc(p)}">${esc(fileName(p))}</span>` : `<span>${T("Aucune")}</span>`}
    <button class="small bgpick">${p ? T('Changer') : T('Choisir…')}</button>${p ? `<button class="small bgclear" title="${T("Retirer l'image")}">${T("Retirer")}</button>` : ''}</div>`;
}

/* ====================================================================== */
/*  Mode live (cadenas)                                                    */
/* ====================================================================== */
function setLocked(v, noAsk) {
  if (!v && S.locked && !noAsk && !confirm(T('Quitter le mode live et déverrouiller l\'édition ?'))) return;
  S.locked = !!v;
  document.body.classList.toggle('locked', S.locked);
  // Pas de mire à l'antenne en mode live
  if (S.locked && S.test) { S.test = false; $('btnTest').classList.remove('on'); api.toOutput(null, { type: 'test', on: false }); }
  $('lockTxt').textContent = S.locked ? T('Live') : T('Édition');
  $('btnLock').title = S.locked ? T('Mode live actif : cliquer pour déverrouiller (Ctrl+L)') : T('Passer en mode live : verrouille l\'édition (Ctrl+L)');
  $('cueBody').querySelectorAll('tr').forEach(tr => { tr.draggable = !S.locked; });
  // Passage en live : on ferme toutes les fenêtres de réglage (les réglages en cours sont gardés)
  keepSession();
  if (S.locked) {
    if (cropEdit) toggleCropEdit(false);
    $('settings').hidden = true;
    if (!$('mapModal').hidden && window.mapClose) window.mapClose();
    if (!$('warpModal').hidden) $('warpOk').click();
    if (!$('fxModal').hidden) $('btnFxClose').click();
    if (!$('atemModal').hidden) $('btnAtemClose').click();
  }
}
$('btnLock').onclick = () => setLocked(!S.locked);

/* ====================================================================== */
/*  Télécommande (Stream Deck : raccourcis globaux F13–F24, ou HTTP)       */
/* ====================================================================== */
const REMOTE_ACTIONS = [['prev', T('Cue précédent')], ['next', T('Cue suivant')], ['go', T('Lecture (GO)')], ['pause', T('Pause')], ['stop', T('Stop (fondu au noir)')]];
function remoteAction(action, arg) {
  switch (action) {
    case 'prev': case 'next': {
      if (!S.cues.length) break;
      const i = nextPlayableIndex(selIndex(), action === 'next' ? 1 : -1);
      if (i >= 0) select(S.cues[i].id);
      break;
    }
    case 'go': go(); break;   // même garde anti-rebond que le clavier
    case 'pause': togglePause(); break;
    case 'stop': toBlack(false); break;
    case 'cut': toBlack(true); break;
    case 'cue': { const c = playable()[(arg | 0) - 1]; if (c) goCue(c, false); break; }
    case 'select': { const c = playable()[(arg | 0) - 1]; if (c) select(c.id); break; }
    case 'seek': case 'seekpct': {
      // Avancer / reculer dans le cue à l'antenne (comme la barre de progression : hors mode live)
      const m = S.outs[focusOutId()];
      if (S.locked || !m || !m.cueId || !(m.duration > 0)) break;
      const t = action === 'seek' ? m.time + Number(arg) : Number(arg) / 100 * m.duration;
      if (!Number.isFinite(t)) break;
      const tt = Math.max(0, Math.min(m.duration - 0.05, t));
      api.toOutput(null, { type: 'seek', cueId: m.cueId, t: tt });
      peerTell({ type: 'seek', cueId: m.cueId, t: tt });
      break;
    }
    case 'mute': setMute(arg === 'toggle' ? !S.muted : arg === 'on'); break;
    // Timeline du cue sélectionné (aperçu) : se déplacer, puis poser l'entrée / la sortie. Hors mode live.
    case 'pvseek': case 'pvseekpct': {
      const c = selCue();
      if (S.locked || !c || !(c.type === 'video' || c.type === 'audio')) break;
      const dur = (c.meta && c.meta.duration) || 0;
      if (!(dur > 0)) break;
      const t0 = previewTime();
      const t = action === 'pvseek' ? t0 + Number(arg) : Number(arg) / 100 * dur;
      if (!Number.isFinite(t)) break;
      setPreviewTime(Math.max(0, Math.min(dur - 0.04, t)));
      break;
    }
    case 'setin': if (!S.locked && selCue()) $('btnSetIn').click(); break;
    case 'setout': if (!S.locked && selCue()) $('btnSetOut').click(); break;
    case 'clearinout': if (!S.locked && selCue()) $('btnClearIO').click(); break;
    case 'pvstart': case 'pvend': {
      // Aller au début / à la fin réglés du cue dans l'aperçu
      const c = selCue(); if (S.locked || !c || !c.meta || !(c.meta.duration > 0)) break;
      setPreviewTime(action === 'pvstart' ? (c.in || 0) : Math.max(0, (c.out || c.meta.duration) - 0.04));
      break;
    }
    case 'cuevol': {
      const c = selCue(); if (S.locked || !c || c.vol == null) break;
      const v = typeof arg === 'string' && /^[+-]/.test(arg) ? c.vol + Number(arg) : Number(arg);
      if (!Number.isFinite(v)) break;
      c.vol = Math.max(0, Math.min(200, Math.round(v)));
      setV($('fVol'), c.vol); setT($('fVolVal'), c.vol + '%'); cueChanged(c);
      break;
    }
    case 'blackfade': {
      if (S.locked) break;
      const cur = blackFade();
      const v = typeof arg === 'string' && /^[+-]/.test(arg) ? cur + Number(arg) : Number(arg);
      if (!Number.isFinite(v)) break;
      $('fBlackFade').value = String(Math.round(Math.max(0, Math.min(30, v)) * 10) / 10); setDirty();
      break;
    }
    case 'section': {
      // Sauter à la partie suivante / précédente de la liste
      const dir = Number(arg) < 0 ? -1 : 1;
      const idx = selIndex();
      const heads = S.cues.map((x, i) => (x.type === 'section' ? i : -1)).filter(i => i >= 0);
      let target;
      if (dir > 0) target = heads.find(i => i > idx);
      else { const cur = [...heads].reverse().find(i => i < idx); target = [...heads].reverse().find(i => i < (cur ?? -1)); if (target === undefined && cur !== undefined) target = -1; }
      if (target === undefined) break;
      const first = S.cues.findIndex((x, i) => i > target && isPlayable(x));
      if (first >= 0) select(S.cues[first].id);
      break;
    }
    case 'volume': {
      const v = typeof arg === 'string' && /^[+-]/.test(arg) ? S.master + Number(arg) : Number(arg);
      if (!Number.isFinite(v)) break;
      const val = Math.max(0, Math.min(100, Math.round(v)));
      $('rngMaster').value = val; $('rngMaster').dispatchEvent(new Event('input'));
      break;
    }
    // Depuis une télécommande : pas de fenêtre de confirmation (elle bloquerait la régie jusqu'à un clic)
    case 'live': { const on = arg === 'toggle' ? !S.locked : arg === 'on'; if (on !== S.locked) { setLocked(on, true); toast(on ? T('Mode live activé (télécommande)') : T('Mode live désactivé (télécommande)')); } break; }
    case 'test': if (editable() && (arg === 'toggle' || (arg === 'on') !== S.test)) $('btnTest').click(); break;
    case 'bg': if (editable() && (arg === 'toggle' || (arg === 'on') !== S.bgOn)) $('btnBg').click(); break;
  }
}

/* ---------- État envoyé aux télécommandes (Companion, N4 Pro, téléphone…) ---------- */
function sectionsMap() {
  const m = new Map(); let sec = '';
  for (const x of S.cues) { if (x.type === 'section') sec = x.name || ''; else m.set(x, sec); }
  return m;
}
setInterval(() => {
  const r = S.config && S.config.remote;
  if (!r || !(r.http || (r.web && r.web.on))) return;
  const m = S.outs[focusOutId()], info = statusInfo(m), c = m && m.cueId ? cueById(m.cueId) : null;
  const sel = selCue(), list = playable();
  const nx = armedCue(), secs = sectionsMap();
  S.remoteSig = (S.remoteSig || 0) + 1;
  api.remoteState({
    seq: S.remoteSig,
    program: c ? {
      num: cueNum(c), name: c.name, color: COLORS[c.color] || '', note: c.note || '', state: m.ended ? 'held' : m.paused ? 'paused' : 'playing',
      time: m.time, duration: m.duration > 0 ? m.duration : 0, remaining: info && info.hasDur ? info.rem : null,
      progress: info ? info.pct : 0, loop: m.passes === -1
    } : null,
    next: nx ? { num: cueNum(nx), name: nx.name, color: COLORS[nx.color] || '', note: nx.note || '' } : null,
    selected: sel && isPlayable(sel) ? { num: cueNum(sel), name: sel.name, vol: sel.vol ?? null, in: sel.in || 0, out: sel.out || 0,
      duration: (sel.meta && sel.meta.duration) || 0, pv: (sel.type === 'video' || sel.type === 'audio') ? previewTime() : null } : null,
    mute: !!S.muted, blackFade: blackFade(),
    cues: list.slice(0, 200).map(x => ({ num: cueNum(x), name: x.name, color: COLORS[x.color] || '', note: x.note || '', playing: playingIds().has(x.id),
      dur: (x.meta && x.meta.duration) || 0, section: secs.get(x) || '' })),
    editable: !S.locked,
    volume: S.master, live: !!S.locked, test: !!S.test, bg: !!S.bgOn, show: S.showPath ? fileName(S.showPath) : ''
  });
}, 150);
function renderRemote() {
  const r = S.config.remote || {};
  const keys = r.keys || {};
  $('remoteKeys').innerHTML = REMOTE_ACTIONS.map(([a, label]) =>
    `<label>${label}<input data-act="${a}" value="${esc(keys[a] || '')}" placeholder="${T("aucune")}" readonly></label>`).join('');
  $('chkHttp').checked = !!r.http;
  $('httpPort').value = r.port || 7333;
  const st = S.remoteStatus || {};
  let info = '';
  if (r.http) {
    const base = `http://${st.ip || 'adresse-du-pc'}:${r.port || 7333}`;
    info = st.httpError ? L`Serveur indisponible : ${esc(st.httpError)}` :
      `${T("Adresses à appeler (requête GET) :")} <code>${base}/go</code> <code>/pause</code> <code>/stop</code> <code>/next</code> <code>/prev</code> <code>/cut</code> <code>/cue/3</code> ${T("(lance le cue 3). Sur le Stream Deck : action « Site web » avec l'option « Requête GET en arrière-plan ».")}<br>${T("Aussi :")} <code>/select/3</code> <code>/seek/10</code> <code>/seek/-10</code> <code>/seek/pct/50</code> <code>/volume/80</code> <code>/volume/up</code> <code>/live/toggle</code> <code>/test/toggle</code> <code>/bg/toggle</code> <code>/state</code> ${T("(état en direct, utilisé par le module Companion pour le Mirabox N4 Pro). Avancer dans un cue ne fonctionne pas en mode live.")}`;
  }
  if (st.failed && st.failed.length) info += `<br><span class="warn">${T("Touches déjà prises par un autre logiciel :")} ${st.failed.map(esc).join(', ')}</span>`;
  $('httpInfo').innerHTML = info;
}
function accelFromEvent(e) {
  const k = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  let key = /^F\d{1,2}$/.test(k) ? k : k.length === 1 ? k.toUpperCase() : ({ ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', ' ': 'Space', Enter: 'Return', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', Insert: 'Insert', MediaPlayPause: 'MediaPlayPause', MediaNextTrack: 'MediaNextTrack', MediaPreviousTrack: 'MediaPreviousTrack', MediaStop: 'MediaStop' })[k];
  if (!key) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.metaKey && 'Command', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  return [...mods, key].join('+');
}
$('remoteKeys').addEventListener('focusin', e => { if (e.target.dataset.act) { e.target.classList.add('capturing'); e.target.value = T('appuyer sur une touche…'); } });
$('remoteKeys').addEventListener('focusout', () => renderRemote());
$('remoteKeys').addEventListener('keydown', async e => {
  const inp = e.target;
  if (!inp.dataset.act) return;
  e.preventDefault(); e.stopPropagation();
  const r = { keys: {}, http: false, port: 7333, ...(S.config.remote || {}) };
  r.keys = { ...r.keys };
  if (e.key === 'Backspace' || e.key === 'Delete') delete r.keys[inp.dataset.act];
  else if (e.key === 'Escape') { inp.blur(); return; }
  else {
    const acc = accelFromEvent(e);
    if (!acc) return;
    if (!/^(Ctrl\+|Alt\+)*(Shift\+)?F(1[3-9]|2[0-4])$/.test(acc) && !/Ctrl|Alt/.test(acc) && !/^Media/.test(acc)) {
      toast(T('Touche sans modificateur : elle sera bloquée pour tous les logiciels. Mieux vaut F13 à F24 ou une combinaison Ctrl/Alt.'));
    }
    Object.keys(r.keys).forEach(a => { if (r.keys[a] === acc) delete r.keys[a]; });
    r.keys[inp.dataset.act] = acc;
  }
  inp.blur();
  await saveRemote(r);
});
async function saveRemote(r) {
  await saveConfig({ remote: r });
  S.remoteStatus = await api.invoke('remote-status');
  renderRemote();
}
$('chkHttp').addEventListener('change', e => saveRemote({ ...(S.config.remote || {}), http: e.target.checked }));
$('httpPort').addEventListener('change', e => saveRemote({ ...(S.config.remote || {}), port: Math.max(1024, Math.min(65535, Number(e.target.value) || 7333)) }));

/* ====================================================================== */
/*  Audio avancé : égaliseur 4 bandes + compresseur                        */
/* ====================================================================== */
const BAND_NAMES = [T('Grave'), T('Bas-médium'), T('Haut-médium'), T('Aigu')];
const BAND_COLORS = ['#6aa8ff', '#57c98b', '#e6b84a', '#d27cf0'];
const fmtDb = g => (g > 0 ? '+' : '') + (+g).toFixed(1) + ' dB';
const fmtHz = f => f >= 1000 ? (f / 1000).toFixed(f % 1000 ? 1 : 0) + ' kHz' : Math.round(f) + ' Hz';

function openFx() {
  const c = selCue();
  if (!c || c.type === 'image' || !editable()) return;
  $('fxModal').hidden = false;
  renderFx();
}
function renderFx() {
  const c = selCue();
  if (!c) { $('fxModal').hidden = true; return; }
  const fx = c.fx;
  $('fxCue').textContent = c.name;
  $('eqOn').checked = fx.eq.on;
  $('compOn').checked = fx.comp.on;
  $('compTh').value = fx.comp.threshold;
  $('compThVal').textContent = fx.comp.threshold + ' dB';
  $('eqBands').innerHTML = fx.eq.bands.map((b, i) => `<div class="eqBand" data-i="${i}">
      <b><i style="background:${BAND_COLORS[i]}"></i>${BAND_NAMES[i]}</b>
      <label>${T("Fréquence")} <input type="number" data-k="f" min="20" max="20000" step="1" value="${b.f}"></label>
      <label>${T("Gain")} <input type="range" data-k="g" min="-15" max="15" step="0.5" value="${b.g}"></label>
      <span class="gainv">${fmtDb(b.g)}</span>
      ${b.type === 'peaking' ? `<label>${T("Largeur Q")} <input type="number" data-k="q" min="0.1" max="18" step="0.1" value="${b.q}"></label>` : `<span class="hint">${T("Plateau")} ${i === 0 ? T('grave') : T('aigu')}</span>`}
    </div>`).join('');
  document.body.classList.toggle('fxoff-eq', !fx.eq.on);
  drawEq();
  updateGr();
}
function fxChanged(c, enabling) {
  cueChanged(c);
  if (enabling && playingIds().has(c.id) && c.engine === 'html') toast(T('Effets activés : ils s\'appliqueront au prochain lancement de ce cue'));
}
$('btnFx').onclick = openFx;
$('btnFxClose').onclick = () => { $('fxModal').hidden = true; };
$('fxModal').addEventListener('mousedown', e => { if (e.target.id === 'fxModal') $('fxModal').hidden = true; });
$('eqBands').addEventListener('input', e => {
  const c = selCue(), k = e.target.dataset.k;
  if (!c || !k) return;
  const i = +e.target.closest('.eqBand').dataset.i, b = c.fx.eq.bands[i];
  const v = parseFloat(e.target.value);
  if (!isFinite(v)) return;
  if (k === 'f') b.f = Math.max(20, Math.min(20000, v));
  if (k === 'g') { b.g = Math.max(-15, Math.min(15, v)); e.target.closest('.eqBand').querySelector('.gainv').textContent = fmtDb(b.g); }
  if (k === 'q') b.q = Math.max(0.1, Math.min(18, v));
  drawEq();
  fxChanged(c);
});
$('eqOn').addEventListener('change', e => { const c = selCue(); if (!c) return; c.fx.eq.on = e.target.checked; document.body.classList.toggle('fxoff-eq', !c.fx.eq.on); drawEq(); fxChanged(c, e.target.checked); });
$('compOn').addEventListener('change', e => { const c = selCue(); if (!c) return; c.fx.comp.on = e.target.checked; updateGr(); fxChanged(c, e.target.checked); });
$('compTh').addEventListener('input', e => { const c = selCue(); if (!c) return; c.fx.comp.threshold = +e.target.value; $('compThVal').textContent = c.fx.comp.threshold + ' dB'; fxChanged(c); });
$('btnFxReset').onclick = () => { const c = selCue(); if (!c) return; c.fx = defFx(); renderFx(); fxChanged(c); };

let eqOac = null;
function drawEq() {
  const c = selCue(), cv = $('eqCurve');
  if (!c) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const css = getComputedStyle(document.documentElement);
  const col = n => css.getPropertyValue(n).trim();
  if (!eqOac) eqOac = new OfflineAudioContext(1, 128, 48000);
  const N = 320, fr = new Float32Array(N);
  for (let i = 0; i < N; i++) fr[i] = 20 * Math.pow(1000, i / (N - 1));
  const X = f => Math.log(f / 20) / Math.log(1000) * W;
  const Y = db => H / 2 - db / 16 * (H / 2 - 12);
  g.clearRect(0, 0, W, H);
  g.font = '500 17px "Barlow Semi Condensed"'; g.fillStyle = col('--faint'); g.lineWidth = 1;
  for (const db of [-12, -6, 0, 6, 12]) {
    g.strokeStyle = db === 0 ? col('--line') : col('--line-soft');
    g.beginPath(); g.moveTo(0, Y(db) + .5); g.lineTo(W, Y(db) + .5); g.stroke();
    if (db) g.fillText((db > 0 ? '+' : '') + db, 6, Y(db) - 4);
  }
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    g.strokeStyle = col('--line-soft');
    g.beginPath(); g.moveTo(X(f) + .5, 0); g.lineTo(X(f) + .5, H); g.stroke();
    g.fillText(fmtHz(f), X(f) + 5, H - 8);
  }
  const total = new Float32Array(N);
  const eq = c.fx.eq;
  eq.bands.forEach((b, i) => {
    const f = eqOac.createBiquadFilter();
    f.type = b.type; f.frequency.value = b.f; f.gain.value = eq.on ? b.g : 0; f.Q.value = b.q;
    const mag = new Float32Array(N), ph = new Float32Array(N);
    f.getFrequencyResponse(fr, mag, ph);
    g.strokeStyle = BAND_COLORS[i]; g.globalAlpha = .55; g.lineWidth = 1.5; g.beginPath();
    for (let k = 0; k < N; k++) { const db = 20 * Math.log10(mag[k]); total[k] += db; const x = k / (N - 1) * W; k ? g.lineTo(x, Y(db)) : g.moveTo(x, Y(db)); }
    g.stroke(); g.globalAlpha = 1;
    g.fillStyle = BAND_COLORS[i];
    g.beginPath(); g.arc(X(b.f), Y(eq.on ? b.g : 0), 6, 0, Math.PI * 2); g.fill();
  });
  g.strokeStyle = eq.on ? col('--amber') : col('--faint'); g.lineWidth = 3; g.beginPath();
  for (let k = 0; k < N; k++) { const x = k / (N - 1) * W, y = Y(Math.max(-16, Math.min(16, total[k]))); k ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
}

// Les points de la courbe se déplacent à la souris : fréquence à l'horizontale, gain à la verticale, molette = largeur Q
let eqDrag = null, eqSent = 0;
function eqPos(e) {
  const cv = $('eqCurve'), r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height, W: cv.width, H: cv.height };
}
function eqHit(p) {
  const c = selCue();
  if (!c) return -1;
  const X = f => Math.log(f / 20) / Math.log(1000) * p.W, Y = db => p.H / 2 - db / 16 * (p.H / 2 - 12);
  let best = -1, bd = 26;
  c.fx.eq.bands.forEach((b, i) => { const d = Math.hypot(X(b.f) - p.x, Y(c.fx.eq.on ? b.g : 0) - p.y); if (d < bd) { bd = d; best = i; } });
  return best;
}
function eqApply(c) {
  const box = $('eqBands');
  c.fx.eq.bands.forEach((b, i) => {
    const el = box.querySelector(`.eqBand[data-i="${i}"]`);
    if (!el) return;
    el.querySelector('[data-k="f"]').value = b.f;
    el.querySelector('[data-k="g"]').value = b.g;
    const q = el.querySelector('[data-k="q"]'); if (q) q.value = b.q;
    el.querySelector('.gainv').textContent = fmtDb(b.g);
  });
  drawEq();
  const now = performance.now();
  if (now - eqSent > 70) { eqSent = now; fxChanged(c); }
}
$('eqCurve').addEventListener('pointerdown', e => {
  const c = selCue(), i = eqHit(eqPos(e));
  if (!c || i < 0) return;
  if (!c.fx.eq.on) { c.fx.eq.on = true; $('eqOn').checked = true; document.body.classList.remove('fxoff-eq'); }
  eqDrag = i;
  capture($('eqCurve'), e);
});
$('eqCurve').addEventListener('pointermove', e => {
  const c = selCue(), p = eqPos(e);
  if (eqDrag === null || !c) { $('eqCurve').style.cursor = eqHit(p) >= 0 ? 'grab' : 'default'; return; }
  const b = c.fx.eq.bands[eqDrag];
  b.f = Math.round(Math.max(20, Math.min(20000, 20 * Math.pow(1000, Math.max(0, Math.min(1, p.x / p.W))))));
  b.g = Math.round(Math.max(-15, Math.min(15, (p.H / 2 - p.y) / (p.H / 2 - 12) * 16)) * 2) / 2;
  $('eqCurve').style.cursor = 'grabbing';
  eqApply(c);
});
$('eqCurve').addEventListener('pointerup', () => { const c = selCue(); if (eqDrag !== null && c) { eqDrag = null; fxChanged(c); } });
$('eqCurve').addEventListener('wheel', e => {
  const c = selCue(), i = eqHit(eqPos(e));
  if (!c || i < 0 || c.fx.eq.bands[i].type !== 'peaking') return;
  e.preventDefault();
  const b = c.fx.eq.bands[i];
  b.q = Math.round(Math.max(0.1, Math.min(18, b.q * (e.deltaY < 0 ? 1.12 : 1 / 1.12))) * 100) / 100;
  eqApply(c);
}, { passive: false });

function updateGr() {
  const c = selCue();
  if (!c) return;
  let gr = null;
  for (const id of outIds()) { const st = S.outs[id]; if (st && st.cueId === c.id && st.gr != null) { gr = st.gr; break; } }
  const playing = playingIds().has(c.id);
  setBar($('grFill'), gr != null ? Math.min(1, -gr / 24) : 0);
  $('grVal').textContent = gr != null ? gr.toFixed(1) + ' dB' : '–';
  let note = '';
  if (!c.fx.comp.on) note = T('Activer le compresseur pour régler le seuil.');
  else if (!playing) note = T('Le vumètre de réduction de gain bouge quand ce cue joue.');
  else if (gr == null) note = T('Les effets s\'appliqueront au prochain lancement de ce cue.');
  $('fxNote').textContent = note;
}

/* ====================================================================== */
/*  ATEM                                                                   */
/* ====================================================================== */
const ATEM_TR = [['cut', T('Coupe')], ['auto', T('Transition auto')], ['preview', T('Preview seulement')]];
const ATEM_AU = [['none', T('Ne rien changer')], ['on', T('Activer l\'audio de l\'entrée')], ['afv', T('Audio suit la vidéo (AFV)')]];
// Nom du mélangeur dans les textes : « l'ATEM » devient « le GoStream »…
function isGs() { return !!(S.config && S.config.atem && S.config.atem.kind === 'gostream'); }
function mx(t) { return !isGs() ? t : String(t).replace(/à l'ATEM/g, 'au GoStream').replace(/L'ATEM/g, 'Le GoStream').replace(/l'ATEM/g, 'le GoStream').replace(/ATEM/g, 'GoStream'); }
const atemInputName = id => { const i = (S.atem.inputs || []).find(x => x.id === Number(id)); return i ? i.name : T('entrée ') + id; };

function atemSummary(c) {
  if (!c.atem) return '';
  const one = a => `${atemInputName(a.input)}, ${ATEM_TR.find(t => t[0] === a.transition)[1].split(' (')[0].toLowerCase()}` +
    (a.audio !== 'none' ? `, ${a.audio === 'on' ? T('audio activé') : T('audio AFV')}` : '') + (a.delay ? L`, après ${a.delay} s` : '');
  const parts = [];
  if (c.atem.start.on) parts.push(T('Au lancement : ') + one(c.atem.start) + '.');
  if (c.atem.end.on) parts.push(T('À la fin : ') + one(c.atem.end) + '.');
  return parts.join(' ') || T('Aucune commande pour ce cue.');
}

async function runAtem(act, isTest) {
  const go = async () => {
    const r = await api.invoke('atem-run', act);
    if (!r.ok) toast(mx(T('ATEM : ')) + r.msg);
    else if (isTest) toast(mx(T('Commande envoyée à l\'ATEM')));
  };
  if (act.delay > 0 && !isTest) setTimeout(go, act.delay * 1000); else go();
}

function fireAtemEnd(cueId) {
  if (S.atemEndDone.has(cueId) || peerRole() === 'backup') return;
  S.atemEndDone.add(cueId);
  const c = cueById(cueId);
  if (atemOn() && c && c.atem && c.atem.end.on) runAtem(c.atem.end);
}

function openAtem() {
  const c = selCue();
  if (!c || !editable()) return;
  $('atemModal').hidden = false;
  renderAtemModal();
}
function renderAtemModal() {
  const c = selCue();
  if (!c) { $('atemModal').hidden = true; return; }
  $('atemCue').textContent = c.name;
  const st = S.atem;
  $('atemH').textContent = mx(T('Commandes ATEM'));
  $('atemConnInfo').textContent = mx(st.status === 'connected'
    ? L`Connecté à ${st.model || T('l\'ATEM')} (${(st.inputs || []).length} entrées).`
    : T('L\'ATEM n\'est pas connecté pour l\'instant. Les commandes peuvent déjà être préparées ; les entrées se nomment automatiquement une fois connecté.'));
  for (const k of ['start', 'end']) {
    const a = c.atem[k];
    const inputs = st.inputs && st.inputs.length ? st.inputs : null;
    let inSel;
    if (inputs) {
      const list = inputs.some(i => i.id === a.input) ? inputs : [...inputs, { id: a.input, name: T('Entrée ') + a.input }];
      inSel = `<select data-k="input">${list.map(i => `<option value="${i.id}" ${i.id === a.input ? 'selected' : ''}>${esc(i.name)} (${i.id})</option>`).join('')}</select>`;
    } else inSel = `<input type="number" data-k="input" min="0" max="9999" value="${a.input}">`;
    const opts = (list, v) => list.map(([val, lab]) => `<option value="${val}" ${val === v ? 'selected' : ''}>${lab}</option>`).join('');
    $(k === 'start' ? 'atemStart' : 'atemEnd').innerHTML = `
      <label class="chk big"><input type="checkbox" data-k="on" ${a.on ? 'checked' : ''}> ${k === 'start' ? T('Au lancement du cue') : T('À la fin du cue')}</label>
      <p class="hint">${k === 'start' ? mx(T('Envoyé au GO, après le délai choisi. La transition auto utilise le type et la durée réglés sur l\'ATEM.')) : T('Envoyé quand le cue se termine, ou quand on fait Noir ou Coupe pendant qu\'il joue. Rien n\'est envoyé si un autre cue le remplace.')}</p>
      <div class="atemBlock ${a.on ? '' : 'off'}" data-sec="${k}">
        <label>${T("Entrée")} ${inSel}</label>
        <label>${T("Transition")} <select data-k="transition">${opts(ATEM_TR, a.transition)}</select></label>
        <label>${T("Audio")} <select data-k="audio">${opts(ATEM_AU, a.audio)}</select></label>
        <label>${T("Délai (s)")} <input type="number" data-k="delay" min="0" max="60" step="0.1" value="${a.delay}"></label>
        <button class="small" data-test="1">${T("Tester")}</button>
      </div>`;
    $(k === 'start' ? 'atemStart' : 'atemEnd').dataset.sec = k;
  }
}
$('btnAtemCue').onclick = openAtem;
$('btnAtemClose').onclick = () => { $('atemModal').hidden = true; };
$('atemModal').addEventListener('mousedown', e => { if (e.target.id === 'atemModal') $('atemModal').hidden = true; });
$('atemModal').addEventListener('change', e => {
  const c = selCue(), k = e.target.dataset.k, sec = e.target.closest('section') && e.target.closest('section').dataset.sec;
  if (!c || !k || !sec) return;
  const a = c.atem[sec];
  if (k === 'on') a.on = e.target.checked;
  else if (k === 'input') a.input = Number(e.target.value) || 0;
  else if (k === 'delay') a.delay = Math.max(0, Math.min(60, parseFloat(e.target.value) || 0));
  else a[k] = e.target.value;
  setDirty(); render(); updateInspector(false);
  if (k === 'on') renderAtemModal();
});
$('atemModal').addEventListener('click', e => {
  if (!e.target.dataset.test) return;
  const c = selCue(), sec = e.target.closest('section').dataset.sec;
  runAtem(c.atem[sec], true);
});

function updateAtemUi() {
  const st = S.atem, on = atemOn();
  const ind = $('atemInd');
  ind.hidden = !on;
  ind.className = 'atemInd ' + (st.status === 'connected' ? 'ok' : 'bad');
  ind.textContent = isGs() ? 'GoStream' : 'ATEM';
  ind.title = mx(st.status === 'connected' ? L`ATEM connecté : ${st.model}` : st.status === 'connecting' ? T('Connexion à l\'ATEM…') : T('ATEM non connecté')) + (st.error ? ' : ' + st.error : '');
  const txt = { off: T('Désactivé'), connecting: T('Connexion en cours…') + (st.error && st.kind === 'gostream' ? ' (' + st.error + ')' : ''), connected: st.audio === 'gostream' ? L`Connecté : ${st.model} (${(st.inputs || []).length} sources)` : L`Connecté : ${st.model} (${(st.inputs || []).length} entrées, audio ${st.audio === 'fairlight' ? 'Fairlight' : st.audio === 'classic' ? T('classique') : T('non détecté')})`, error: T('Erreur : ') + (st.error || '') }[st.status] || '';
  $('atemMeLbl').hidden = isGs();
  $('gsHint').hidden = !isGs();
  $('atemStatusTxt').textContent = txt;
  if (!$('atemModal').hidden) renderAtemModal();
  updateInspector(false);
}
$('atemEnabled').addEventListener('change', e => saveConfig({ atem: { ...S.config.atem, enabled: e.target.checked } }));
$('atemKind').addEventListener('change', async e => { await saveConfig({ atem: { ...S.config.atem, kind: e.target.value } }); updateAtemUi(); render(); });
const stageCfg = () => ({ enabled: $('stageOn').checked, displayId: $('stageDisp').value ? Number($('stageDisp').value) : null,
  fullscreen: $('stageFull').value === 'auto' ? null : $('stageFull').value === 'full' });
['stageOn', 'stageDisp', 'stageFull'].forEach(id => $(id).addEventListener('change', async () => { await saveConfig({ stage: stageCfg() }); sendStage(true); }));
async function saveOsc() {
  await saveConfig({ osc: { enabled: $('oscOn').checked, port: Math.max(1024, Math.min(65535, Number($('oscPort').value) || 8000)) } });
  S.remoteStatus = await api.invoke('remote-status');
  renderSettings();
}
$('oscOn').addEventListener('change', saveOsc);
$('oscPort').addEventListener('change', saveOsc);

/* ---------- MIDI (Web MIDI, avec apprentissage) ---------- */
let midiAccess = null, midiLearn = null;
const midiLabel = m => m ? L`${m.t === 'note' ? T('Note') : 'CC'} ${m.n}, canal ${m.ch + 1}` : T('non assigné');
async function initMidi() {
  const cfg = S.config.midi || {};
  const want = cfg.enabled && !isSimple();
  if (!want) { if (midiAccess) for (const i of midiAccess.inputs.values()) i.onmidimessage = null; return; }
  if (!midiAccess) {
    try { midiAccess = await navigator.requestMIDIAccess(); }
    catch { S.midiError = T('Accès MIDI refusé par le système'); renderMidi(); return; }
    midiAccess.onstatechange = () => { attachMidi(); renderMidi(); };
  }
  attachMidi();
  renderMidi();
}
function attachMidi() {
  if (!midiAccess) return;
  const cfg = S.config.midi || {};
  for (const inp of midiAccess.inputs.values()) {
    inp.onmidimessage = cfg.enabled && !isSimple() && (!cfg.input || inp.name === cfg.input) ? onMidi : null;
  }
}
function onMidi(e) {
  const [st, d1, d2] = e.data;
  const type = st & 0xf0, ch = st & 0x0f;
  const cfg = S.config.midi || {};
  if (type === 0xC0) { if (cfg.pc && !midiLearn) remoteAction('cue', d1 + 1); return; }
  let ev = null;
  if (type === 0x90 && d2 > 0) ev = { t: 'note', ch, n: d1 };
  else if (type === 0xB0 && d2 > 0) ev = { t: 'cc', ch, n: d1 };
  if (!ev) return;
  if (midiLearn) {
    const map = { ...(cfg.map || {}) };
    Object.keys(map).forEach(k => { const m = map[k]; if (m.t === ev.t && m.ch === ev.ch && m.n === ev.n) delete map[k]; });
    map[midiLearn] = ev;
    midiLearn = null;
    saveConfig({ midi: { ...cfg, map } }).then(renderMidi);
    return;
  }
  for (const [a, m] of Object.entries(cfg.map || {})) if (m.t === ev.t && m.ch === ev.ch && m.n === ev.n) remoteAction(a);
}
function renderMidi() {
  const cfg = S.config.midi || {};
  $('midiOn').checked = !!cfg.enabled;
  $('midiPc').checked = !!cfg.pc;
  const names = midiAccess ? [...midiAccess.inputs.values()].map(i => i.name) : [];
  if (cfg.input && !names.includes(cfg.input)) names.push(cfg.input);
  $('midiInput').innerHTML = [`<option value="">${T("Tous les appareils")}</option>`, ...names.map(n => `<option ${n === cfg.input ? 'selected' : ''}>${esc(n)}</option>`)].join('');
  $('midiMap').innerHTML = REMOTE_ACTIONS.map(([a, label]) => `<label>${label}<button class="small ${midiLearn === a ? 'primary' : ''}" data-learn="${a}">${midiLearn === a ? T('Appuyer sur le contrôleur…') : esc(midiLabel((cfg.map || {})[a]))}</button></label>`).join('');
  $('midiInfo').textContent = S.midiError ? S.midiError : cfg.enabled ? (names.length ? T('Cliquer sur une case, puis appuyer sur la touche ou le bouton du contrôleur MIDI.') : T('Aucun appareil MIDI détecté pour l\'instant.')) : '';
}
$('midiMap').addEventListener('click', e => {
  const b = e.target.closest('[data-learn]');
  if (!b) return;
  if (!(S.config.midi && S.config.midi.enabled)) { toast(T('Activer d\'abord la commande MIDI')); return; }
  midiLearn = midiLearn === b.dataset.learn ? null : b.dataset.learn;
  renderMidi();
});
$('midiOn').addEventListener('change', e => saveConfig({ midi: { ...S.config.midi, enabled: e.target.checked } }));
$('midiPc').addEventListener('change', e => saveConfig({ midi: { ...S.config.midi, pc: e.target.checked } }));
$('midiInput').addEventListener('change', e => saveConfig({ midi: { ...S.config.midi, input: e.target.value } }));

/* ---------- Mode simple / avancé ---------- */
async function setUiMode(mode) {
  if (mode === S.config.uiMode) return;
  if (mode === 'simple') {
    const lost = [];
    if (S.config.outputs.length > 1) lost.push(L`seule la première sortie reste active (${S.config.outputs.length - 1} autre(s) mise(s) de côté)`);
    if (S.config.atem && S.config.atem.enabled) lost.push(mx(T('l\'ATEM est déconnecté')));
    if (S.config.stage && S.config.stage.enabled) lost.push(T('le retour plateau est fermé'));
    const r = S.config.remote || {};
    if (r.http || Object.keys(r.keys || {}).length || (S.config.osc || {}).enabled || (S.config.midi || {}).enabled) lost.push(T('la télécommande, l\'OSC et le MIDI sont coupés'));
    if (S.cues.some(c => fxActive(c) || (c.crop && (c.crop.l || c.crop.r || c.crop.t || c.crop.b)))) lost.push(T('l\'audio avancé et le cadrage des cues restent appliqués, mais ne sont plus modifiables'));
    if (lost.length && !confirm(T('Passer en mode simple ?\n\n') + lost.map(x => '- ' + x).join('\n') + T('\n\nRien n\'est supprimé : tout revient en repassant en mode avancé.'))) return;
    if (!$('fxModal').hidden) $('btnFxClose').click();
    if (!$('atemModal').hidden) $('btnAtemClose').click();
  }
  await saveConfig({ uiMode: mode });
  sendRoute(null);
  toast(mode === 'simple' ? T('Mode simple : une sortie, options essentielles') : T('Mode avancé : toutes les options'));
  if (!$('settings').hidden) renderSettings();
}
$('modeSimple').onclick = () => setUiMode('simple');
$('modeAdv').onclick = () => setUiMode('advanced');

/* ---------- Menu d'ajout ---------- */
$('btnAddMore').onclick = e => {
  const m = $('addMenu'), r = e.currentTarget.getBoundingClientRect();
  m.style.left = r.left + 'px'; m.style.top = (r.bottom + 4) + 'px';
  m.hidden = !m.hidden;
};
$('addMenu').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (!b) return; $('addMenu').hidden = true; addSpecial(b.dataset.add); });
document.addEventListener('mousedown', e => { if (!e.target.closest('#addMenu, #btnAddMore')) $('addMenu').hidden = true; });

/* ---------- Easter egg ---------- */
document.querySelector('.egg').addEventListener('dblclick', () => toast(T('Point Vidéo : fait avec soin en France, pour celles et ceux qui tiennent la régie.')));

/* ---------- Vérification avant show ---------- */
async function runCheck() {
  const items = [];
  const add = (lvl, txt) => items.push([lvl, txt]);
  const list = playable();
  // Fichiers effacés, déplacés ou revenus depuis le chargement du show
  for (const c of list) {
    if (!c.path || c.probing) continue;
    const ex = await api.invoke('exists', c.path);
    if (!ex && c.err !== NOT_FOUND) { c.err = NOT_FOUND; renderSoon(); }
    else if (ex && c.err === NOT_FOUND) await probe(c);
  }
  if (!list.length) add('bad', T('Le show est vide : ajouter des médias ou un compte à rebours.'));
  const missing = list.filter(c => c.err === NOT_FOUND);
  if (missing.length) add('bad', L`Fichier introuvable : ${missing.map(c => `${cueNum(c)}. ${c.name}`).join(', ')}. Double-clic sur le cue dans la liste pour le relier.`);
  const errs = list.filter(c => c.err && c.err !== NOT_FOUND);
  if (errs.length) add('bad', L`Lecture impossible : ${errs.map(c => `${cueNum(c)}. ${c.name} (${c.err})`).join(', ')}.`);
  const probing = list.filter(c => c.probing || c.conv);
  if (probing.length) add('warn', L`Analyse ou conversion en cours : ${probing.map(c => c.name).join(', ')}.`);
  const ff = list.filter(c => c.engine === 'ff');
  const heavy = ff.filter(c => c.meta && c.meta.w >= 3000);
  if (heavy.length) add('warn', L`Lecture directe 4K (très gourmande) : ${heavy.map(c => `${cueNum(c)}. ${c.name}`).join(', ')}. Mieux vaut convertir en H.264 (clic sur le badge).`);
  else if (ff.length) add('info', L`${ff.length} cue(s) en lecture directe (ProRes ou autre) : à tester sur cette machine.`);
  if (isSplit()) {
    const ids = outIds();
    const bad = list.filter(c => (c.outputs || []).some(id => !ids.includes(id)));
    if (bad.length) add('warn', L`Sortie absente sur ce PC pour : ${bad.map(c => c.name).join(', ')} (repli sur ${outName(ids[0])}).`);
  }
  const atemCues = list.filter(c => c.atem && (c.atem.start.on || c.atem.end.on));
  if (atemCues.length) {
    if (!atemOn()) add('info', mx(L`${atemCues.length} cue(s) ont des commandes ATEM, mais le pilotage ATEM est désactivé.`));
    else if (S.atem.status !== 'connected') add('bad', mx(L`L'ATEM n'est pas connecté alors que ${atemCues.length} cue(s) lui envoient des commandes.`));
    else add('ok', mx(L`ATEM connecté (${S.atem.model}).`));
  }
  for (const [id, p] of Object.entries(S.backgrounds)) {
    if (outIds().includes(id) && !(await api.invoke('exists', p))) add('bad', L`Image de fond introuvable pour ${outName(id)} : ${fileName(p)}.`);
  }
  const counts = list.filter(c => c.type === 'countdown' && c.cd.mode === 'clock' && !/^\d{1,2}:\d{2}$/.test(c.cd.at || ''));
  if (counts.length) add('warn', L`Compte à rebours sans heure de fin : ${counts.map(c => c.name).join(', ')}.`);
  if (S.cpu && S.cpu.sys >= 85) add('warn', L`Le processeur est déjà chargé à ${S.cpu.sys} % : fermer les autres logiciels.`);
  if (S.dirty) add('warn', T('Le show a des modifications non enregistrées.'));
  let total = 0, open = false;
  for (const c of list) {
    const d = effDuration(c);
    if (!d || c.loopMode === 'infinite' || c.type === 'countdown' && c.cd.mode === 'clock') { if (c.type !== 'image') open = open || c.loopMode === 'infinite'; }
    total += d * (c.type !== 'image' && c.type !== 'countdown' && c.loopMode === 'count' ? c.loopCount : 1);
  }
  add('info', L`${list.length} cue(s), durée totale des médias : ${fmt(total)}${open ? T(' (sans compter les boucles infinies)') : ''}.`);
  const bad = items.filter(i => i[0] === 'bad').length, warn = items.filter(i => i[0] === 'warn').length;
  const sum = $('checkSummary');
  sum.className = 'checksum ' + (bad ? 'bad' : warn ? 'warn' : 'ok');
  sum.textContent = bad ? L`${bad} problème(s) à corriger avant le show` : warn ? L`Prêt, avec ${warn} point(s) à surveiller` : T('Tout est prêt pour le show');
  $('checkList').innerHTML = items.map(([l, t]) => `<li class="${l}">${esc(t)}</li>`).join('');
}
$('btnCheck').onclick = () => { $('checkModal').hidden = false; runCheck(); };
$('btnCheckAgain').onclick = runCheck;
$('btnCheckClose').onclick = () => { $('checkModal').hidden = true; };
$('checkModal').addEventListener('mousedown', e => { if (e.target.id === 'checkModal') $('checkModal').hidden = true; });
$('atemIp').addEventListener('change', e => saveConfig({ atem: { ...S.config.atem, ip: e.target.value.trim() } }));
$('atemMe').addEventListener('change', e => saveConfig({ atem: { ...S.config.atem, me: Number(e.target.value) } }));

/* ---------- Touche de lancement par cue ---------- */
const RESERVED = ['P', 'M'];
// Lettre telle qu'elle est écrite sur le clavier (AZERTY, QWERTZ…), pas sa position sur un clavier américain
const letterOf = e => (/^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : /^Key[A-Z]$/.test(e.code) && !/^[ -~]$/.test(e.key) ? e.code.slice(3) : null);
function cueKeyFromEvent(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  let key = null;
  if (/^F([1-9]|1[0-2])$/.test(e.key)) key = e.key;
  else if (letterOf(e)) key = letterOf(e);
  else if (/^Digit\d$/.test(e.code) && e.shiftKey) key = e.code.slice(5);
  if (!key) return null;
  if (!e.shiftKey && RESERVED.includes(key)) return null;
  return (e.shiftKey ? 'Shift+' : '') + key;
}
let keyCapture = false;
$('fKey').addEventListener('focus', () => { keyCapture = true; $('fKey').value = T('appuyer sur une touche…'); $('fKey').classList.add('capturing'); });
$('fKey').addEventListener('blur', () => { keyCapture = false; $('fKey').classList.remove('capturing'); const c = selCue(); $('fKey').value = c && c.key ? c.key : ''; });
$('fKey').addEventListener('keydown', e => {
  e.preventDefault(); e.stopPropagation();
  const c = selCue();
  if (!c) return;
  if (e.key === 'Escape') { $('fKey').blur(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') { c.key = ''; cueChanged(c); $('fKey').blur(); return; }
  const acc = cueKeyFromEvent(e);
  if (!acc) { toast(T('Choisir une lettre (sauf P et M), une touche F1 à F12, ou Maj + chiffre')); return; }
  const other = S.cues.find(x => x !== c && x.key === acc);
  if (other) { other.key = ''; toast(L`Touche ${acc} retirée de « ${other.name} »`); }
  c.key = acc;
  cueChanged(c);
  $('fKey').blur();
});

/* ---------- Alertes en coin d'écran ---------- */
function showAlert(kind, title, text, ms) {
  const box = $('dispAlert');
  clearTimeout(dispTimer);
  box.className = 'dispAlert ' + kind;
  $('dispTitle').textContent = title;
  $('dispText').textContent = text;
  box.hidden = false;
  if (ms) dispTimer = setTimeout(() => { box.hidden = true; }, ms);
}

/* ---------- PC de secours ---------- */
function renderPeer() {
  const b = S.config.backup || { role: 'off', peer: '', port: 7400 };
  $('peerRole').value = b.role; $('peerIp').value = b.peer; $('peerPort').value = b.port;
  $('peerInfo').textContent = b.role === 'off' ? T('Mettre le même show (mêmes médias) sur les deux PC, puis indiquer sur chacun son rôle et l\'adresse IP de l\'autre.')
    : b.role === 'main' ? T('Ce PC pilote. Indicateur « Secours » en bas : vert = le secours suit, orange = son show est différent, rouge = absent.')
    : T('Ce PC suit le principal : ne rien toucher ici pendant le show. « Prendre la main » (en bas) le rend autonome si le principal tombe.');
}
['peerRole', 'peerIp', 'peerPort'].forEach(id => $(id).addEventListener('change', async () => {
  const ip = $('peerIp').value.trim();
  if (ip && !/^[\w.-]+$/.test(ip)) { toast(T('Adresse IP invalide')); return; }
  S.peer.takenOver = false; S.peer.seen = 0; S.peer.alerted = false;
  await saveConfig({ backup: { role: $('peerRole').value, peer: ip, port: Number($('peerPort').value) || 7400 } });
}));
const peerRole = () => (isSimple() ? 'off' : (S.config.backup && S.config.backup.role) || 'off');
function peerTell(msg) { if (peerRole() === 'main') api.peerSend(msg); }
const showSig = () => S.cues.length + ':' + S.cues.map(c => c.id).join('').length + ':' + (S.cues[0] ? S.cues[0].id : '') + ':' + (S.cues.length ? S.cues[S.cues.length - 1].id : '');
S.peer = { seen: 0, alerted: false, takenOver: false, lastFix: 0, sig: '' };
setInterval(() => {
  const role = peerRole();
  updatePeerUi();
  if (role === 'off') return;
  const outs = {};
  for (const id of outIds()) { const st = S.outs[id]; outs[id] = st && st.cueId ? { cueId: st.cueId, time: st.time, paused: st.paused, ended: st.ended } : null; }
  api.peerSend(role === 'main' ? { type: 'state', role, sig: showSig(), outs, sel: S.selId } : { type: 'hello', role, sig: showSig() });
  // Plus de nouvelles de l'autre PC depuis 3 s
  const lost = performance.now() - S.peer.seen > 3500;
  if (lost && S.peer.seen && !S.peer.alerted) {
    S.peer.alerted = true;
    if (role === 'backup') showAlert('bad', T('Le PC principal ne répond plus'), T('Ce PC de secours continue de jouer. Pour piloter le show d\'ici : « Prendre la main » en bas de l\'écran.'), 0);
    else showAlert('bad', T('PC de secours absent'), T('Le PC de secours ne répond plus : le show continue ici normalement.'), 10000);
  }
}, 1000);
function onPeer(m) {
  const role = peerRole();
  if (role === 'off') return;
  const wasLost = S.peer.alerted;
  S.peer.seen = performance.now();
  S.peer.sig = m.sig || S.peer.sig;
  if (wasLost) { S.peer.alerted = false; showAlert('ok', role === 'backup' ? T('PC principal de retour') : T('PC de secours connecté'), T('La liaison entre les deux PC est rétablie.'), 6000); }
  if (role !== 'backup' || S.peer.takenOver) return;
  // Le secours applique ce que fait le principal
  if (m.type !== 'state' && m.type !== 'hello') S.peer.cmdAt = performance.now();
  switch (m.type) {
    case 'go': { S.peer.goAt = performance.now(); const c = cueById(m.cueId); if (c) goCue(c, false, true); break; }
    case 'black': api.toOutput(m.only || null, { type: 'black', fade: Math.max(0, +m.fade || 0) }); break;
    case 'pause': api.toOutput(null, { type: 'pause', paused: !!m.paused, noRestart: true }); break;
    case 'seek': api.toOutput(null, { type: 'seek', cueId: m.cueId, t: Math.max(0, +m.t || 0) }); break;
    case 'state': {
      if (m.sel && m.sel !== S.selId && cueById(m.sel)) select(m.sel);
      const now = performance.now();
      // Juste après une commande, l'état reçu peut dater d'avant : il ferait revenir au cue précédent
      if (now - S.peer.lastFix < 2000 || now - (S.peer.cmdAt || 0) < 1500) break;
      for (const id of outIds()) {
        const want = m.outs && m.outs[id], have = S.outs[id];
        if (want && want.cueId && !want.ended) {
          const c = cueById(want.cueId);
          if (!c || c.probing || c.err === NOT_FOUND) continue;
          const clock = c.type === 'countdown' && c.cd.mode === 'clock';   // calé sur l'heure de chaque PC : rien à rattraper
          if (!have || have.cueId !== want.cueId || (have.ended && !want.ended && want.time < (have.time || 0) - 0.5)) { S.peer.lastFix = now; goCue(c, false, true); if (!clock) setTimeout(() => api.toOutput([id], { type: 'seek', cueId: c.id, t: want.time + 0.5 }), 500); }
          else if (!clock && Math.abs((have.time || 0) - want.time) > 0.35) { S.peer.lastFix = now; api.toOutput([id], { type: 'seek', cueId: c.id, t: want.time + 0.05 }); }
          if (have && have.cueId === want.cueId && !!have.paused !== !!want.paused) api.toOutput([id], { type: 'pause', paused: !!want.paused });
        } else if (!want && have && have.cueId) { S.peer.lastFix = now; api.toOutput([id], { type: 'black', fade: 0.3 }); }
      }
      break;
    }
  }
}
function updatePeerUi() {
  const role = peerRole(), el = $('peerInd');
  el.hidden = role === 'off';
  if (role === 'off') { document.body.classList.remove('follower'); return; }
  const ok = performance.now() - S.peer.seen < 3500 && S.peer.seen;
  const same = !S.peer.sig || S.peer.sig === showSig();
  setCls(el, 'atemInd ' + (ok ? (same ? 'ok' : 'warn') : 'bad'));
  setT(el, role === 'main' ? T('Secours') : T('Principal'));
  el.title = role === 'main' ? (ok ? (same ? T('PC de secours connecté, il suit le show') : T('PC de secours connecté, mais son show est différent')) : T('PC de secours absent'))
    : (ok ? (same ? T('PC principal connecté : ce PC le suit') : T('PC principal connecté, mais le show est différent')) : T('PC principal absent'));
  const follow = role === 'backup' && !S.peer.takenOver;
  if (document.body.classList.contains('follower') !== follow) document.body.classList.toggle('follower', follow);
}
$('btnTakeOver').onclick = () => {
  if (!confirm(T('Prendre la main sur ce PC de secours ? Il ne suivra plus le PC principal.'))) return;
  S.peer.takenOver = true; updatePeerUi(); toast(T('Ce PC pilote maintenant le show'));
};

/* ---------- Alerte : écran déconnecté / reconnecté ---------- */
let dispTimer = null;
function displayAlert(m) {
  const box = $('dispAlert');
  clearTimeout(dispTimer);
  const who = [...(m.outputs || []), ...(m.stage ? [T('Retour plateau')] : [])];
  if (m.kind === 'removed') {
    box.className = 'dispAlert bad';
    $('dispTitle').textContent = T('Écran déconnecté');
    $('dispText').textContent = L`Un écran ${m.label} vient de se déconnecter.` +
      (who.length ? L` Concerné : ${who.join(', ')}. ${who.length > 1 ? T('Ces sorties sont') : T('Cette sortie est')} replacée${who.length > 1 ? 's' : ''} sur un autre écran ou en fenêtre ; ${who.length > 1 ? T('elles reviendront') : T('elle reviendra')} toute seule à la reconnexion.` : T(' Aucune sortie ne l\'utilisait.'));
  } else {
    box.className = 'dispAlert ok';
    $('dispTitle').textContent = T('Écran reconnecté');
    $('dispText').textContent = L`Écran ${m.label} détecté.` + (who.length ? L` ${who.join(', ')} ${who.length > 1 ? T('sont revenus') : T('est revenu')} dessus.` : '');
    dispTimer = setTimeout(() => { box.hidden = true; }, 8000);
  }
  box.hidden = false;
}
$('dispClose').onclick = () => { $('dispAlert').hidden = true; };

/* ---------- Charge processeur ---------- */
function updateCpu(m) {
  S.cpu = m;
  setT($('cpuVal'), m.sys + ' %');
  setBar($('cpuFill'), m.sys / 100);
  const box = $('cpuBox');
  setCls(box, 'cpu' + (m.sys >= 85 ? ' high' : m.sys >= 60 ? ' mid' : ''));
  box.title = L`Processeur de l'ordinateur : ${m.sys} % (${m.cores} cœurs). Point Vidéo, hors décodage ffmpeg : ${m.own} %.`;
}

/* ====================================================================== */
/*  Thème                                                                  */
/* ====================================================================== */
function setTheme(t) {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
  try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch {}
  document.querySelectorAll('.themes button').forEach(b => b.classList.toggle('on', b.dataset.theme === document.documentElement.dataset.theme));
}
document.querySelectorAll('.themes button').forEach(b => { b.onclick = () => setTheme(b.dataset.theme); });

async function loadAudio() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
    const sel = $('selAudio');
    const saved = localStorage.getItem('sinkId') || '';
    const label = d => d.label || (d.deviceId === 'default' ? T('Périphérique par défaut') : T('Sortie audio'));
    sel.innerHTML = devs.map(d => `<option value="${esc(d.deviceId)}">${esc(label(d))}</option>`).join('');
    const present = !saved || devs.some(d => d.deviceId === saved);
    if (present && saved) sel.value = saved;
    // Carte son choisie débranchée : alerte et repli sur la carte par défaut ; elle reprend toute seule au rebranchement
    if (saved && !present && !S.sinkLost) {
      S.sinkLost = true;
      showAlert('bad', T('Carte son déconnectée'), T('La carte son choisie n\'est plus détectée : le son passe par la carte par défaut. Il reviendra sur la carte choisie dès qu\'elle sera rebranchée.'), 0);
    } else if (saved && present && S.sinkLost) {
      S.sinkLost = false;
      showAlert('ok', T('Carte son reconnectée'), T('Le son repasse par la carte choisie.'), 6000);
    }
    const id = present ? (sel.value || '') : '';
    if (id !== S.sinkId || S.firstSink !== true) { S.sinkId = id; S.firstSink = true; api.toOutput(null, { type: 'sink', id }); }
  } catch { /* pas d'accès aux périphériques */ }
}
/* ---------- Routage audio : stéréo ou mono, sur les sorties choisies de la carte ---------- */
S.route = (() => { try { return JSON.parse(localStorage.getItem('audioRoute')) || { mode: 'stereo', ch: 0 }; } catch { return { mode: 'stereo', ch: 0 }; } })();
function sendRoute(targets) {
  const r = isSimple() ? { mode: 'stereo', ch: 0 } : S.route;
  api.toOutput(targets || null, { type: 'route', mode: r.mode, ch: r.ch });
}
function renderAudioRoute() {
  const n = Math.max(2, S.audioChannels || 2), r = S.route;
  $('audioMode').value = r.mode;
  const opts = [];
  if (r.mode === 'mono') for (let i = 0; i < n; i++) opts.push([i, L`Sortie ${i + 1}`]);
  else for (let i = 0; i + 1 < n; i += 2) opts.push([i, L`Sorties ${i + 1} et ${i + 2}`]);
  if (!opts.some(o => o[0] === r.ch)) opts.push([r.ch, L`${r.mode === 'mono' ? T('Sortie ') + (r.ch + 1) : T('Sorties ') + (r.ch + 1) + T(' et ') + (r.ch + 2)} (absente de cette carte)`]);
  $('audioCh').innerHTML = opts.map(([v, l]) => `<option value="${v}" ${v === r.ch ? 'selected' : ''}>${l}</option>`).join('');
  $('audioChInfo').textContent = L`La carte son choisie annonce ${n} ${n > 1 ? T("canaux") : T("canal")} de sortie.` +
    (n <= 2 ? T(' Si la carte en a plus, régler son format sur 4, 6 ou 8 canaux dans les paramètres son de Windows (Propriétés > Configurer), puis rouvrir ce réglage.') : '');
}
function saveRoute() {
  try { localStorage.setItem('audioRoute', JSON.stringify(S.route)); } catch {}
  sendRoute(null);
  renderAudioRoute();
}
$('audioMode').addEventListener('change', e => { S.route = { mode: e.target.value, ch: e.target.value === 'stereo' ? S.route.ch - (S.route.ch % 2) : S.route.ch }; saveRoute(); });
$('audioCh').addEventListener('change', e => { S.route = { ...S.route, ch: Number(e.target.value) || 0 }; saveRoute(); });

$('selAudio').addEventListener('change', e => {
  S.sinkId = e.target.value;
  S.sinkLost = false;
  try { localStorage.setItem('sinkId', S.sinkId); } catch {}
  api.toOutput(null, { type: 'sink', id: S.sinkId });
  e.target.blur();
});
if (navigator.mediaDevices) navigator.mediaDevices.ondevicechange = loadAudio;

// Muet master : coupe le son des sorties sans perdre le réglage du volume
function masterOut() { return S.muted ? 0 : S.master / 100; }
function showMaster() {
  $('masterVal').textContent = S.muted ? T('MUET') : S.master;
  $('masterVal').classList.toggle('muted', !!S.muted);
}
function setMute(on) {
  S.muted = !!on; showMaster(); keepSession();
  api.toOutput(null, { type: 'master', value: masterOut() });
}
$('masterVal').addEventListener('click', () => setMute(!S.muted));
$('masterVal').title = T('Cliquer pour couper / rétablir le son (muet)');
$('rngMaster').addEventListener('input', e => {
  S.master = Number(e.target.value);
  if (S.muted && S.master > 0) S.muted = false;   // toucher le volume enlève le muet
  showMaster(); keepSession();
  api.toOutput(null, { type: 'master', value: masterOut() });
});

/* ====================================================================== */
/*  Show : nouveau / ouvrir / enregistrer                                  */
/* ====================================================================== */
function confirmDiscard() {
  return !S.dirty || confirm(T('Le show contient des modifications non enregistrées. Continuer quand même ?'));
}

function newShow() {
  if (!editable() || !confirmDiscard()) return;
  S.cues = []; S.showPath = null; S.backgrounds = {};
  api.invoke('autosave-clear');
  sendBackgrounds(null);
  setDirty(false);
  select(null);
  historyReset();
}

function loadShowData(r) {
  if (!r) return;
  if (r.error) { toast(r.error); return; }
  S.showPath = r.filePath;
  const ids = outIds(), seen = new Set();
  const goodId = id => { let x = typeof id === 'string' && /^[\w-]{1,40}$/.test(id) && !seen.has(id) ? id : uid(); seen.add(x); return x; };
  S.cues = r.data.cues.map(c => {
    const type = ['video', 'image', 'audio', 'countdown', 'section'].includes(c.type) ? c.type : typeOf(c.path || '') || 'video';
    const crop = c.crop || {};
    return {
      id: goodId(c.id), name: String(c.name || baseName(c.path || T('Sans nom'))), path: c.path || '', type,
      fade: num(c.fade, DEFAULT_FADE), fadeOut: num(c.fadeOut, 1),
      end: END_LABELS[c.end] ? c.end : 'hold',
      loopMode: ['none', 'infinite', 'count'].includes(c.loopMode) ? c.loopMode : (c.end === 'loop' ? 'infinite' : 'none'),
      loopCount: Math.max(2, Math.round(num(c.loopCount, 2))),
      vol: Math.min(200, Math.round(num(c.vol, 100))), afIn: num(c.afIn), afOut: num(c.afOut),
      in: num(c.in), out: num(c.out), dur: num(c.dur),
      crop: { l: num(crop.l), r: num(crop.r), t: num(crop.t), b: num(crop.b) },
      fit: ['contain', 'cover', 'stretch'].includes(c.fit) ? c.fit : 'contain',
      outputs: (Array.isArray(c.outputs) ? c.outputs : []).filter(x => typeof x === 'string' && /^\w{1,8}$/.test(x)),
      fx: normFx(c.fx), atem: normAtem(c.atem), note: String(c.note || '').slice(0, 300), color: COLORS[c.color] ? c.color : '',
      key: typeof c.key === 'string' && /^(Shift\+)?([A-Z]|F([1-9]|1[0-2])|\d)$/.test(c.key) ? c.key : '',
      cd: type === 'countdown' ? { mode: c.cd && c.cd.mode === 'clock' ? 'clock' : 'duration', dur: num(c.cd && c.cd.dur, 600),
        at: /^\d{1,2}[:hH]\d{2}$/.test(String((c.cd && c.cd.at) || '')) ? String(c.cd.at) : '', label: String((c.cd && c.cd.label) ?? T('Reprise dans')), size: ['s', 'm', 'l'].includes(c.cd && c.cd.size) ? c.cd.size : 'm' } : undefined,
      engine: type === 'image' ? 'image' : type === 'countdown' ? 'countdown' : type === 'section' ? 'section' : 'html'
    };
  });
  S.cues.forEach(c => { if (!c.outputs.length) c.outputs = [ids[0]]; });
  if (r.data.settings && r.data.settings.blackFade != null) $('fBlackFade').value = r.data.settings.blackFade;
  const bgs = r.data.settings && r.data.settings.backgrounds;
  S.backgrounds = Object.fromEntries(Object.entries(bgs && typeof bgs === 'object' ? bgs : {}).filter(([k, v]) => /^\w{1,8}$/.test(k) && typeof v === 'string' && v));
  sendBackgrounds(null);
  const missing = new Set(S.cues.flatMap(c => c.outputs).filter(id => !ids.includes(id)));
  S.cues.filter(c => c.path).forEach(probe);
  setDirty(false);
  select(playable()[0] ? playable()[0].id : (S.cues[0] ? S.cues[0].id : null));
  historyReset();
  if (S.showPath) toast(L`Show « ${baseName(S.showPath)} » chargé` +
    (missing.size ? L` — attention : ${[...missing].map(shortOut).join(', ')} n'existe pas ici (cues envoyés sur ${outName(ids[0])})` : ''));
}

async function openShow() {
  if (!editable() || !confirmDiscard()) return;
  loadShowData(await api.invoke('open-show'));
}

function showData() {
  return {
    app: 'point-video', version: 3,
    settings: { blackFade: blackFade(), backgrounds: S.backgrounds },
    cues: S.cues.map(c => ({
      id: c.id, name: c.name, path: c.path, type: c.type, fade: c.fade, fadeOut: c.fadeOut, end: c.end,
      loopMode: c.loopMode, loopCount: c.loopCount, vol: c.vol, afIn: c.afIn, afOut: c.afOut,
      in: c.in, out: c.out, dur: c.dur, crop: c.crop, fit: c.fit, outputs: c.outputs, fx: c.fx, atem: c.atem,
      note: c.note, color: c.color, cd: c.cd, key: c.key || ''
    }))
  };
}
async function saveShow(saveAs) {
  if (S.saving) return;
  S.saving = true;
  let p;
  const rev = S.rev || 0;
  try { p = await api.invoke('save-show', { data: showData(), filePath: S.showPath, saveAs }); }
  catch (e) { p = { error: e.message }; }
  finally { S.saving = false; }
  if (p && p.error) { showAlert('bad', T('Enregistrement impossible'), L`Le show n'a pas été enregistré (${p.error}). Essayer « Enregistrer sous » vers un autre dossier. La sauvegarde automatique reste active.`, 15000); return; }
  if (!p) return;
  S.showPath = p;
  if ((S.rev || 0) === rev) { setDirty(false); api.invoke('autosave-clear'); }
  else updateTitle();   // modifié pendant l'enregistrement : il reste quelque chose à enregistrer
  toast(T('Show enregistré'));
}

/* ---------- Sauvegarde automatique (toutes les minutes) ---------- */
setInterval(() => {
  if (S.dirty && S.cues.length) api.invoke('autosave', { data: showData(), showPath: S.showPath });
}, 60000);
async function checkRecovery() {
  const a = await api.invoke('autosave-get');
  if (!a || !a.data || !Array.isArray(a.data.cues)) return false;
  // Relance pour changer de langue : on reprend le show tel quel, sans question
  if (a.relaunch) {
    loadShowData({ filePath: a.showPath || null, data: a.data });
    if (a.dirty) { setDirty(true); api.invoke('autosave', { data: showData(), showPath: S.showPath }); } else api.invoke('autosave-clear');
    return true;
  }
  if (!a.data.cues.length) return false;
  const when = new Date(a.savedAt).toLocaleString(T('fr-FR'), { dateStyle: 'short', timeStyle: 'short' });
  if (confirm(L`Point Vidéo ne s'est pas fermé normalement.\n\nUn show non enregistré a été sauvegardé automatiquement le ${when} (${a.data.cues.length} cues${a.showPath ? ', « ' + baseName(a.showPath) + ' »' : ''}).\n\nLe récupérer ?`)) {
    loadShowData({ filePath: a.showPath || null, data: a.data });
    setDirty(true);
    toast(T('Show récupéré : penser à l\'enregistrer'));
    return true;
  }
  api.invoke('autosave-clear');
  return false;
}

/* ---------- Langue ---------- */
function renderLang() {
  $('selLang').value = S.config.lang || I18N.getLang();
  $('chkAskLang').checked = S.config.askLang !== false;
}
$('chkAskLang').addEventListener('change', () => saveConfig({ askLang: $('chkAskLang').checked }));
$('selLang').addEventListener('change', async () => {
  const lang = $('selLang').value;
  await saveConfig({ lang });
  if (lang === I18N.getLang()) return;
  // Message affiché dans la langue choisie
  const msg = lang === 'en' ? I18N.EN['Redémarrer Point Vidéo maintenant pour changer de langue ? Le show en cours est conservé.']
    : 'Redémarrer Point Vidéo maintenant pour changer de langue ? Le show en cours est conservé.';
  if (!confirm(msg)) { toast(T('La langue change au prochain démarrage de Point Vidéo.')); return; }
  await api.invoke('autosave', { data: showData(), showPath: S.showPath, relaunch: true, dirty: S.dirty });
  api.invoke('relaunch');
});

$('btnNew').onclick = newShow;
$('btnOpen').onclick = openShow;
$('btnSave').onclick = e => saveShow(e.shiftKey);
$('btnSaveAs').onclick = () => saveShow(true);
$('btnUndo').onclick = () => { $('showMenu').hidden = true; undo(); };
$('btnRedo').onclick = () => { $('showMenu').hidden = true; redo(); };
$('btnShowMenu').onclick = e => {
  const m = $('showMenu'), r = e.currentTarget.getBoundingClientRect();
  m.style.left = r.left + 'px'; m.style.top = (r.bottom + 4) + 'px';
  m.hidden = !m.hidden;
};
$('showMenu').addEventListener('click', e => { if (e.target.closest('button')) $('showMenu').hidden = true; });
document.addEventListener('mousedown', e => { if (!e.target.closest('#showMenu, #btnShowMenu')) $('showMenu').hidden = true; });
$('btnAddEmpty').onclick = () => $('btnAdd').click();
$('btnAdd').onclick = async () => {
  if (!editable()) return;
  const paths = await api.invoke('open-media', {});
  const i = selIndex();
  if (paths.length) addFiles(paths, i >= 0 ? i + 1 : null);
};
$('fBlackFade').addEventListener('change', () => setDirty());

/* ====================================================================== */
/*  Liste : clics, glisser-déposer                                         */
/* ====================================================================== */
const body = $('cueBody');
body.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  if (e.target.closest('[data-conv]')) { e.stopPropagation(); convertCue(cueById(tr.dataset.id)); return; }
  select(tr.dataset.id);
});
body.addEventListener('dblclick', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr || e.target.closest('[data-conv]') || S.locked) return;
  const c = cueById(tr.dataset.id);
  if (c && c.err === NOT_FOUND) replaceFile(c);
});
body.addEventListener('dragstart', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr || S.locked) { e.preventDefault(); return; }
  S.dragId = tr.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', S.dragId);
});
body.addEventListener('dragend', () => { S.dragId = null; clearDropMarks(); });

function clearDropMarks() {
  document.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  $('listPane').classList.remove('dropping');
}
function dropIndex(e) {
  const tr = e.target.closest && e.target.closest('tr[data-id]');
  if (!tr) return { index: S.cues.length, tr: null, after: true };
  const r = tr.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  const i = S.cues.findIndex(c => c.id === tr.dataset.id);
  return { index: after ? i + 1 : i, tr, after };
}

const pane = $('listPane');
pane.addEventListener('dragover', e => {
  e.preventDefault();
  clearDropMarks();
  if (S.locked) { e.dataTransfer.dropEffect = 'none'; return; }
  const isFiles = [...e.dataTransfer.types].includes('Files');
  e.dataTransfer.dropEffect = isFiles ? 'copy' : 'move';
  const { tr, after } = dropIndex(e);
  if (tr) tr.classList.add(after ? 'drop-after' : 'drop-before');
  else if (isFiles) pane.classList.add('dropping');
});
pane.addEventListener('dragleave', e => { if (e.target === pane) clearDropMarks(); });
pane.addEventListener('drop', e => {
  e.preventDefault();
  const { index } = dropIndex(e);
  clearDropMarks();
  const files = [...e.dataTransfer.files];
  if (files.length) addFiles(files.map(f => api.pathForFile(f)).filter(Boolean), index);
  else if (S.dragId) moveCue(S.dragId, index);
  S.dragId = null;
});
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());

/* ====================================================================== */
/*  Clavier                                                                */
/* ====================================================================== */
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.blur(); });
document.addEventListener('keydown', e => {
  const t = e.target;
  const typing = (t.tagName === 'INPUT' && !['range', 'checkbox', 'radio'].includes(t.type)) || t.tagName === 'TEXTAREA';
  const k = e.key.toLowerCase();

  if (cmdKey(e) && k === 's') {
    e.preventDefault();
    if (e.repeat) return;
    if (typing && !keyCapture) t.blur();   // la valeur en cours de saisie fait partie de l'enregistrement
    saveShow(e.shiftKey);
    return;
  }
  // Fenêtre de réglage ouverte : pas d'ouverture de show, de nouveau show ni d'annulation « en aveugle » derrière elle
  const modalOpen = ['mapModal', 'warpModal', 'settings', 'fxModal', 'atemModal', 'checkModal', 'webModal'].some(id => !$(id).hidden);
  if (modalOpen && cmdKey(e) && ['o', 'n', 'z', 'y'].includes(k)) { e.preventDefault(); return; }
  if (cmdKey(e) && k === 'o') { e.preventDefault(); openShow(); return; }
  if (cmdKey(e) && k === 'n') { e.preventDefault(); newShow(); return; }
  if (cmdKey(e) && k === 'l') { e.preventDefault(); setLocked(!S.locked); return; }
  if (cmdKey(e) && !typing && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo(); return; }
  if (keyCapture) return;
  const modal = ['mapModal', 'warpModal', 'settings', 'fxModal', 'atemModal', 'checkModal', 'webModal'].find(id => !$(id).hidden);
  if (modal) { if (e.key === 'Escape' && !typing) { if (modal === 'warpModal') $('warpCancel').click(); else if (modal === 'mapModal') mapClose(); else $(modal).hidden = true; } return; }

  if (typing) {
    if (e.key === 'Enter' || e.key === 'Escape') t.blur();
    return;
  }
  if (t.tagName === 'SELECT' && e.code !== 'Space' && e.key !== 'Escape') return;
  if (cmdKey(e) && k === 'd') { e.preventDefault(); const c = selCue(); if (c) duplicateCue(c.id); return; }
  // Touche assignée à un cue : le lance directement
  const acc = cueKeyFromEvent(e);
  if (acc) { const c = S.cues.find(x => x.key === acc && isPlayable(x)); if (c) { e.preventDefault(); if (!e.repeat) goCue(c, false); return; } }

  const letter = !e.ctrlKey && !e.altKey && !e.metaKey ? letterOf(e) : null;
  switch (letter ? 'Key' + letter : e.code) {
    case 'Space': e.preventDefault(); if (!e.repeat) go(); break;
    case 'Escape': e.preventDefault(); toBlack(e.shiftKey); break;
    case 'KeyP': e.preventDefault(); togglePause(); break;
    case 'KeyM': e.preventDefault(); toggleMonitor(); break;
    case 'ArrowDown':
    case 'ArrowUp': {
      e.preventDefault();
      if (!S.cues.length) break;
      const i = nextPlayableIndex(selIndex(), e.code === 'ArrowDown' ? 1 : -1);
      if (i >= 0) select(S.cues[i].id);
      break;
    }
    case 'Home': e.preventDefault(); if (S.cues[0]) select(S.cues[0].id); break;
    case 'End': e.preventDefault(); if (S.cues.length) select(S.cues[S.cues.length - 1].id); break;
    case 'Delete': e.preventDefault(); { const c = selCue(); if (c) removeCue(c.id); } break;
    default: {
      // Pads 1 à 10 au clavier (vue Pads)
      const d = /^Digit(\d)$/.exec(e.code) || /^Numpad(\d)$/.exec(e.code);
      if (d && S.view === 'pads' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const c = playable()[d[1] === '0' ? 9 : Number(d[1]) - 1];
        if (c && !e.repeat) goCue(c, false);
      }
    }
  }
});
window.addEventListener('resize', updateCropOverlay);

/* ====================================================================== */
/*  Démarrage                                                              */
/* ====================================================================== */
try { if (localStorage.getItem('advanced')) { $('chkAdvanced').checked = true; document.body.classList.add('advanced'); } } catch {}
try { setTheme(localStorage.getItem('theme') || 'dark'); } catch { setTheme('dark'); }
try { S.view = localStorage.getItem('view') === 'pads' ? 'pads' : 'list'; } catch {}
$('viewList').classList.toggle('on', S.view === 'list');
$('viewPads').classList.toggle('on', S.view === 'pads');
$('btnBg').classList.toggle('on', S.bgOn);
api.invoke('remote-status').then(st => { S.remoteStatus = st; });
api.invoke('atem-state').then(st => { S.atem = st; updateAtemUi(); });
updateTitle();
render();
updateInspector();
updatePreview();
const session = api.invoke('session-get').catch(() => null);
refreshConfig().then(async () => {
  const s = await session;
  if (s) { S.master = Math.max(0, Math.min(100, Number(s.master))); if (!Number.isFinite(S.master)) S.master = 100; $('rngMaster').value = S.master; S.muted = !!s.muted; showMaster(); S.bgOn = s.bgOn !== false; $('btnBg').classList.toggle('on', S.bgOn); }
  // La carte son choisie est connue avant d'écrire aux sorties (sinon le son repasserait un instant par celle par défaut)
  await Promise.race([loadAudio(), new Promise(r => setTimeout(r, 1500))]);
  resyncOutput(null);
  if (!S.ffmpeg) toast(T('ffmpeg absent : la lecture directe des ProRes est désactivée'));
});
historyReset();
(async () => {
  const s = await session;
  if (s && s.data && Array.isArray(s.data.cues)) {
    // La fenêtre de régie a planté et vient de se recharger : on reprend exactement où on en était
    loadShowData({ filePath: s.showPath || null, data: s.data });
    if (s.dirty) setDirty(true);
    if (s.selId && cueById(s.selId)) select(s.selId);
    if (s.locked) setLocked(true);
    showAlert('ok', T('Régie rechargée'), T('La fenêtre de régie a rencontré un problème et vient d\'être rechargée. Les sorties n\'ont pas été interrompues.'), 10000);
  } else {
    // Après un plantage, la récupération passe avant le show double-cliqué
    const r = await api.invoke('launch-file');
    if (!(await checkRecovery()) && r) loadShowData(r);
  }
  S.booted = true;
  keepSession();
})();

/* ---------- Télécommande sur téléphone / tablette ---------- */
function webRemoteUi(st) {
  S.web = st;
  const b = $('btnWebRemote');
  b.classList.toggle('on', !!st.on);
  const n = (st.clients || []).length;
  b.textContent = st.on ? T('Télécommande : active') + (n ? ` (${n})` : '') : T('Télécommande');
  if ($('webModal').hidden) return;
  if (document.activeElement !== $('webOn')) $('webOn').checked = !!st.wanted;
  if (document.activeElement !== $('webPort')) $('webPort').value = st.port;
  if (document.activeElement !== $('webPin')) $('webPin').value = st.pin || '';
  $('webLive').hidden = !st.on;
  $('webErr').hidden = !st.error; $('webErr').textContent = st.error ? L`Télécommande indisponible : ${st.error}` : '';
  if (st.qr && $('webQr').src !== st.qr) $('webQr').src = st.qr;
  $('webUrl').textContent = st.url + (st.pin ? '  ·  PIN ' + st.pin : '');
  $('webOthers').textContent = st.others && st.others.length ? L`Si le téléphone ne trouve pas Point Vidéo (plusieurs cartes réseau) : ${st.others.join(', ')}` : '';
  $('webClients').textContent = n ? L`Connectés : ${st.clients.map(c => `${c.device} (${c.ip})`).join(', ')}` : T('Aucun appareil connecté pour l\'instant.');
}
async function webRefresh() { webRemoteUi(await api.invoke('web-remote-status')); }
async function webSave() {
  const web = { on: $('webOn').checked, port: Number($('webPort').value) || 8080, pin: $('webPin').value.replace(/\D/g, '').slice(0, 8) };
  await saveConfig({ remote: { ...S.config.remote, web } });
  setTimeout(webRefresh, 500);
}
$('btnWebRemote').onclick = () => { $('webModal').hidden = false; webRefresh(); };
$('webClose').onclick = () => { $('webModal').hidden = true; };
$('webOn').onchange = webSave;
$('webPort').onchange = webSave;
$('webPin').onchange = webSave;
$('webPin').oninput = () => { $('webPin').value = $('webPin').value.replace(/\D/g, '').slice(0, 8); };
webRefresh();
setInterval(() => { if (!$('webModal').hidden) webRefresh(); }, 2000);
$('webModal').addEventListener('mousedown', e => { if (e.target.id === 'webModal') $('webModal').hidden = true; });
