'use strict';
const { app, BrowserWindow, ipcMain, dialog, screen, session, powerSaveBlocker, globalShortcut, shell } = require('electron');
// Appli installée : les messages (console, avertissements, erreurs imprévues) vont dans un fichier journal et jamais
// dans la sortie standard. Lancée depuis le Finder, l'écriture dans la console pouvait faire planter l'appli au
// démarrage (macOS 26). Journal : ~/Library/Logs/Point Vidéo Bêta/main.log (Mac), %APPDATA%\Point Vidéo Bêta\logs (Windows).
if (app.isPackaged || process.env.PV_LOGFILE) {
  const fsx = require('fs'), px = require('path');
  let file = null;
  const txt = a => (a instanceof Error ? a.stack || String(a) : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })());
  const write = (lvl, args) => {
    try {
      if (!file) { const dir = process.env.PV_LOGFILE ? px.dirname(process.env.PV_LOGFILE) : app.getPath('logs'); fsx.mkdirSync(dir, { recursive: true }); file = process.env.PV_LOGFILE || px.join(dir, 'main.log'); try { if (fsx.statSync(file).size > 2e6) fsx.renameSync(file, file + '.old'); } catch {} }
      fsx.appendFileSync(file, `${new Date().toISOString()} ${lvl} ${args.map(txt).join(' ')}\n`);
    } catch {}
  };
  for (const k of ['log', 'info', 'warn', 'error', 'debug', 'trace']) console[k] = (...a) => write(k, a);
  process.removeAllListeners('warning');
  process.on('warning', w => write('warning', [w]));
  process.on('uncaughtException', e => write('uncaught', [e]));
  process.on('unhandledRejection', e => write('rejection', [e]));
  write('start', [app.getVersion(), process.platform, process.arch, process.versions.electron]);
  global.pvMark = m => { if (process.env.PV_LOGFILE) write('mark', [m]); };
}
const pvMark = m => { try { global.pvMark && global.pvMark(m); } catch {} };
const http = require('http');
const dgram = require('dgram');
const os = require('os');
const I18N = require('./i18n');
const { T, L } = I18N;

// Version bêta : autre nom, donc autre dossier de réglages et autre instance (installable à côté de la version normale)
const BETA = (() => { try { return !!require('./package.json').beta; } catch { return false; } })();
pvMark('avant setName');
app.setName(BETA ? 'Point Vidéo Bêta' : 'Point Vidéo');
pvMark('avant lock');
// Une seule instance : relancer Point Vidéo ramène la fenêtre existante (et ouvre le show double-cliqué)
const gotLock = process.env.PV_MULTI ? true : app.requestSingleInstanceLock();
pvMark('lock ' + gotLock);
if (!gotLock) app.quit();
if (process.env.PV_USERDATA) app.setPath('userData', process.env.PV_USERDATA);
if (process.platform === 'win32') app.setAppUserModelId('fr.pointvideo.app');
const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
pvMark("const crypto = require('crypto");

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Windows : ne jamais considérer une sortie comme « masquée » (sinon Chromium peut cesser de la dessiner)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

/* ---------- ffmpeg ---------- */
let ffmpegPath = null;
try {
  ffmpegPath = require('ffmpeg-static');
  if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');
  if (ffmpegPath && !fs.existsSync(ffmpegPath)) ffmpegPath = null;
} catch { ffmpegPath = null; }

const MEDIA_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv', 'avi', 'mxf', 'mpg', 'mpeg', 'ts', 'm2ts', 'mts', 'wmv', 'flv',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp',
  'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus', 'aif', 'aiff'];

let controlWin = null;
const outputs = new Map();   // id -> { win, cfg }
let dirty = false;
let quitting = false;

const send = (win, channel, msg) => { if (win && !win.isDestroyed()) win.webContents.send(channel, msg); };
const preloadPath = path.join(__dirname, 'preload.js');
pvMark('const preloadPath = path.join(');
const iconPath = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'];

/* ====================================================================== */
/*  Configuration (propre à la machine)                                    */
/* ====================================================================== */
const configFile = () => path.join(app.getPath('userData'), 'config.json');
let config = { mode: 'mirror', outputs: [{ id: 'o1', name: T('Sortie 1'), displayId: null, fullscreen: null }], monitorFps: 15,
  remote: { keys: {}, http: false, port: 7333 }, atem: { enabled: false, kind: 'atem', ip: '192.168.10.240', me: 0 },
  uiMode: 'advanced', stage: { enabled: false, displayId: null, fullscreen: null }, preloadWhilePlaying: false,
  osc: { enabled: false, port: 8000 }, midi: { enabled: false, input: '', map: {}, pc: false } };
const simple = () => config.uiMode === 'simple';
// Correction de trapèze : décalage de chaque coin, en fraction de la largeur / hauteur (-0,45 à 0,45)
function normWarp(w) {
  const k = ['tl', 'tr', 'br', 'bl'], out = {};
  for (const c of k) {
    const v = w && Array.isArray(w[c]) ? w[c] : [0, 0];
    out[c] = [Math.max(-0.45, Math.min(0.45, Number(v[0]) || 0)), Math.max(-0.45, Math.min(0.45, Number(v[1]) || 0))];
  }
  return out;
}
const PRIO = (os.constants && os.constants.priority) || {};
const setPid = (pid, level) => { try { if (pid) os.setPriority(pid, level); } catch {} };
// Les sorties et le processus graphique passent devant la fenêtre de régie
// Windows : quand on survole l'icône dans la barre des tâches, l'aperçu « Peek » masque les autres fenêtres.
// Les sorties en sont exclues (DWMWA_EXCLUDED_FROM_PEEK) : l'image à l'antenne ne passe plus jamais au noir.
function noPeek(win) {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) return;
  try {
    const b = win.getNativeWindowHandle();
    const hwnd = (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString();
    const ps = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class PVDwm { [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s); }
'@
$v = 1
[void][PVDwm]::DwmSetWindowAttribute([IntPtr]${hwnd}, 12, [ref]$v, 4)
`;
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
  } catch {}
}

function boostPlayback() {
  for (const o of outputs.values()) if (!o.win.isDestroyed()) setPid(o.win.webContents.getOSProcessId(), PRIO.PRIORITY_ABOVE_NORMAL);
  try { app.getAppMetrics().filter(m => m.type === 'GPU').forEach(m => setPid(m.pid, PRIO.PRIORITY_ABOVE_NORMAL)); } catch {}
}
const mappingOn = () => !simple() && config.mode === 'mapping';
const MAP_OUT = () => ({ id: 'map', name: T('Mapping'), displayId: null, fullscreen: null, map: true });
const effOutputs = () => (simple() ? config.outputs.slice(0, 1) : mappingOn() ? [MAP_OUT()] : config.outputs);

/* ---------- Mapping : réglages ---------- */
const clampN = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
function normMapping(m) {
  m = m && typeof m === 'object' ? m : {};
  const comp = { w: clampN(m.comp && m.comp.w, 64, 16384, 1920) | 0, h: clampN(m.comp && m.comp.h, 64, 16384, 1080) | 0 };
  const outs = (Array.isArray(m.outputs) ? m.outputs : []).slice(0, 4).map((o, i) => {
    o = o || {};
    const src = o.src || {};
    const g = o.grid || {};
    const cols = clampN(g.cols, 2, 9, 2) | 0, rows = clampN(g.rows, 2, 9, 2) | 0;
    let pts = Array.isArray(g.pts) && g.pts.length === cols * rows ? g.pts.map(p => [clampN(p && p[0], -1, 2, 0), clampN(p && p[1], -1, 2, 0)]) : null;
    if (!pts) { pts = []; for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) pts.push([k / (cols - 1), j / (rows - 1)]); }
    const b = o.blend || {};
    return {
      id: String(o.id || 'ABCD'[i]).slice(0, 8), name: String(o.name || L`Projecteur ${i + 1}`).slice(0, 40),
      displayId: o.displayId ?? null,
      src: { x: clampN(src.x, 0, 16384, 0), y: clampN(src.y, 0, 16384, 0), w: clampN(src.w, 16, 16384, comp.w), h: clampN(src.h, 16, 16384, comp.h) },
      rot: [0, 90, 180, 270].includes(+o.rot) ? +o.rot : 0, flipH: !!o.flipH, flipV: !!o.flipV,
      blend: { l: clampN(b.l, 0, 8192, 0), r: clampN(b.r, 0, 8192, 0), t: clampN(b.t, 0, 8192, 0), b: clampN(b.b, 0, 8192, 0) },
      curve: clampN(o.curve, 0.5, 4, 2), gamma: clampN(o.gamma, 1, 3, 2.2), black: clampN(o.black, 0, 0.3, 0),
      grid: { cols, rows, pts },
      masks: (Array.isArray(o.masks) ? o.masks : []).slice(0, 16).filter(p => Array.isArray(p) && p.length >= 3)
        .map(p => p.slice(0, 64).map(q => [clampN(q && q[0], -1, 2, 0), clampN(q && q[1], -1, 2, 0)]))
    };
  });
  // Identifiants et écrans en double (fichier modifié à la main, ancien réglage) : un seul projecteur par écran
  const ids = new Set(), disps = new Set();
  for (const o of outs) {
    if (ids.has(o.id)) o.id = 'ABCDEFGH'.split('').find(c => !ids.has(c) && !outs.some(x => x !== o && x.id === c));
    ids.add(o.id);
    if (o.displayId != null) { if (disps.has(String(o.displayId))) o.displayId = null; else disps.add(String(o.displayId)); }
  }
  if (!outs.length) outs.push(normMapping({ comp, outputs: [{ id: 'A' }] }).outputs[0]);
  return { comp, outputs: outs };
}

// Emplacement de chaque projecteur dans la fenêtre de mapping. La fenêtre couvre tous les écrans choisis ;
// sans écran choisi, elle s'ouvre en fenêtre d'aperçu et les sorties y sont posées côte à côte.
// Écran de la régie : celui où se trouve la fenêtre de contrôle (sinon l'écran principal).
// Il ne sert jamais de projecteur : la fenêtre du mapping (toujours au premier plan) le rendrait inutilisable.
function controlDisplay() {
  try { if (controlWin && !controlWin.isDestroyed()) return screen.getDisplayMatching(controlWin.getBounds()); } catch {}
  return screen.getPrimaryDisplay();
}
function mappingLayout() {
  const m = config.mapping, displays = screen.getAllDisplays(), ctl = controlDisplay();
  const found = m.outputs.map(o => displays.find(d => o.displayId != null && d.id === Number(o.displayId)) || null);
  const blocked = m.outputs.filter((o, i) => found[i] && found[i].id === ctl.id).map(o => o.name);
  const chosen = found.map(d => (d && d.id !== ctl.id ? d : null));
  const used = chosen.filter(Boolean);
  const preview = (reason) => {
    const wa = ctl.workArea;
    const W = Math.min(1280, wa.width - 120), n = m.outputs.length;
    const cell = W / n, H = Math.round(cell * 9 / 16 + 0);
    const views = m.outputs.map((o, i) => ({ id: o.id, x: Math.round(i * cell), y: 0, w: Math.round(cell), h: H }));
    return { span: false, bounds: { x: wa.x + 60, y: wa.y + 60, width: Math.round(W), height: Math.max(240, H) }, views, blocked, reason };
  };
  if (!used.length) return preview(blocked.length ? 'control' : null);
  const x0 = Math.min(...used.map(d => d.bounds.x)), y0 = Math.min(...used.map(d => d.bounds.y));
  const x1 = Math.max(...used.map(d => d.bounds.x + d.bounds.width)), y1 = Math.max(...used.map(d => d.bounds.y + d.bounds.height));
  const hits = d => d.bounds.x < x1 && d.bounds.x + d.bounds.width > x0 && d.bounds.y < y1 && d.bounds.y + d.bounds.height > y0;
  // La fenêtre couvre le rectangle englobant les projecteurs : si l'écran de la régie est dedans, aperçu en fenêtre à la place
  if (hits(ctl)) return preview('covers');
  const views = m.outputs.map((o, i) => {
    const d = chosen[i];
    return d ? { id: o.id, x: d.bounds.x - x0, y: d.bounds.y - y0, w: d.bounds.width, h: d.bounds.height } : null;
  }).filter(Boolean);
  return { span: true, bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, views, blocked, reason: blocked.length ? 'control' : null,
           covers: displays.filter(d => !used.includes(d) && hits(d)).map(d => d.id) };
}
function placeMapping() {
  const o = outputs.get('map');
  if (!o || o.win.isDestroyed()) return;
  const lay = mappingLayout(), win = o.win;
  const b = win.getBounds(), key = JSON.stringify(lay.bounds);
  const there = o.placed === key && (lay.span ? b.x === lay.bounds.x && b.y === lay.bounds.y && b.width === lay.bounds.width && b.height === lay.bounds.height : onScreen(b));
  o.placed = key;
  if (!there) {
    setFull(win, false);
    if (isMac) win.setSimpleFullScreen(false);
    win.setBounds(lay.bounds);
  }
  win.setAlwaysOnTop(lay.span, 'screen-saver');
  // Aperçu en fenêtre (aucun projecteur sur un écran) : on peut la déplacer en la faisant glisser
  win.setMovable(!lay.span);
  win.webContents.executeJavaScript(`document.documentElement.style.webkitAppRegion = '${lay.span ? 'no-drag' : 'drag'}'; 0`).catch(() => {});
  send(win, 'cmd', { type: 'mapviews', views: lay.views });
  send(win, 'cmd', { type: 'mapping', cfg: config.mapping });
  send(controlWin, 'status', { type: 'map-layout', span: lay.span, covers: lay.covers || [], blocked: lay.blocked || [], reason: lay.reason || null });
}
// Secours : Ctrl+Maj+F12 (Cmd+Maj+F12 sur Mac) masque / réaffiche toutes les fenêtres de sortie
// (mapping compris), par exemple si une sortie recouvre l'écran de la régie.
let outputsHidden = false;
function toggleMappingWindow() {
  outputsHidden = !outputsHidden;
  for (const [id, o] of outputs) {
    if (o.win.isDestroyed()) continue;
    if (outputsHidden) o.win.hide(); else { o.win.showInactive(); placeOutput(id); }
  }
  if (controlWin && !controlWin.isDestroyed()) { controlWin.show(); controlWin.focus(); }
  send(controlWin, 'status', { type: 'map-hidden', hidden: outputsHidden });
}
ipcMain.on('mapping-live', (_e, m) => {
  // Réglage en direct depuis l'éditeur : appliqué tout de suite, enregistré à la fin
  config.mapping = normMapping(m);
  const o = outputs.get('map');
  if (o && !o.win.isDestroyed()) {
    const lay = mappingLayout();
    const b = o.win.getBounds();
    if (o.placed !== JSON.stringify(lay.bounds) || (lay.span && (b.x !== lay.bounds.x || b.y !== lay.bounds.y || b.width !== lay.bounds.width || b.height !== lay.bounds.height))) placeMapping();
    else { send(o.win, 'cmd', { type: 'mapviews', views: lay.views }); send(o.win, 'cmd', { type: 'mapping', cfg: config.mapping }); }
  }
});
ipcMain.on('mapping-save', () => saveConfig());

/* ---------- Mapping : vérification des écrans des projecteurs ---------- */
// Tous les projecteurs doivent avoir la même fréquence (sinon saccades et décalages) et la même échelle d'affichage
// (sinon la fenêtre qui les couvre est mal découpée). Sur Mac, une fenêtre ne peut couvrir plusieurs écrans
// que si « Les écrans disposent d'espaces distincts » est désactivé.
function mappingDisplays() {
  const all = screen.getAllDisplays(), primary = screen.getPrimaryDisplay();
  const seen = new Set(), list = [];
  for (const o of config.mapping.outputs) {
    const d = all.find(x => o.displayId != null && x.id === Number(o.displayId));
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    list.push({ d, name: o.name, idx: all.indexOf(d) + 1, primary: d.id === primary.id });
  }
  return list;
}
function macSpansDisplays() {
  try { return String(spawnSync('defaults', ['read', 'com.apple.spaces', 'spans-displays'], { timeout: 3000 }).stdout || '').trim() === '1'; } catch { return false; }
}
ipcMain.handle('mapping-check', () => {
  const issues = [];
  if (!mappingOn()) return { issues };
  const used = mappingDisplays();
  const lay = mappingLayout();
  if (lay.blocked && lay.blocked.length) issues.push({ kind: 'control', names: lay.blocked });
  if (lay.reason === 'covers') issues.push({ kind: 'covers' });
  if (used.length >= 2) {
    const hz = used.map(u => Math.round(u.d.displayFrequency || 0)).filter(Boolean);
    if (new Set(hz).size > 1) issues.push({ kind: 'hz', fix: process.platform === 'win32', list: used.map(u => ({ name: u.name, screen: u.idx, hz: Math.round(u.d.displayFrequency || 0) })), target: Math.min(...hz) });
    const sc = used.map(u => u.d.scaleFactor);
    if (new Set(sc).size > 1 && process.platform === 'win32') issues.push({ kind: 'scale', fix: true, list: used.map(u => ({ name: u.name, screen: u.idx, scale: Math.round(u.d.scaleFactor * 100) })) });
    if (isMac && !macSpansDisplays()) issues.push({ kind: 'spaces', fix: true });
  }
  return { issues };
});
ipcMain.handle('mapping-fix', async (_e, kind) => {
  if (kind === 'scale') { if (process.platform === 'win32') shell.openExternal('ms-settings:display'); return { ok: true, opened: true }; }
  if (kind === 'spaces' && isMac) {
    const r = await dialog.showMessageBox(controlWin, {
      type: 'question', buttons: [T('Modifier'), T('Annuler')], defaultId: 0, cancelId: 1, title: 'Point Vidéo',
      message: T('Désactiver « Les écrans disposent d\'espaces distincts » ?'),
      detail: T('Point Vidéo peut alors couvrir tous les projecteurs avec une seule fenêtre. macOS ne prend ce changement en compte qu\'après une fermeture de session (menu Pomme > Fermer la session).')
    });
    if (r.response !== 0) return { ok: false, cancelled: true };
    const w = spawnSync('defaults', ['write', 'com.apple.spaces', 'spans-displays', '-bool', 'true'], { timeout: 5000 });
    return { ok: w.status === 0, logout: true };
  }
  if (kind === 'hz' && process.platform === 'win32') {
    const used = mappingDisplays();
    const target = Math.min(...used.map(u => Math.round(u.d.displayFrequency || 0)).filter(Boolean));
    const r = await dialog.showMessageBox(controlWin, {
      type: 'question', buttons: [T('Modifier'), T('Annuler')], defaultId: 0, cancelId: 1, title: 'Point Vidéo',
      message: L`Mettre tous les écrans des projecteurs à ${target} Hz ?`,
      detail: T('Windows change la fréquence des écrans concernés. Si l\'image disparaît, le réglage précédent revient tout seul au bout de 12 secondes.')
    });
    if (r.response !== 0) return { ok: false, cancelled: true };
    const modes = await listDisplayModes();
    const changed = [], failed = [];
    for (const u of used) {
      const m = modes.displays && modes.displays[u.d.id];
      if (!m || m.current.hz === target) continue;
      if (!m.modes.some(x => x.w === m.current.w && x.h === m.current.h && x.hz === target)) { failed.push(u.name); continue; }
      const res = await runPS(psSet(m.device, m.current.w, m.current.h, target));
      if (parseInt(res.out, 10) === 0) changed.push({ device: m.device, prev: m.current, name: u.name }); else failed.push(u.name);
    }
    setTimeout(placeMapping, 800);
    return { ok: !failed.length, changed, failed, target };
  }
  return { ok: false };
});

function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    if (c && Array.isArray(c.outputs) && c.outputs.length) config = { ...config, ...c };
  } catch { /* première utilisation */ }
  sanitizeConfig();
}
// Écriture sûre : fichier temporaire puis renommage, jamais de fichier à moitié écrit (coupure de courant, plantage)
function writeSafe(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
function saveConfig() {
  try { fs.mkdirSync(path.dirname(configFile()), { recursive: true }); writeSafe(configFile(), JSON.stringify(config, null, 2)); } catch {}
}
function sanitizeConfig() {
  config.lang = config.lang === 'en' ? 'en' : config.lang === 'fr' ? 'fr' : null;
  I18N.setLang(config.lang || 'fr');
  // Les noms de sortie par défaut suivent la langue (« Sortie 2 » ↔ « Output 2 »)
  if (Array.isArray(config.outputs)) config.outputs.forEach(o => {
    const m = o && /^(Sortie|Output) (\d)$/.exec(o.name || '');
    if (m) o.name = L`Sortie ${m[2]}`;
  });
  config.mode = ['split', 'mapping'].includes(config.mode) ? config.mode : 'mirror';
  config.mapping = normMapping(config.mapping);
  config.monitorFps = [5, 10, 15, 25, 30].includes(+config.monitorFps) ? +config.monitorFps : 15;
  const seen = new Set();
  config.outputs = config.outputs.slice(0, 4).filter(o => o && /^o[1-4]$/.test(o.id) && !seen.has(o.id) && seen.add(o.id))
    .map((o, i) => ({ id: o.id, name: String(o.name || L`Sortie ${i + 1}`).slice(0, 40), displayId: o.displayId ?? null, fullscreen: o.fullscreen ?? null,
      warp: normWarp(o.warp), ndi: !!o.ndi }));
  if (!config.outputs.length) config.outputs = [{ id: 'o1', name: T('Sortie 1'), displayId: null, fullscreen: null }];
  const r = config.remote || {};
  const keys = {};
  for (const a of ['prev', 'next', 'go', 'pause', 'stop']) if (r.keys && typeof r.keys[a] === 'string' && r.keys[a]) keys[a] = r.keys[a].slice(0, 40);
  const w = r.web || {};
  config.remote = { keys, http: !!r.http, port: Math.max(1024, Math.min(65535, Number(r.port) || 7333)),
    web: { on: !!w.on, port: Math.max(1024, Math.min(65535, Number(w.port) || 8080)), pin: String(w.pin || '').replace(/\D/g, '').slice(0, 8) } };
  const a = config.atem || {};
  config.atem = { enabled: !!a.enabled, kind: a.kind === 'gostream' ? 'gostream' : 'atem', ip: String(a.ip || '').trim().slice(0, 64), me: Math.max(0, Math.min(3, Number(a.me) || 0)) };
  config.uiMode = config.uiMode === 'simple' ? 'simple' : 'advanced';
  config.preloadWhilePlaying = !!config.preloadWhilePlaying;
  config.updateCheck = config.updateCheck !== false;
  config.askLang = config.askLang !== false;
  const st = config.stage || {};
  config.stage = { enabled: !!st.enabled, displayId: st.displayId ?? null, fullscreen: st.fullscreen ?? null };
  const o = config.osc || {};
  config.osc = { enabled: !!o.enabled, port: Math.max(1024, Math.min(65535, Number(o.port) || 8000)) };
  const m = config.midi || {};
  const map = {};
  for (const k of ['prev', 'next', 'go', 'pause', 'stop']) {
    const x = m.map && m.map[k];
    if (x && ['note', 'cc'].includes(x.t)) map[k] = { t: x.t, ch: x.ch | 0, n: x.n | 0 };
  }
  config.midi = { enabled: !!m.enabled, input: String(m.input || ''), map, pc: !!m.pc };
  const b = config.backup || {};
  config.backup = { role: ['off', 'main', 'backup'].includes(b.role) ? b.role : 'off', peer: String(b.peer || '').trim().slice(0, 64),
                    port: Math.max(1024, Math.min(65535, Number(b.port) || 7400)),
                    peerPort: Number(b.peerPort) > 1023 ? Number(b.peerPort) : undefined };
}

/* ====================================================================== */
/*  Sorties                                                                */
/* ====================================================================== */
function displayFor(cfg, index) {
  const displays = screen.getAllDisplays();
  if (cfg.displayId != null) {
    const d = displays.find(x => x.id === Number(cfg.displayId));
    if (d) return d;
  }
  const primary = screen.getPrimaryDisplay();
  // En « Auto », une sortie ne prend jamais l'écran réservé au retour plateau
  const sd = stageDisplayId();
  const others = displays.filter(d => d.id !== primary.id && d.id !== sd);
  return others[index] || others[others.length - 1] || primary;
}

function stageDisplayId() {
  const st = config.stage;
  return st && st.enabled && !simple() && st.displayId != null ? Number(st.displayId) : null;
}

function isFull(cfg, display) {
  // Jamais de plein écran sur l'écran de la régie quand il y a d'autres écrans : la sortie la recouvrirait
  if (screen.getAllDisplays().length > 1 && display.id === controlDisplay().id) return false;
  if (cfg.fullscreen !== null && cfg.fullscreen !== undefined) return !!cfg.fullscreen;
  return display.id !== screen.getPrimaryDisplay().id;
}

// Plein écran : sur Mac, plein écran « simple » (pas de nouvel espace, pas d'animation, barre des menus masquée)
const isMac = process.platform === 'darwin';
function setFull(win, on) {
  if (isMac) { if (win.isSimpleFullScreen() !== on) win.setSimpleFullScreen(on); }
  else win.setFullScreen(on);
}
const isFullNow = win => (isMac ? win.isSimpleFullScreen() : win.isFullScreen());
const onScreen = b => screen.getAllDisplays().some(d => b.x + b.width / 2 >= d.bounds.x && b.x + b.width / 2 < d.bounds.x + d.bounds.width &&
  b.y + b.height / 2 >= d.bounds.y && b.y + b.height / 2 < d.bounds.y + d.bounds.height);
function placeOutput(id) {
  if (id === 'map') { placeMapping(); return; }
  const o = outputs.get(id);
  if (!o || o.win.isDestroyed()) return;
  const index = config.outputs.findIndex(c => c.id === id);
  const d = displayFor(o.cfg, Math.max(0, index));
  const win = o.win;
  const full = isFull(o.cfg, d), key = full ? 'full:' + d.id + ':' + JSON.stringify(d.bounds) : 'win:' + d.id;
  // Déjà au bon endroit : ne pas y toucher (sortir puis rentrer en plein écran ferait clignoter l'image à l'antenne,
  // et une sortie en fenêtre déplacée à la main reviendrait à sa place de départ)
  if (o.placed === key) {
    const b = win.getBounds();
    if (full ? isFullNow(win) && b.x === d.bounds.x && b.y === d.bounds.y && b.width === d.bounds.width && b.height === d.bounds.height : onScreen(b)) return;
  }
  o.placed = key;
  setFull(win, false);
  if (full) {
    win.setBounds(d.bounds);
    setFull(win, true);
  } else {
    const wa = d.workArea;
    win.setBounds({ x: wa.x + 60 + index * 40, y: wa.y + 60 + index * 40, width: 960, height: 540 });
  }
}

// Protections communes : pas de navigation (un fichier lâché sur une sortie ne remplace plus l'image),
// pas de nouvelle fenêtre, pas de zoom accidentel
function harden(win) {
  const wc = win.webContents;
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('zoom-changed', () => wc.setZoomFactor(1));
  wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
}
// Une fenêtre de sortie ou de retour ne garde jamais le clavier : il revient à la régie (Espace = GO marche toujours)
const giveFocusBack = () => { if (controlWin && !controlWin.isDestroyed() && !controlWin.isFocused()) controlWin.focus(); };

function createOutput(cfg) {
  const win = new BrowserWindow({
    width: 960, height: 540, show: false, backgroundColor: '#000000', title: L`${cfg.name} – Point Vidéo`, icon: iconPath,
    autoHideMenuBar: true, skipTaskbar: true,
    // Mapping : une fenêtre sans bord qui couvre tous les projecteurs
    ...(cfg.map ? { frame: false, resizable: false, movable: false, enableLargerThanScreen: true, hasShadow: false, roundedCorners: false } : {}),
    webPreferences: {
      preload: preloadPath, nodeIntegration: true, contextIsolation: false, sandbox: false, webSecurity: false,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
    }
  });
  win.setMenu(null);
  harden(win);
  win.on('focus', () => setTimeout(giveFocusBack, 50));
  win.loadFile(path.join(__dirname, 'output.html'), { query: { id: cfg.id, name: cfg.name, ff: ffmpegPath || '', lang: I18N.getLang(), ...(cfg.map ? { map: '1' } : {}) } });
  if (cfg.map) win.webContents.on('did-finish-load', () => placeMapping());
  // Relance automatique si la sortie plante ou ne répond plus : la régie reprend la lecture au bon endroit
  win.webContents.on('render-process-gone', (_e, d) => { if (!quitting) recoverOutput(cfg.id, d.reason); });
  win.webContents.on('unresponsive', () => {
    win._hang = setTimeout(() => { if (!quitting && !win.isDestroyed()) win.webContents.forcefullyCrashRenderer(); }, 4000);
  });
  win.webContents.on('responsive', () => clearTimeout(win._hang));
  win.once('ready-to-show', () => {
    if (!outputsHidden) win.showInactive();   // sorties masquées par Ctrl+Maj+F12 : elles le restent
    placeOutput(cfg.id);
    boostPlayback();
    noPeek(win);
    if (controlWin) controlWin.focus();
  });
  win.on('close', e => { if (!quitting && !win.allowClose) e.preventDefault(); });
  outputs.set(cfg.id, { win, cfg: { ...cfg } });
  if (cfg.ndi) setTimeout(() => applyNdi(cfg.id), 1500);
}

ipcMain.on('output-gpu-lost', e => {
  for (const [id, o] of outputs) if (!o.win.isDestroyed() && o.win.webContents === e.sender) { recoverOutput(id, 'gpu'); break; }
});
let crashes = [];
function recoverOutput(id, reason) {
  const o = outputs.get(id);
  if (!o) return;
  stopNdi(id);
  o.win.allowClose = true;
  try { o.win.destroy(); } catch {}
  outputs.delete(id);
  send(controlWin, 'status', { type: 'output-crashed', out: id, reason: String(reason || '') });
  // Plantages à répétition (pilote graphique…) : on espace les relances pour laisser la régie utilisable
  const now = Date.now();
  crashes = crashes.filter(t => now - t < 60000); crashes.push(now);
  const again = () => { const cfg = effOutputs().find(c => c.id === id); if (!quitting && cfg && !outputs.has(id)) createOutput(cfg); };
  if (crashes.length > 5) setTimeout(again, 5000); else again();
}

function applyOutputs() {
  const wanted = new Set(effOutputs().map(o => o.id));
  for (const [id, o] of [...outputs]) {
    if (!wanted.has(id)) { stopNdi(id); o.win.allowClose = true; o.win.destroy(); outputs.delete(id); }
  }
  for (const cfg of effOutputs()) {
    const o = outputs.get(cfg.id);
    if (!o) { createOutput(cfg); continue; }
    if (o.cfg.name !== cfg.name) { send(o.win, 'cmd', { type: 'name', name: cfg.name }); o.win.setTitle(L`${cfg.name} – Point Vidéo`); }
    o.cfg = { ...cfg };
    placeOutput(cfg.id);
  }
}

function displayList() {
  const primary = screen.getPrimaryDisplay(), ctl = controlDisplay();
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, primary: d.id === primary.id, control: d.id === ctl.id, w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor),
    label: L`Écran ${i + 1} — ${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)}${d.id === primary.id ? T(' (principal)') : ''}`
  }));
}

/* ====================================================================== */
/*  Fenêtre de régie                                                       */
/* ====================================================================== */
// Modifications non enregistrées : demandé une seule fois, que l'on ferme la fenêtre ou que l'on quitte (Cmd+Q)
let quitOk = false;
function confirmQuit() {
  if (quitOk || !dirty || !controlWin || controlWin.isDestroyed()) return true;
  const r = dialog.showMessageBoxSync(controlWin, {
    type: 'warning', buttons: [T('Quitter sans enregistrer'), T('Annuler')], defaultId: 1, cancelId: 1,
    title: 'Point Vidéo', message: T('Le show contient des modifications non enregistrées.')
  });
  quitOk = r === 0;
  return quitOk;
}
function createControl() {
  controlWin = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1150, minHeight: 700,
    backgroundColor: '#161a24', title: 'Point Vidéo', autoHideMenuBar: true, icon: iconPath,
    webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: false, backgroundThrottling: false }
  });
  controlWin.setMenu(null);
  harden(controlWin);
  controlWin.loadFile(path.join(__dirname, 'control.html'), { query: { lang: I18N.getLang() } });
  // Si la fenêtre de régie plante, elle se recharge ; les sorties continuent de jouer
  controlWin.webContents.on('render-process-gone', (_e, d) => {
    if (quitting || !controlWin || controlWin.isDestroyed()) return;
    if (d.reason === 'clean-exit') return;
    setTimeout(() => { if (controlWin && !controlWin.isDestroyed()) controlWin.reload(); }, 300);
  });
  controlWin.webContents.on('unresponsive', () => {
    controlWin._hang = setTimeout(() => { if (!quitting && controlWin && !controlWin.isDestroyed()) controlWin.webContents.forcefullyCrashRenderer(); }, 8000);
  });
  controlWin.webContents.on('responsive', () => clearTimeout(controlWin._hang));
  // La régie change d'écran : le mapping se replace pour ne jamais la recouvrir
  let ctlDispId = null, movedT = null;
  controlWin.on('moved', () => {
    clearTimeout(movedT);
    movedT = setTimeout(() => {
      const id = controlDisplay().id;
      if (id === ctlDispId) return;
      ctlDispId = id;
      for (const oid of outputs.keys()) placeOutput(oid);
      send(controlWin, 'status', { type: 'displays-changed' });
    }, 400);
  });
  controlWin.on('close', e => {
    if (!confirmQuit()) { e.preventDefault(); return; }
    clearAutosave();
    quitting = true;
  });
  controlWin.on('closed', () => {
    controlWin = null;
    for (const o of outputs.values()) if (!o.win.isDestroyed()) o.win.destroy();
    if (stageWin && !stageWin.isDestroyed()) stageWin.destroy();
    app.quit();
  });
}

/* ====================================================================== */
/*  IPC : routage régie <-> sorties                                        */
/* ====================================================================== */
ipcMain.on('to-output', (_e, targets, msg) => {
  if (!msg || typeof msg !== 'object') return;
  const list = Array.isArray(targets) ? targets : null;
  for (const [id, o] of outputs) if (!list || list.includes(id)) send(o.win, 'cmd', msg);
});
ipcMain.on('to-control', (_e, msg) => send(controlWin, 'status', msg));
ipcMain.on('set-dirty', (_e, v) => { dirty = !!v; });

function resolvedDisplays() {
  const r = {};
  effOutputs().forEach((o, i) => { if (!o.map) r[o.id] = displayFor(o, i).id; });
  return r;
}
let lastMap = {}, lastStage = null;   // écran de chaque sortie avant un changement (alerte « écran débranché »)
ipcMain.handle('get-config', () => ({ config, displays: displayList(), resolved: resolvedDisplays(), ffmpeg: !!ffmpegPath, platform: process.platform, beta: BETA, version: app.getVersion() }));
ipcMain.on('to-stage', (_e, msg) => send(stageWin, 'cmd', msg));
ipcMain.handle('set-config', (_e, c) => {
  config = { ...config, ...c };
  sanitizeConfig();
  // Le retour plateau ne peut pas partager l'écran d'une sortie vidéo
  let warning = null;
  const sd = stageDisplayId();
  const mapUses = mappingOn() && config.mapping.outputs.some(o => o.displayId != null && Number(o.displayId) === sd);
  if (sd != null && (mapUses || effOutputs().some(o => o.displayId != null && Number(o.displayId) === sd))) {
    config.stage = { ...config.stage, displayId: null };
    warning = T('Cet écran est déjà utilisé par une sortie vidéo : le retour plateau repasse en fenêtre sur l\'écran de la régie.');
  }
  saveConfig();
  applyOutputs();
  for (const o of effOutputs()) applyNdi(o.id);
  applyRemote();
  applyStage();
  applyPeer();
  const ak = JSON.stringify(config.atem) + simple();
  if (ak !== lastAtemKey) atemConnect();
  lastMap = resolvedDisplays(); lastStage = stageDisplayId();
  return { config, displays: displayList(), resolved: resolvedDisplays(), warning };
});
ipcMain.handle('output-source-id', (_e, id) => {
  const o = outputs.get(id);
  return o && !o.win.isDestroyed() ? o.win.getMediaSourceId() : null;
});

/* ====================================================================== */
/*  Fichiers / shows                                                       */
/* ====================================================================== */
ipcMain.handle('open-media', async (_e, opts = {}) => {
  const r = await dialog.showOpenDialog(controlWin, {
    title: opts.images ? T('Choisir une image de fond') : opts.single ? T('Remplacer le média') : T('Ajouter des médias'),
    properties: opts.single ? ['openFile'] : ['openFile', 'multiSelections'],
    filters: opts.images ? [{ name: T('Images'), extensions: IMAGE_EXT }]
      : [{ name: T('Médias'), extensions: MEDIA_EXT }, { name: T('Tous les fichiers'), extensions: ['*'] }]
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('exists', (_e, p) => { try { return fs.existsSync(p); } catch { return false; } });

ipcMain.handle('save-show', async (_e, { data, filePath, saveAs }) => {
  let p = filePath;
  if (!p || saveAs || !/\.pvshow$/i.test(p)) {
    const r = await dialog.showSaveDialog(controlWin, {
      title: T('Enregistrer le show'), defaultPath: p && /\.pvshow$/i.test(p) ? p : (p ? p.replace(/\.[^.\\/]+$/, '') + '.pvshow' : T('Mon show.pvshow')),
      filters: [{ name: T('Show Point Vidéo'), extensions: ['pvshow'] }]
    });
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  const dir = path.dirname(p);
  data.cues.forEach(c => { c.rel = c.path ? path.relative(dir, c.path) : ''; });
  if (data.settings && data.settings.backgrounds) data.settings.backgroundsRel = Object.fromEntries(Object.entries(data.settings.backgrounds).map(([k, v]) => [k, path.relative(dir, String(v))]));
  // Écriture sûre : fichier temporaire puis renommage (un show n'est jamais à moitié écrit),
  // et l'ancienne version est gardée en .bak
  try {
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    if (fs.existsSync(p)) { try { fs.copyFileSync(p, p + '.bak'); } catch {} }
    fs.renameSync(tmp, p);
    return p;
  } catch (e) {
    return { error: e.code === 'ENOSPC' ? T('disque plein') : e.code === 'EACCES' || e.code === 'EPERM' ? T('dossier protégé en écriture') : e.code === 'ENOENT' ? T('dossier introuvable (clé USB retirée ?)') : e.message };
  }
});

function readShow(p) {
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!data || !Array.isArray(data.cues)) throw new Error('format');
    data.cues = data.cues.filter(c => c && typeof c === 'object' && (typeof c.path === 'string' || ['section', 'countdown'].includes(c.type)));
    data.cues.forEach(c => { if (typeof c.path !== 'string') c.path = ''; });
    const dir = path.dirname(p);
    data.cues.forEach(c => {
      if (!c.path || fs.existsSync(c.path)) return;
      const tries = [];
      if (c.rel) tries.push(path.resolve(dir, String(c.rel)), path.resolve(dir, String(c.rel).replace(/\\/g, '/')));   // show fait sous Windows, ouvert sur Mac
      tries.push(path.join(dir, path.basename(String(c.path).replace(/\\/g, '/'))));
      const found = tries.find(t => fs.existsSync(t));
      if (found) c.path = found;
    });
    // Images de fond : retrouvées à côté du show si le dossier a été déplacé
    const bg = data.settings && data.settings.backgrounds;
    if (bg && typeof bg === 'object') for (const k of Object.keys(bg)) {
      if (typeof bg[k] !== 'string' || fs.existsSync(bg[k])) continue;
      const rel = data.settings.backgroundsRel && data.settings.backgroundsRel[k], name = path.basename(bg[k].replace(/\\/g, '/'));
      const f = [rel && path.resolve(dir, String(rel).replace(/\\/g, '/')), path.join(dir, name)].filter(Boolean).find(t => fs.existsSync(t));
      if (f) bg[k] = f;
    }
    return { filePath: p, data };
  } catch {
    return { error: T('Impossible de lire ce fichier show.') };
  }
}

ipcMain.handle('open-show', async () => {
  const r = await dialog.showOpenDialog(controlWin, {
    title: T('Ouvrir un show'), properties: ['openFile'],
    filters: [{ name: T('Show Point Vidéo'), extensions: ['pvshow', 'rpshow', 'json'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return readShow(r.filePaths[0]);
});

ipcMain.handle('launch-file', () => {
  if (pendingOpen) { const p = pendingOpen; pendingOpen = null; return readShow(p); }
  const f = process.argv.slice(1).find(a => /\.(pv|rp)show$/i.test(a) && fs.existsSync(a));
  return f ? readShow(f) : null;
});

/* ====================================================================== */
/*  Analyse des médias                                                     */
/* ====================================================================== */
const OK_VIDEO = ['h264', 'vp8', 'vp9', 'av1'];
const OK_AUDIO = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];
const HTML_CONTAINERS = ['mp4', 'm4v', 'mov', 'webm', 'ogv'];
const EXACT_FPS = { '23.98': 24000 / 1001, '29.97': 30000 / 1001, '47.95': 48000 / 1001, '59.94': 60000 / 1001, '119.88': 120000 / 1001 };

// Analyses et vignettes en arrière-plan : 2 à la fois au maximum, en priorité basse,
// pour qu'un ajout de médias pendant le show ne ralentisse pas la vidéo à l'antenne
let bgRunning = 0;
const bgWaiting = [];
function bgLimit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => { bgRunning++; fn().then(resolve, reject).finally(() => { bgRunning--; const n = bgWaiting.shift(); if (n) n(); }); };
    if (bgRunning < 2) run(); else bgWaiting.push(run);
  });
}

function ffmpegInfo(src) {
  return new Promise(resolve => {
    if (!ffmpegPath) return resolve(null);
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', src], { windowsHide: true });
    setPid(p.pid, PRIO.PRIORITY_BELOW_NORMAL);
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', () => resolve(null));
    p.on('close', () => {
      const dm = /Duration: (\d+):(\d+):([\d.]+)/.exec(err);
      const duration = dm ? (+dm[1]) * 3600 + (+dm[2]) * 60 + parseFloat(dm[3]) : 0;
      const lines = err.split('\n');
      const v = lines.find(l => /Stream #.*Video: /.test(l) && !/attached pic/.test(l));
      const a = lines.find(l => /Stream #.*Audio: /.test(l));
      const info = { duration, vcodec: null, acodec: null, w: 0, h: 0, fps: 0, pixfmt: '', alpha: false };
      if (v) {
        info.vcodec = /Video: (\w+)/.exec(v)[1];
        const pf = /Video: [^,]+, ([a-z0-9_]+)/.exec(v);
        info.pixfmt = pf ? pf[1] : '';
        const sz = /, (\d{2,5})x(\d{2,5})/.exec(v);
        if (sz) { info.w = +sz[1]; info.h = +sz[2]; }
        // Pixels non carrés (HDV, DV, XDCAM) : largeur réelle à l'affichage. Vidéo de téléphone tournée : largeur et hauteur échangées
        const sar = /SAR (\d+):(\d+)/.exec(v);
        if (sar && +sar[1] > 0 && +sar[2] > 0 && sar[1] !== sar[2]) info.w = Math.round(info.w * sar[1] / sar[2] / 2) * 2;
        const rot = lines.slice(lines.indexOf(v) + 1);
        const stop = rot.findIndex(l => /Stream #/.test(l));
        const dmx = /rotation of (-?[\d.]+) degrees/.exec(rot.slice(0, stop < 0 ? 40 : stop).join('\n'));
        if (dmx && Math.abs(Math.abs(+dmx[1]) % 180 - 90) < 45) [info.w, info.h] = [info.h, info.w];
        const f = /([\d.]+) fps/.exec(v) || /([\d.]+) tbr/.exec(v);
        if (f) info.fps = EXACT_FPS[f[1]] || parseFloat(f[1]);
        info.alpha = /^(yuva|rgba|argb|bgra|abgr|gbrap|ya)/.test(info.pixfmt);
      }
      if (a) info.acodec = /Audio: (\w+)/.exec(a)[1];
      resolve(info);
    });
  });
}

function decideEngine(src, type, info) {
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!info) return 'html';
  const aOk = !info.acodec || OK_AUDIO.includes(info.acodec) ||
              (ext === 'wav' && /^pcm_(s16le|s24le|s32le|f32le|u8)$/.test(info.acodec));
  if (type === 'audio' || !info.vcodec) return aOk ? 'html' : 'ff';
  const container = HTML_CONTAINERS.includes(ext) || (ext === 'mkv' && ['vp8', 'vp9', 'av1'].includes(info.vcodec));
  // H.264 en 10 bits ou en 4:2:2 : illisible par le moteur intégré, donc lu par ffmpeg
  const h264Odd = info.vcodec === 'h264' && info.pixfmt && !/^yuvj?420p$/.test(info.pixfmt);
  return container && OK_VIDEO.includes(info.vcodec) && aOk && !h264Odd ? 'html' : 'ff';
}

ipcMain.handle('media-info', async (_e, src, type) => {
  if (!fs.existsSync(src)) return { exists: false };
  const info = await bgLimit(() => ffmpegInfo(src));
  if (!info) return { exists: true, ffmpeg: false, engine: 'html' };
  const engine = decideEngine(src, type, info);
  return {
    exists: true, ffmpeg: true, ...info, hasAudio: !!info.acodec, engine,
    cached: engine === 'ff' ? findCached(src) : null
  };
});

// Une image du média (vignette / aperçu image par image des fichiers lus par ffmpeg)
// Une seule à la fois pour l'aperçu, en priorité basse : la demande précédente est abandonnée
let previewFrame = null;
ipcMain.handle('frame-at', (_e, src, t, width) => ((width || 160) >= 300 ? frameAt(src, t, width) : bgLimit(() => frameAt(src, t, width))));
function frameAt(src, t, width) { return new Promise(resolve => {
  if (!ffmpegPath) return resolve(null);
  const isPreview = (width || 160) >= 300;
  if (isPreview && previewFrame) { try { previewFrame.kill('SIGKILL'); } catch {} previewFrame = null; }
  const args = ['-hide_banner', '-loglevel', 'error', '-ss', String(Math.max(0, t || 0)), '-i', src, '-frames:v', '1',
    '-vf', `scale=${width || 160}:trunc(${width || 160}/dar/2)*2`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:1'];
  const p = spawn(ffmpegPath, args, { windowsHide: true });
  setPid(p.pid, PRIO.PRIORITY_BELOW_NORMAL);
  if (isPreview) previewFrame = p;
  const chunks = [];
  p.stdout.on('data', c => chunks.push(c));
  p.on('error', () => resolve(null));
  p.on('close', () => {
    if (previewFrame === p) previewFrame = null;
    const b = Buffer.concat(chunks);
    resolve(b.length ? 'data:image/jpeg;base64,' + b.toString('base64') : null);
  });
}); }

/* ====================================================================== */
/*  Conversion H.264 (à la demande)                                        */
/* ====================================================================== */
function cacheName(src) {
  const st = fs.statSync(src);
  const base = path.basename(src).replace(/\.[^.]+$/, '');
  const h = crypto.createHash('sha1').update(path.basename(src) + ':' + st.size).digest('hex').slice(0, 8);
  return `${base}_${h}_h264.mp4`;
}
const userConvDir = () => path.join(app.getPath('userData'), 'conversions');
const localConvDir = src => path.join(path.dirname(src), 'PointVideo-convertis');
const oldConvDir = src => path.join(path.dirname(src), 'RegiePlayback-convertis');

function findCached(src) {
  try {
    const name = cacheName(src);
    // Un fichier réexporté sous le même nom et avec la même taille ne doit pas reprendre l'ancienne copie
    const m = fs.statSync(src).mtimeMs;
    return [localConvDir(src), oldConvDir(src), userConvDir()].map(d => path.join(d, name))
      .find(f => { try { return fs.statSync(f).mtimeMs >= m - 2000; } catch { return false; } }) || null;
  } catch { return null; }
}

function targetFor(src) {
  let name;
  try { name = cacheName(src); } catch { return null; }
  for (const d of [localConvDir(src), userConvDir()]) {
    try {
      fs.mkdirSync(d, { recursive: true });
      fs.accessSync(d, fs.constants.W_OK);
      return path.join(d, name);
    } catch { /* dossier non inscriptible */ }
  }
  return null;
}

const jobs = new Map();
const queue = [];
let running = null;
function progress(src, pct) { send(controlWin, 'status', { type: 'conv-progress', src, pct }); }

function runNext() {
  if (running || !queue.length) return;
  const job = queue.shift();
  running = job;
  const { src, out, duration } = job;
  const part = out.replace(/\.mp4$/, '.part.mp4');
  const args = ['-hide_banner', '-y', '-i', src, '-map', '0:v:0?', '-map', '0:a:0?',
    // pixels carrés, et couleurs HD (BT.709) pour les sources RVB, que le lecteur suppose dans cette norme
    '-vf', `scale=trunc(iw*sar/2)*2:trunc(ih/2)*2${job.rgb ? ':out_color_matrix=' + (job.hd ? 'bt709' : 'bt601') : ''},setsar=1,format=yuv420p`,
    ...(job.rgb && job.hd ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'] : []),
    '-c:v', 'libx264', '-preset', 'faster', '-crf', '16', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '320k', '-ar', '48000',
    '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', part];
  const p = spawn(ffmpegPath, args, { windowsHide: true });
  job.proc = p;
  setPid(p.pid, PRIO.PRIORITY_LOW ?? PRIO.PRIORITY_BELOW_NORMAL);
  let errTail = '', lastSent = 0;
  progress(src, 0);
  p.stdout.on('data', d => {
    const all = [...String(d).matchAll(/out_time_(?:us|ms)=(\d+)/g)];
    if (!all.length || !(duration > 0)) return;
    const pct = Math.min(99, Math.round(+all[all.length - 1][1] / 1e6 / duration * 100));
    const now = Date.now();
    if (now - lastSent > 250) { lastSent = now; progress(src, pct); }
  });
  p.stderr.on('data', d => { errTail = (errTail + d).slice(-3000); });
  const finish = res => { running = null; job.resolve(res); runNext(); };
  p.on('error', () => finish({ ok: false, error: T('ffmpeg introuvable') }));
  p.on('close', code => {
    if (code === 0) {
      try { fs.renameSync(part, out); finish({ ok: true, out }); }
      catch { finish({ ok: false, error: T('Écriture du fichier converti impossible') }); }
    } else {
      try { fs.unlinkSync(part); } catch {}
      const last = errTail.split('\n').map(s => s.trim()).filter(Boolean).pop() || T('erreur ffmpeg');
      finish({ ok: false, error: job.cancelled ? T('Conversion annulée') : T('Conversion échouée : ') + last });
    }
  });
}

ipcMain.handle('convert', (_e, src) => {
  if (!ffmpegPath) return { ok: false, error: T('ffmpeg absent') };
  const cached = findCached(src);
  if (cached) return { ok: true, out: cached };
  if (jobs.has(src)) return jobs.get(src);
  if (!fs.existsSync(src)) return { ok: false, error: T('Fichier introuvable') };
  const out = targetFor(src);
  if (!out) return { ok: false, error: T('Aucun dossier disponible pour la conversion') };
  const pr = ffmpegInfo(src).then(info => new Promise(resolve => {
    queue.push({ src, out, duration: info ? info.duration : 0, resolve,
      rgb: !!info && /^(rgb|bgr|gbr|argb|abgr|0rgb|0bgr|pal8|x2rgb|x2bgr)/.test(info.pixfmt), hd: !!info && info.h >= 720 });
    progress(src, -1);
    runNext();
  })).finally(() => jobs.delete(src));
  jobs.set(src, pr);
  return pr;
});

function killConversions() {
  queue.length = 0;
  if (running && running.proc) { running.cancelled = true; running.proc.kill(); }
}

/* ====================================================================== */
/*  Résolution / fréquence des écrans (Windows)                            */
/* ====================================================================== */
const PS_TYPES = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class RPDisp {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmDeviceName;
    public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra; public int dmFields;
    public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation; public int dmDisplayFixedOutput;
    public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
    public int dmDisplayFlags; public int dmDisplayFrequency; public int dmICMMethod; public int dmICMIntent;
    public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2;
    public int dmPanningWidth; public int dmPanningHeight;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceKey;
  }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool EnumDisplayDevices(string dev, uint i, ref DISPLAY_DEVICE dd, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE dm, IntPtr hwnd, uint flags, IntPtr lp);
  public static DEVMODE NewMode() { DEVMODE d = new DEVMODE(); d.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE)); return d; }
  public static DISPLAY_DEVICE NewDev() { DISPLAY_DEVICE d = new DISPLAY_DEVICE(); d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE)); return d; }
}
'@
`;

const PS_LIST = PS_TYPES + `
$out = @()
$i = 0
while ($true) {
  $dd = [RPDisp]::NewDev()
  if (-not [RPDisp]::EnumDisplayDevices($null, [uint32]$i, [ref]$dd, 0)) { break }
  $i++
  if (($dd.StateFlags -band 1) -eq 0) { continue }
  $cur = [RPDisp]::NewMode()
  [void][RPDisp]::EnumDisplaySettings($dd.DeviceName, -1, [ref]$cur)
  $modes = New-Object System.Collections.Generic.HashSet[string]
  $m = 0
  while ($true) {
    $dm = [RPDisp]::NewMode()
    if (-not [RPDisp]::EnumDisplaySettings($dd.DeviceName, $m, [ref]$dm)) { break }
    $m++
    if ($dm.dmBitsPerPel -ne 32) { continue }
    [void]$modes.Add("$($dm.dmPelsWidth)x$($dm.dmPelsHeight)@$($dm.dmDisplayFrequency)")
  }
  $out += [pscustomobject]@{ device = $dd.DeviceName; x = $cur.dmPositionX; y = $cur.dmPositionY; w = $cur.dmPelsWidth; h = $cur.dmPelsHeight; hz = $cur.dmDisplayFrequency; modes = @($modes) }
}
ConvertTo-Json -InputObject @($out) -Depth 4 -Compress
`;

const psSet = (device, w, h, hz) => PS_TYPES + `
$dm = [RPDisp]::NewMode()
[void][RPDisp]::EnumDisplaySettings('${device.replace(/'/g, '')}', -1, [ref]$dm)
$dm.dmPelsWidth = ${w | 0}; $dm.dmPelsHeight = ${h | 0}; $dm.dmDisplayFrequency = ${hz | 0}
$dm.dmFields = 0x80000 -bor 0x100000 -bor 0x400000
$r = [RPDisp]::ChangeDisplaySettingsEx('${device.replace(/'/g, '')}', [ref]$dm, [IntPtr]::Zero, 0, [IntPtr]::Zero)
Write-Output $r
`;

const psArgs = script => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];

function runPS(script) {
  return new Promise(resolve => {
    const p = spawn('powershell.exe', psArgs(script), { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => resolve({ ok: false, err: e.message }));
    p.on('close', code => resolve({ ok: code === 0, out: out.trim(), err: err.trim() }));
  });
}

const originalModes = new Map();  // device -> {w,h,hz}

async function listDisplayModes() {
  if (process.platform !== 'win32') return { supported: false };
  const r = await runPS(PS_LIST);
  if (!r.ok) return { supported: true, error: r.err || T('PowerShell indisponible') };
  let devs;
  try { devs = JSON.parse(r.out); } catch { return { supported: true, error: T('Réponse illisible') }; }
  if (!Array.isArray(devs)) devs = [devs];
  const result = {};
  for (const d of screen.getAllDisplays()) {
    let phys = d.bounds;
    try { phys = screen.dipToScreenRect(null, d.bounds); } catch {}
    const dev = devs.find(x => Math.abs(x.x - phys.x) < 4 && Math.abs(x.y - phys.y) < 4) ||
                devs.find(x => x.w === Math.round(d.size.width * d.scaleFactor) && x.h === Math.round(d.size.height * d.scaleFactor));
    if (!dev) continue;
    const modes = dev.modes.map(s => { const m = /(\d+)x(\d+)@(\d+)/.exec(s); return { w: +m[1], h: +m[2], hz: +m[3] }; })
      .sort((a, b) => b.w * b.h - a.w * a.h || b.hz - a.hz);
    result[d.id] = { device: dev.device, current: { w: dev.w, h: dev.h, hz: dev.hz }, modes };
  }
  return { supported: true, displays: result };
}

ipcMain.handle('display-modes', () => listDisplayModes());

ipcMain.handle('set-display-mode', async (_e, { device, w, h, hz, current }) => {
  if (process.platform !== 'win32') return { ok: false, msg: T('Disponible uniquement sous Windows') };
  if (current && !originalModes.has(device)) originalModes.set(device, current);
  const r = await runPS(psSet(device, w, h, hz));
  const code = parseInt(r.out, 10);
  if (code === 0) return { ok: true };
  const msgs = { 1: T('Redémarrage nécessaire'), '-1': T('Le pilote a refusé ce mode'), '-2': T('Mode non pris en charge'), '-5': T('Paramètre invalide') };
  return { ok: false, msg: msgs[code] || r.err || L`Échec (code ${r.out})` };
});

function restoreDisplayModesSync() {
  if (process.platform !== 'win32') return;
  for (const [device, m] of originalModes) {
    try { spawnSync('powershell.exe', psArgs(psSet(device, m.w, m.h, m.hz)), { windowsHide: true, timeout: 8000 }); } catch {}
  }
  originalModes.clear();
}
ipcMain.handle('restore-display-modes', () => { restoreDisplayModesSync(); return true; });

/* ====================================================================== */
/*  Télécommande : raccourcis globaux (Stream Deck) et requêtes HTTP       */
/* ====================================================================== */
let httpServer = null, httpState = { port: 0, error: null }, failedKeys = [];
const remote = (action, arg) => send(controlWin, 'status', { type: 'remote', action, arg });
// Commandes de télécommande par adresse (HTTP) : /go /pause /stop /cut /next /prev /cue/N /select/N /seek/+5 /seek/-5
// /seek/pct/50 /volume/80 /volume/up /volume/down /live/on|off|toggle /test/toggle /bg/toggle /mute/toggle
// /pvseek/2 /pvseek/pct/50 /pvstart /pvend /in /out /inout/clear /cuevol/80 /blackfade/1.5 /section/next|prev
function parseRemote(url) {
  const dec = x => { try { return decodeURIComponent(x); } catch { return ''; } };   // %E9 seul, etc. : adresse invalide
  const p = url.split('/').filter(Boolean).map(dec);
  const n = v => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  switch (p[0]) {
    case 'go': case 'pause': case 'stop': case 'cut': case 'next': case 'prev': case 'black':
      return p.length === 1 ? { action: p[0] === 'black' ? 'stop' : p[0] } : null;
    case 'cue': case 'select': return n(p[1]) !== null ? { action: p[0], arg: n(p[1]) } : null;
    case 'seek':
      if (p[1] === 'pct' && n(p[2]) !== null) return { action: 'seekpct', arg: n(p[2]) };
      return n(p[1]) !== null ? { action: 'seek', arg: n(p[1]) } : null;
    case 'volume':
      if (p[1] === 'up' || p[1] === 'down') return { action: 'volume', arg: p[1] === 'up' ? '+5' : '-5' };
      return n(p[1]) !== null ? { action: 'volume', arg: n(p[1]) } : null;
    case 'live': case 'test': case 'bg': case 'mute':
      return ['on', 'off', 'toggle'].includes(p[1] || 'toggle') ? { action: p[0], arg: p[1] || 'toggle' } : null;
    // Timeline du cue sélectionné (aperçu) : /pvseek/2, /pvseek/-0.5, /pvseek/pct/50, /pvstart, /pvend, /in, /out, /inout/clear
    case 'pvseek':
      if (p[1] === 'pct' && n(p[2]) !== null) return { action: 'pvseekpct', arg: n(p[2]) };
      return n(p[1]) !== null ? { action: 'pvseek', arg: n(p[1]) } : null;
    case 'pvstart': case 'pvend': return p.length === 1 ? { action: p[0] } : null;
    case 'in': return p.length === 1 ? { action: 'setin' } : null;
    case 'out': return p.length === 1 ? { action: 'setout' } : null;
    case 'inout': return p[1] === 'clear' ? { action: 'clearinout' } : null;
    // Volume du cue sélectionné (0-200), durée du fondu au noir (s), partie suivante / précédente
    case 'cuevol': case 'blackfade': return n(p[1]) !== null ? { action: p[0], arg: n(p[1]) } : null;
    case 'section': return p[1] === 'next' || p[1] === 'prev' ? { action: 'section', arg: p[1] === 'next' ? 1 : -1 } : null;
  }
  return null;
}
let remoteStateCache = {};
ipcMain.on('remote-state', (_e, s) => { if (s && typeof s === 'object') remoteStateCache = s; });

function applyRemote() {
  globalShortcut.unregisterAll();
  failedKeys = [];
  const r = simple() ? { keys: {}, http: false, port: config.remote.port } : config.remote;
  applyOsc();
  applyWebRemote();
  try { globalShortcut.register('CommandOrControl+Shift+F12', toggleMappingWindow); } catch {}
  for (const [action, acc] of Object.entries(r.keys)) {
    try { if (!globalShortcut.register(acc, () => remote(action))) failedKeys.push(acc); }
    catch { failedKeys.push(acc); }
  }
  if (httpServer && (!r.http || httpState.port !== r.port)) { httpServer.close(); httpServer = null; }
  if (r.http && !httpServer) {
    httpState = { port: r.port, error: null };
    httpServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      const url = String(req.url || '').split('?')[0].replace(/\/+$/, '');
      const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
      // État en direct (Companion, Stream Deck, N4 Pro…) : cue à l'antenne, cue suivant, temps, volume, liste des cues
      if (url === '/state') { json(200, { ...remoteStateCache, app: 'point-video', version: app.getVersion() }); return; }
      const r = parseRemote(url);
      if (!r) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(T('Commandes : /go /pause /stop /next /prev /cut /cue/N')); return; }
      remote(r.action, r.arg);
      json(200, { ok: true, action: r.action, arg: r.arg ?? null });
    });
    httpServer.on('error', e => { httpState.error = e.code === 'EADDRINUSE' ? L`le port ${r.port} est déjà utilisé` : e.message; httpServer = null; });
    httpServer.listen(r.port, '0.0.0.0');
  }
}

function localIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return '127.0.0.1';
}
/* ---------- Télécommande sur téléphone / tablette (page web, même réseau Wi-Fi) ---------- */
// Serveur séparé de celui de Companion : port 8080 par défaut, code PIN possible, page mobile servie par Point Vidéo.
let webServer = null, webState = { port: 0, error: null };
const webClients = new Map();          // adresse -> { seen, ua }
const webFails = new Map();            // adresse -> { n, until } : trop de codes PIN faux = pause d'une minute
const WEB_ACTIONS = new Set(['go', 'pause', 'stop', 'cut', 'next', 'prev', 'cue', 'select', 'seek', 'seekpct', 'volume', 'live', 'test', 'bg']);
function webClientsList() {
  const now = Date.now(), out = [];
  for (const [ip, c] of webClients) { if (now - c.seen > 6000) webClients.delete(ip); else out.push({ ip, device: c.ua }); }
  return out;
}
function uaName(ua) {
  ua = String(ua || '');
  return /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? T('Android (téléphone)') : T('Android (tablette)'))
    : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : T('Navigateur');
}
function applyWebRemote() {
  const w = config.remote.web;
  setTimeout(sendWebStatus, 400);
  if (webServer && (!w.on || webState.port !== w.port)) { webServer.close(); webServer = null; webClients.clear(); }
  if (!w.on || webServer) return;
  webState = { port: w.port, error: null };
  webServer = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url || '/', 'http://x'); } catch { res.writeHead(400); res.end(); return; }
    const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    // Réseau local uniquement (Wi-Fi de la salle, réseau de régie) : rien depuis Internet
    if (!/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80:)/i.test(ip)) { res.writeHead(403); res.end(); return; }
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(body); };
    const json = (code, o) => send(code, 'application/json; charset=utf-8', JSON.stringify(o));
    if (u.pathname === '/' || u.pathname === '/index.html') {
      fs.readFile(path.join(__dirname, 'remote.html'), (err, buf) => err ? send(500, 'text/plain', 'remote.html') : send(200, 'text/html; charset=utf-8', buf));
      return;
    }
    if (u.pathname === '/manifest.json') {
      json(200, { name: 'Point Vidéo', short_name: 'Point Vidéo', start_url: '/', display: 'standalone', background_color: '#0e1013', theme_color: '#0e1013', icons: [{ src: '/icon.png', sizes: '256x256', type: 'image/png' }] });
      return;
    }
    if (u.pathname === '/icon.png') { fs.readFile(path.join(__dirname, 'assets', 'icon.png'), (err, buf) => err ? send(404, 'text/plain', '') : send(200, 'image/png', buf)); return; }
    if (!u.pathname.startsWith('/api/')) { send(404, 'text/plain; charset=utf-8', 'Point Vidéo'); return; }
    // code PIN
    const f = webFails.get(ip);
    if (f && f.until > Date.now()) { json(429, { error: 'wait' }); return; }
    const pin = config.remote.web.pin;
    if (pin && u.searchParams.get('pin') !== pin) {
      const n = (f ? f.n : 0) + 1;
      webFails.set(ip, { n: n >= 8 ? 0 : n, until: n >= 8 ? Date.now() + 60000 : 0 });
      json(401, { error: 'pin' }); return;
    }
    webFails.delete(ip);
    webClients.set(ip, { seen: Date.now(), ua: uaName(req.headers['user-agent']) });
    if (u.pathname === '/api/state') { json(200, { ...remoteStateCache, lang: config.lang === 'en' ? 'en' : 'fr', version: app.getVersion() }); return; }
    if (u.pathname === '/api/cmd') {
      const action = u.searchParams.get('action'), raw = u.searchParams.get('arg');
      if (!WEB_ACTIONS.has(action)) { json(400, { error: 'action' }); return; }
      let arg = raw;
      if (['cue', 'select', 'seek', 'seekpct'].includes(action)) { arg = Number(raw); if (!Number.isFinite(arg)) { json(400, { error: 'arg' }); return; } }
      if (action === 'volume') { if (!/^[+-]?\d+(\.\d+)?$/.test(String(raw))) { json(400, { error: 'arg' }); return; } arg = /^[+-]/.test(raw) ? raw : Number(raw); }
      if (['live', 'test', 'bg'].includes(action) && !['on', 'off', 'toggle'].includes(raw)) { json(400, { error: 'arg' }); return; }
      remote(action, arg);
      json(200, { ok: true }); return;
    }
    json(404, { error: 'api' });
  });
  webServer.on('error', e => { webState.error = e.code === 'EADDRINUSE' ? L`le port ${w.port} est déjà utilisé` : e.message; webServer = null; sendWebStatus(); });
  webServer.listen(w.port, '0.0.0.0');
}
async function webStatus() {
  const w = config.remote.web, ip = localIp(), url = `http://${ip}:${w.port}`;
  let qr = '';
  if (w.on && !webState.error) { try { qr = await require('qrcode').toDataURL(url, { margin: 1, width: 220, color: { dark: '#000000', light: '#ffffff' } }); } catch {} }
  const others = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && a.address !== ip) others.push(`http://${a.address}:${w.port}`);
  return { on: !!(w.on && webServer), wanted: w.on, port: w.port, pin: w.pin, ip, url, others, qr, error: webState.error, clients: webClientsList() };
}
async function sendWebStatus() { send(controlWin, 'status', { type: 'web-remote', ...(await webStatus()) }); }
ipcMain.handle('web-remote-status', () => webStatus());
setInterval(() => { if (webServer) { const n = webClientsList().length; if (n !== webState.lastN) { webState.lastN = n; sendWebStatus(); } } }, 2000);

ipcMain.handle('remote-status', () => ({ failed: failedKeys, httpError: httpState.error, ip: localIp(), http: !!httpServer,
  osc: !!oscSock, oscError: oscState.error }));

/* ---------- OSC (UDP) : consoles lumière, QLab, TouchOSC, Companion… ---------- */
let oscSock = null, oscState = { port: 0, error: null };
function oscString(buf, o) {
  const e = buf.indexOf(0, o);
  if (e < 0) throw new Error(T('OSC invalide'));
  return [buf.toString('utf8', o, e), (e + 4) & ~3];
}
function parseOsc(buf) {
  let [addr, o] = oscString(buf, 0);
  if (addr === '#bundle') {
    const out = [];
    o = 16;
    while (o + 4 <= buf.length) { const n = buf.readInt32BE(o); o += 4; out.push(...parseOsc(buf.subarray(o, o + n))); o += n; }
    return out;
  }
  let tags = '';
  if (o < buf.length && buf[o] === 44) { [tags, o] = oscString(buf, o); tags = tags.slice(1); }
  const args = [];
  for (const t of tags) {
    if (t === 'i') { args.push(buf.readInt32BE(o)); o += 4; }
    else if (t === 'f') { args.push(buf.readFloatBE(o)); o += 4; }
    else if (t === 'd') { args.push(buf.readDoubleBE(o)); o += 8; }
    else if (t === 'h' || t === 't') { o += 8; }
    else if (t === 's') { const [v, n] = oscString(buf, o); args.push(v); o = n; }
    else if (t === 'T') args.push(1); else if (t === 'F') args.push(0);
  }
  return [{ addr, args }];
}
function onOsc(msg) {
  // Commandes à valeur : /pv/select 3, /pv/seek 5 (ou -5), /pv/seekpct 50, /pv/volume 80
  const x = /^\/(?:pv\/)?(select|seek|seekpct|volume|live|test|bg|mute|pvseek|pvseekpct|cuevol|blackfade|section)$/i.exec(msg.addr);
  if (x) {
    const a = x[1].toLowerCase(), v = msg.args.length ? Number(msg.args[0]) : NaN;
    if (['live', 'test', 'bg', 'mute'].includes(a)) { remote(a, msg.args.length ? (v ? 'on' : 'off') : 'toggle'); return; }
    if (Number.isFinite(v)) remote(a, v);
    return;
  }
  const y = /^\/(?:pv\/)?(in|out|clearinout|pvstart|pvend)$/i.exec(msg.addr);
  if (y) { if (msg.args.length && !Number(msg.args[0])) return; const a = y[1].toLowerCase(); remote(a === 'in' ? 'setin' : a === 'out' ? 'setout' : a); return; }
  const m = /^\/(?:pv\/)?(go|pause|stop|next|prev|cut|cue)(?:\/(\d+))?$/i.exec(msg.addr);
  if (!m) return;
  const a = m[1].toLowerCase();
  const v = msg.args.length ? Number(msg.args[0]) : 1;
  if (a === 'cue') {
    if (!m[2] && !msg.args.length) return;           // « /pv/cue » sans numéro
    if (m[2] && msg.args.length && !v) return;       // relâchement du bouton « /pv/cue/3 »
    const n = m[2] ? Number(m[2]) : v;
    if (n > 0) remote('cue', n);
    return;
  }
  if (msg.args.length && !v) return;   // relâchement d'un bouton (valeur 0)
  remote(a);
}
function applyOsc() {
  const o = config.osc;
  const want = o.enabled && !simple();
  if (oscSock && (!want || oscState.port !== o.port)) { try { oscSock.close(); } catch {} oscSock = null; }
  if (!want || oscSock) return;
  oscState = { port: o.port, error: null };
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('message', b => { try { parseOsc(b).forEach(onOsc); } catch {} });
  sock.on('error', e => { oscState.error = e.code === 'EADDRINUSE' ? L`le port ${o.port} est déjà utilisé` : e.message; try { sock.close(); } catch {} if (oscSock === sock) oscSock = null; });
  sock.bind(o.port, '0.0.0.0');
  oscSock = sock;
}

/* ---------- Sortie NDI (bibliothèque NDI installée avec NDI Tools / NDI Runtime) ---------- */
let ndiLib = null, ndiError = '';
const ndiSenders = new Map();   // id de sortie -> { inst, last, frames }
function loadNdi() {
  if (ndiLib !== null) return ndiLib;
  try {
    let koffi;
    try { koffi = require('koffi'); } catch { throw new Error(T('module NDI absent de cette installation : réinstaller Point Vidéo')); }
    let file = null;
    if (process.platform === 'win32') {
      const dirs = [process.env.NDI_RUNTIME_DIR_V6, process.env.NDI_RUNTIME_DIR_V5, process.env.NDI_RUNTIME_DIR_V4,
        'C:\\Program Files\\NDI\\NDI 6 Runtime\\v6', 'C:\\Program Files\\NDI\\NDI 5 Runtime\\v5',
        'C:\\Program Files\\NDI\\NDI 6 Tools\\Runtime', 'C:\\Program Files\\NDI\\NDI 5 Tools\\Runtime'].filter(Boolean);
      file = dirs.map(d => path.join(d, 'Processing.NDI.Lib.x64.dll')).find(f => fs.existsSync(f)) || null;
      if (!file) throw new Error(T('bibliothèque NDI introuvable : installer « NDI Tools » (gratuit, ndi.video) puis relancer Point Vidéo'));
    }
    let lib = null;
    const cands = file ? [file] : isMac
      ? ['/usr/local/lib/libndi.dylib', '/Library/NDI SDK for Apple/lib/macOS/libndi.dylib', '/opt/homebrew/lib/libndi.dylib', 'libndi.dylib']
      : ['libndi.so.6', 'libndi.so.5', 'libndi.so'];
    for (const name of cands) { try { lib = koffi.load(name); break; } catch {} }
    if (!lib) throw new Error(T('bibliothèque NDI introuvable : installer le runtime NDI'));
    const Create = koffi.struct('PV_NDIlib_send_create_t', { p_ndi_name: 'const char *', p_groups: 'const char *', clock_video: 'bool', clock_audio: 'bool' });
    const Frame = koffi.struct('PV_NDIlib_video_frame_v2_t', {
      xres: 'int', yres: 'int', FourCC: 'uint32', frame_rate_N: 'int', frame_rate_D: 'int', picture_aspect_ratio: 'float',
      frame_format_type: 'int', timecode: 'int64', p_data: 'uint8 *', line_stride_in_bytes: 'int', p_metadata: 'const char *', timestamp: 'int64' });
    const api = {
      init: lib.func('NDIlib_initialize', 'bool', []),
      create: lib.func('NDIlib_send_create', 'void *', [koffi.pointer(Create)]),
      video: lib.func('NDIlib_send_send_video_v2', 'void', ['void *', koffi.pointer(Frame)]),
      destroy: lib.func('NDIlib_send_destroy', 'void', ['void *'])
    };
    if (!api.init()) throw new Error(T('le processeur ne prend pas NDI en charge'));
    ndiLib = api;
  } catch (e) { ndiLib = false; ndiError = e.message; }
  return ndiLib;
}
const BGRA = 0x42 | (0x47 << 8) | (0x52 << 16) | (0x41 << 24);
function applyNdi(id) {
  const o = outputs.get(id), cfg = effOutputs().find(c => c.id === id);
  const want = !!(o && cfg && cfg.ndi && !simple());
  if (!want) { stopNdi(id); return; }
  const cur = ndiSenders.get(id);
  if (cur && cur.win === o.win && cur.name === cfg.name) return;
  if (cur) stopNdi(id);
  const lib = loadNdi();
  if (!lib) { send(controlWin, 'status', { type: 'ndi', out: id, ok: false, error: ndiError }); return; }
  const inst = lib.create({ p_ndi_name: `Point Vidéo - ${cfg.name}`, p_groups: null, clock_video: false, clock_audio: false });
  if (!inst) { send(controlWin, 'status', { type: 'ndi', out: id, ok: false, error: T('création de la source NDI impossible') }); return; }
  const st = { inst, last: 0, frames: 0, win: o.win, name: cfg.name };
  ndiSenders.set(id, st);
  // Chaque image dessinée par la sortie est envoyée en NDI, 30 images/s au plus
  o.win.webContents.beginFrameSubscription(false, image => {
    const now = Date.now();
    if (now - st.last < 33) return;
    st.last = now;
    try {
      const { width, height } = image.getSize();
      if (!width || !height) return;
      const buf = image.toBitmap();
      lib.video(inst, { xres: width, yres: height, FourCC: BGRA, frame_rate_N: 30000, frame_rate_D: 1000, picture_aspect_ratio: width / height,
        frame_format_type: 1, timecode: 0x7fffffffffffffffn, p_data: buf, line_stride_in_bytes: width * 4, p_metadata: null, timestamp: 0n });
      st.frames++;
    } catch {}
  });
  send(controlWin, 'status', { type: 'ndi', out: id, ok: true, name: `Point Vidéo - ${cfg.name}` });
}
function stopNdi(id) {
  const st = ndiSenders.get(id);
  if (!st) return;
  ndiSenders.delete(id);
  try { if (st.win && !st.win.isDestroyed()) st.win.webContents.endFrameSubscription(); } catch {}
  try { ndiLib && ndiLib.destroy(st.inst); } catch {}
}
ipcMain.handle('ndi-status', () => ({ available: !!loadNdi(), error: ndiError, active: [...ndiSenders.keys()] }));

/* ---------- PC de secours : le principal envoie chaque action au secours, qui joue la même chose ---------- */
const PEER_BOOT = crypto.randomBytes(3).toString('hex');   // après un redémarrage, les numéros ne se confondent pas avec les précédents
let peerSock = null, peerKey = '', peerSeq = 0;
const peerSeen = new Map();
function applyPeer() {
  const b = config.backup;
  const key = JSON.stringify(b) + simple();
  if (key === peerKey) return;
  peerKey = key;
  if (peerSock) { try { peerSock.close(); } catch {} peerSock = null; }
  if (b.role === 'off' || simple()) return;
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('message', (buf, rinfo) => {
    let m;
    try { m = JSON.parse(buf.toString('utf8')); } catch { return; }
    if (!m || typeof m !== 'object' || m.app !== 'point-video') return;
    // Chaque commande est envoyée 3 fois : on n'en garde qu'une
    const k = rinfo.address + ':' + m.seq;
    if (peerSeen.has(k)) return;
    peerSeen.set(k, Date.now());
    if (peerSeen.size > 500) { const lim = Date.now() - 30000; for (const [kk, t] of peerSeen) if (t < lim) peerSeen.delete(kk); }
    send(controlWin, 'status', { type: 'peer', msg: m, from: rinfo.address });
  });
  sock.on('error', e => { send(controlWin, 'status', { type: 'peer-error', error: e.code === 'EADDRINUSE' ? L`le port ${b.port} est déjà utilisé` : e.message }); try { sock.close(); } catch {} if (peerSock === sock) peerSock = null; });
  sock.bind(b.port, '0.0.0.0');
  peerSock = sock;
}
ipcMain.on('peer-send', (_e, msg) => {
  const b = config.backup;
  if (!peerSock || !b.peer || b.role === 'off' || simple()) return;
  const port = Number(b.peerPort || b.port);
  const data = Buffer.from(JSON.stringify({ ...msg, app: 'point-video', seq: `${process.pid}-${PEER_BOOT}-${++peerSeq}` }), 'utf8');
  const times = msg.type === 'hello' || msg.type === 'state' ? 1 : 3;
  for (let i = 0; i < times; i++) setTimeout(() => { try { peerSock && peerSock.send(data, port, b.peer); } catch {} }, i * 40);
});

/* ---------- Retour plateau (écran pour les intervenants) ---------- */
let stageWin = null;
function placeStage() {
  if (!stageWin || stageWin.isDestroyed()) return;
  const st = config.stage;
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const sd = stageDisplayId();
  const d = (sd != null && displays.find(x => x.id === sd)) || primary;
  // Jamais en plein écran sur l'écran de la régie (écran choisi débranché, ou choisi par erreur)
  const full = !(displays.length > 1 && d.id === controlDisplay().id) && !(sd != null && d.id !== sd) &&
    (st.fullscreen !== null ? !!st.fullscreen : d.id !== primary.id);
  const key = (full ? 'full:' : 'win:') + d.id + JSON.stringify(full ? d.bounds : 0);
  if (stageWin.placed === key && (full ? isFullNow(stageWin) : onScreen(stageWin.getBounds()))) return;
  stageWin.placed = key;
  setFull(stageWin, false);
  if (full) { stageWin.setBounds(d.bounds); setFull(stageWin, true); }
  else { const wa = d.workArea; stageWin.setBounds({ x: wa.x + wa.width - 700, y: wa.y + 40, width: 640, height: 360 }); }
}
function applyStage() {
  const want = config.stage.enabled && !simple();
  if (!want) { if (stageWin) { stageWin.allowClose = true; stageWin.destroy(); stageWin = null; } return; }
  if (stageWin) { placeStage(); return; }
  stageWin = new BrowserWindow({
    width: 640, height: 360, show: false, backgroundColor: '#000000', title: T('Retour plateau – Point Vidéo'), icon: iconPath,
    autoHideMenuBar: true, skipTaskbar: true, webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: false, backgroundThrottling: false }
  });
  stageWin.setMenu(null);
  harden(stageWin);
  stageWin.on('focus', () => setTimeout(giveFocusBack, 50));
  stageWin.webContents.on('render-process-gone', () => { if (!quitting && stageWin && !stageWin.isDestroyed()) setTimeout(() => stageWin && !stageWin.isDestroyed() && stageWin.reload(), 300); });
  stageWin.loadFile(path.join(__dirname, 'stage.html'), { query: { lang: I18N.getLang() } });
  stageWin.once('ready-to-show', () => { stageWin.showInactive(); placeStage(); noPeek(stageWin); if (controlWin) controlWin.focus(); });
  stageWin.on('close', e => { if (!quitting && !stageWin.allowClose) e.preventDefault(); });
  stageWin.on('closed', () => { stageWin = null; });
}

/* ---------- Sauvegarde automatique / récupération après plantage ---------- */
const autosaveFile = () => path.join(app.getPath('userData'), 'autosave.json');
ipcMain.handle('autosave', (_e, payload) => {
  try { writeSafe(autosaveFile(), JSON.stringify({ ...payload, savedAt: Date.now() })); return true; } catch { return false; }
});
// État de la régie gardé en mémoire : rendu à la fenêtre si elle plante et se recharge
let session_ = null;
ipcMain.handle('session-keep', (_e, s) => { session_ = s && typeof s === 'object' ? s : null; return true; });
ipcMain.handle('session-get', () => session_);
ipcMain.handle('autosave-get', () => { try { return JSON.parse(fs.readFileSync(autosaveFile(), 'utf8')); } catch { return null; } });
const clearAutosave = () => { try { fs.unlinkSync(autosaveFile()); } catch {} };
ipcMain.handle('autosave-clear', () => { clearAutosave(); return true; });

/* ====================================================================== */
/*  Charge processeur                                                      */
/* ====================================================================== */
let lastCpu = os.cpus();
setInterval(() => {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const p = (lastCpu[i] || c).times;
    const d = k => c.times[k] - p[k];
    total += d('user') + d('nice') + d('sys') + d('irq') + d('idle');
    idle += d('idle');
  });
  lastCpu = now;
  const sys = total ? Math.round((1 - idle / total) * 100) : 0;
  let own = 0;
  try { own = Math.round(app.getAppMetrics().reduce((sum, m) => sum + (m.cpu.percentCPUUsage || 0), 0) / now.length); } catch {}
  send(controlWin, 'status', { type: 'cpu', sys, own, cores: now.length });
}, 1000);

/* ====================================================================== */
/*  Mélangeur ATEM                                                         */
/* ====================================================================== */
let atem = null, gs = null, lastAtemKey = '', atemTimer = null;
let atemState = { status: 'off', kind: 'atem', model: '', inputs: [], audio: null, error: null };
const pushAtem = () => send(controlWin, 'status', { type: 'atem', ...atemState });

function atemInfo() {
  if (!atem || !atem.state) return;
  const st = atem.state;
  atemState.model = (st.info && (st.info.productIdentifier || '')) || 'ATEM';
  atemState.inputs = Object.values(st.inputs || {})
    .filter(i => i && typeof i.inputId === 'number' && i.inputId < 7000)
    .map(i => ({ id: i.inputId, name: i.longName || i.shortName || String(i.inputId) }))
    .sort((a, b) => a.id - b.id);
  atemState.audio = st.fairlight ? 'fairlight' : st.audio ? 'classic' : null;
  atemState.mes = (st.video && st.video.mixEffects ? st.video.mixEffects.length : 1) || 1;
  pushAtem();
}

function atemConnect() {
  lastAtemKey = JSON.stringify(config.atem) + simple();
  if (atem) {
    const old = atem; atem = null;
    try { old.removeAllListeners(); old.disconnect().catch(() => {}).finally(() => old.destroy && old.destroy().catch(() => {})); } catch {}
  }
  if (gs) { const old = gs; gs = null; try { old.removeAllListeners(); old.disconnect(); } catch {} }
  const cfg = config.atem;
  if (!cfg.enabled || !cfg.ip || simple()) { atemState = { status: 'off', kind: cfg.kind, model: '', inputs: [], audio: null, error: null }; pushAtem(); return; }
  if (cfg.kind === 'gostream') { gostreamConnect(cfg); return; }
  let Atem;
  try { ({ Atem } = require('atem-connection')); } catch (e) { atemState = { ...atemState, status: 'error', error: T('Module ATEM absent') }; pushAtem(); return; }
  const a = atem = new Atem({ disableMultithreaded: true });
  atemState = { status: 'connecting', kind: 'atem', model: '', inputs: [], audio: null, error: null };
  pushAtem();
  a.on('connected', () => { if (atem !== a) return; atemState.status = 'connected'; atemState.error = null; atemInfo(); });
  a.on('disconnected', () => { if (atem !== a) return; atemState.status = 'connecting'; pushAtem(); });
  a.on('stateChanged', () => { if (atem !== a) return; clearTimeout(atemTimer); atemTimer = setTimeout(atemInfo, 300); });
  a.on('error', e => { if (atem !== a) return; atemState.error = String(e && e.message || e); });
  a.connect(cfg.ip).catch(e => { if (atem !== a) return; atemState.status = 'error'; atemState.error = e.message; pushAtem(); });
}

// Les entrées lecteur média vidéo (3010, 3020…) correspondent aux sources audio 2001, 2002…
const atemAudioId = id => (id >= 3010 && id < 4000 ? 2000 + Math.round((id - 3000) / 10) : id);

/* ---------- OSEE GoStream (Duet, Deck…) : mêmes commandes de cue que l'ATEM ---------- */
function gostreamConnect(cfg) {
  const { GoStream, sourceName } = require('./gostream');
  const g = gs = new GoStream();
  atemState = { status: 'connecting', kind: 'gostream', model: '', inputs: [], audio: 'gostream', mes: 1, error: null };
  pushAtem();
  const info = () => {
    if (gs !== g) return;
    const i = g.info;
    atemState.model = i.name && i.model && !i.model.includes(i.name) ? `${i.model} « ${i.name} »` : (i.model || i.name || 'GoStream');
    // Entrées vidéo annoncées par le mélangeur (1, 2, 3, 4 sur un Duet), puis les sources internes utiles
    const ids = [...new Set([...(i.inputs.length ? i.inputs : [1, 2, 3, 4]), 3010, 3020, 2001, 2002, 1000, 0])];
    atemState.inputs = ids.map(id => ({ id, name: sourceName(id, T) }));
    pushAtem();
  };
  g.on('connected', () => { if (gs !== g) return; atemState.status = 'connected'; atemState.error = null; info(); });
  g.on('stateChanged', () => { if (gs !== g) return; clearTimeout(atemTimer); atemTimer = setTimeout(info, 200); });
  g.on('disconnected', () => { if (gs !== g) return; atemState.status = 'connecting'; pushAtem(); });
  g.on('error', e => { if (gs !== g) return; atemState.error = String(e && e.message || e); if (!g.connected) { atemState.status = 'connecting'; pushAtem(); } });
  g.connect(cfg.ip);
}
async function gostreamRun(act) {
  if (!gs || !gs.connected) return { ok: false, msg: T('GoStream non connecté') };
  const input = Number(act.input);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    if (act.transition === 'cut') { await gs.preview(input); await wait(40); await gs.cut(); }
    else if (act.transition === 'auto') { await gs.preview(input); await wait(40); await gs.auto(); }
    else if (act.transition === 'preview') await gs.preview(input);
    if (act.audio === 'on' || act.audio === 'afv') await gs.audio(input, act.audio === 'afv' ? 2 : 1);
    return { ok: true };
  } catch (e) { return { ok: false, msg: e.message }; }
}

async function atemRun(act) {
  if (config.atem.kind === 'gostream') return gostreamRun(act);
  if (!atem || atemState.status !== 'connected') return { ok: false, msg: T('ATEM non connecté') };
  const me = Math.min(config.atem.me || 0, (atemState.mes || 1) - 1);
  const input = Number(act.input);
  try {
    const { Enums } = require('atem-connection');
    if (act.transition === 'cut') { await atem.changePreviewInput(input, me); await atem.cut(me); }
    else if (act.transition === 'auto') { await atem.changePreviewInput(input, me); await atem.autoTransition(me); }
    else if (act.transition === 'preview') await atem.changePreviewInput(input, me);
    if (act.audio === 'on' || act.audio === 'afv') {
      const aid = atemAudioId(input);
      if (atemState.audio === 'classic') {
        await atem.setClassicAudioMixerInputProps(aid, { mixOption: act.audio === 'afv' ? Enums.AudioMixOption.AudioFollowVideo : Enums.AudioMixOption.On });
      } else if (atemState.audio === 'fairlight') {
        const inp = atem.state.fairlight.inputs && atem.state.fairlight.inputs[aid];
        const sources = inp && inp.sources ? Object.keys(inp.sources) : ['-65280'];
        for (const src of sources) {
          await atem.setFairlightAudioMixerSourceProps(aid, BigInt(src),
            { mixOption: act.audio === 'afv' ? Enums.FairlightAudioMixOption.AudioFollowVideo : Enums.FairlightAudioMixOption.On });
        }
      }
    }
    return { ok: true };
  } catch (e) { return { ok: false, msg: e.message }; }
}
ipcMain.handle('atem-state', () => atemState);
ipcMain.handle('atem-run', (_e, act) => atemRun(act || {}));

/* ====================================================================== */
/*  Démarrage                                                              */
/* ====================================================================== */
// Mac : double-clic sur un fichier .pvshow (le fichier arrive par un événement, pas par la ligne de commande)
let pendingOpen = null;
app.on('open-file', (e, f) => {
  e.preventDefault();
  if (!/\.(pv|rp)show$/i.test(f)) return;
  if (controlWin && !controlWin.isDestroyed() && !controlWin.webContents.isLoading()) send(controlWin, 'status', { type: 'open-show', show: readShow(f) });
  else pendingOpen = f;
});
// Mac : menu de l'application (copier/coller dans les champs, quitter, fenêtre)
function macMenu() {
  if (!isMac) return;
  app.setAboutPanelOptions({ applicationName: 'Point Vidéo', applicationVersion: app.getVersion(), copyright: 'made by French AV',
    credits: 'Point Vidéo — made by French AV 🇫🇷' });
  const { Menu } = require('electron');
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Point Vidéo', submenu: [{ role: 'about', label: T('À propos de Point Vidéo') },
      { label: T('Rechercher une mise à jour…'), click: () => send(controlWin, 'status', { type: 'update-open' }) }, { type: 'separator' }, { role: 'hide', label: T('Masquer Point Vidéo') },
      { role: 'hideOthers', label: T('Masquer les autres') }, { role: 'unhide', label: T('Tout afficher') }, { type: 'separator' },
      { role: 'quit', label: T('Quitter Point Vidéo') }] },
    { label: T('Édition'), submenu: [{ role: 'cut', label: T('Couper') }, { role: 'copy', label: T('Copier') }, { role: 'paste', label: T('Coller') }, { role: 'selectAll', label: T('Tout sélectionner') }] },
    { label: T('Fenêtre'), submenu: [{ role: 'minimize', label: T('Réduire') }, { role: 'zoom', label: T('Agrandir') }] }
  ]));
}

app.on('second-instance', (_e, argv, cwd) => {
  if (!controlWin || controlWin.isDestroyed()) return;
  if (controlWin.isMinimized()) controlWin.restore();
  controlWin.focus();
  const f = argv.filter(a => /\.(pv|rp)show$/i.test(a)).map(a => path.resolve(cwd || '.', a)).find(a => fs.existsSync(a));
  if (f) send(controlWin, 'status', { type: 'open-show', show: readShow(f) });
});
app.on('child-process-gone', (_e, d) => {
  if (d.type === 'GPU' && !quitting) send(controlWin, 'status', { type: 'gpu-restart', reason: d.reason });
});

/* ---------- Choix de la langue à l'ouverture ---------- */
let started = false;
function askLanguage() {
  return new Promise(resolve => {
    let done = false;
    const win = new BrowserWindow({
      width: 560, height: 330, resizable: false, frame: false, show: false, center: true, backgroundColor: '#12161d',
      title: 'Point Vidéo', icon: path.join(__dirname, 'assets', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false }
    });
    win.setMenu(null);
    harden(win);
    const finish = (lang, ask) => {
      if (done) return;
      done = true;
      ipcMain.removeHandler('choose-lang');
      resolve({ lang, ask });
      if (!win.isDestroyed()) win.destroy();
    };
    ipcMain.handle('choose-lang', (_e, r) => { finish(r && r.lang === 'en' ? 'en' : 'fr', !(r && r.ask === false)); return true; });
    win.on('closed', () => finish(config.lang || 'fr', true));
    win.once('ready-to-show', () => win.show());
    win.loadFile(path.join(__dirname, 'lang.html'), { query: { last: config.lang || 'fr' } });
  });
}
// Changement de langue depuis les paramètres : relance de l'appli (le show est repris automatiquement)
/* ---------- Mises à jour (site French AV, repli GitHub) ---------- */
const updater = require('./updater');
const upd = { info: null, file: null, abort: null, busy: false };
const netFetch = (...a) => require('electron').net.fetch(...a);
async function updateCheck() {
  const r = await updater.check({ fetchFn: netFetch, current: app.getVersion(), beta: BETA });
  if (r.ok) upd.info = r;
  return r;
}
ipcMain.handle('update-check', () => updateCheck());
ipcMain.handle('update-download', async () => {
  const info = upd.info;
  if (!info || !info.available) return { ok: false, error: T('Aucune mise à jour à télécharger') };
  if (!info.url) return { ok: false, error: T('Pas de téléchargement pour cet ordinateur : passer par la page du site'), page: info.page };
  if (upd.busy) return { ok: false, error: T('Téléchargement déjà en cours') };
  upd.busy = true; upd.file = null;
  const ctl = new AbortController(); upd.abort = ctl;
  try {
    const dir = updater.workDir();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    const r = await updater.download({ fetchFn: netFetch, url: info.url, sha256: info.sha256, dir, signal: ctl.signal,
      onProgress: (p, got, total) => send(controlWin, 'status', { type: 'update-progress', p, got, total }) });
    upd.file = r.file;
    return { ok: true, size: r.size, verified: !!info.sha256 };
  } catch (e) {
    return { ok: false, error: ctl.signal.aborted ? T('Téléchargement annulé') : String(e && e.message || e) };
  } finally { upd.busy = false; upd.abort = null; }
});
ipcMain.handle('update-cancel', () => { if (upd.abort) upd.abort.abort(); return true; });
ipcMain.handle('update-install', async () => {
  if (!upd.file || !fs.existsSync(upd.file)) return { ok: false, error: T('Télécharger la mise à jour d\'abord') };
  try {
    const job = await updater.prepareInstall({ file: upd.file, workDir: updater.workDir() });
    job.launch();
    if (job.kind === 'mac-manual') return { ok: true, kind: job.kind };
    // L'installateur (Windows) ou le script (Mac) prend le relais : Point Vidéo se ferme sans redemander l'enregistrement
    setTimeout(() => { dirty = false; quitting = true; restoreDisplayModesSync(); app.quit(); }, 700);
    return { ok: true, kind: job.kind };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('update-open-page', () => { const u = (upd.info && upd.info.page) || updater.SITE_PAGE; shell.openExternal(u); return true; });

ipcMain.handle('relaunch', () => { quitting = true; killConversions(); restoreDisplayModesSync(); app.relaunch({ args: process.argv.slice(1).filter(x => !/\.(pv|rp)show$/i.test(x)) }); app.exit(0); });

pvMark('avant whenReady');
app.whenReady().then(async () => {
  pvMark('ready');
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(true));
  powerSaveBlocker.start('prevent-display-sleep');
  pvMark('avant loadConfig();');
  loadConfig();
  if ((config.askLang || !config.lang) && !process.env.PV_LANG) {
    const r = await askLanguage();
    config.lang = r.lang; config.askLang = r.ask;
    sanitizeConfig(); saveConfig();
  } else if (process.env.PV_LANG) { config.lang = process.env.PV_LANG; sanitizeConfig(); }
  started = true;
  pvMark('avant macMenu();');
  macMenu();
  pvMark('avant createControl();');
  createControl();
  pvMark('avant applyOutputs();');
  applyOutputs();
  pvMark('avant applyRemote();');
  applyRemote();
  pvMark('avant applyStage();');
  applyStage();
  pvMark('avant atemConnect();');
  atemConnect();
  pvMark('avant applyPeer();');
  applyPeer();
  // Vérification discrète des mises à jour au démarrage (sans effet hors ligne)
  if (config.updateCheck !== false) setTimeout(async () => {
    try { const r = await updateCheck(); if (r.ok && r.available) send(controlWin, 'status', { type: 'update-available', info: r }); } catch {}
  }, 8000);

  const onDisplays = () => { for (const id of outputs.keys()) placeOutput(id); placeStage(); send(controlWin, 'status', { type: 'displays-changed' }); };
  lastMap = resolvedDisplays(); lastStage = stageDisplayId();
  const dLabel = d => `${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)}`;
  screen.on('display-removed', (_e, d) => {
    const outs = effOutputs().filter(o => lastMap[o.id] === d.id).map(o => o.name);
    if (mappingOn()) config.mapping.outputs.filter(o => Number(o.displayId) === d.id).forEach(o => outs.push(o.name));
    const stage = lastStage === d.id;
    onDisplays();
    send(controlWin, 'status', { type: 'display-alert', kind: 'removed', label: dLabel(d), outputs: outs, stage });
    lastMap = resolvedDisplays(); lastStage = stageDisplayId();
  });
  screen.on('display-added', (_e, d) => {
    onDisplays();
    lastMap = resolvedDisplays(); lastStage = stageDisplayId();
    const outs = effOutputs().filter(o => lastMap[o.id] === d.id).map(o => o.name);
    send(controlWin, 'status', { type: 'display-alert', kind: 'added', label: dLabel(d), outputs: outs, stage: lastStage === d.id });
  });
  screen.on('display-metrics-changed', () => { setTimeout(onDisplays, 300); });
});

app.on('before-quit', e => {
  // La question vient avant la fermeture des fenêtres : si on annule, les sorties restent à l'antenne et protégées
  if (!quitting && !confirmQuit()) { e.preventDefault(); return; }
  quitting = true;
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); killConversions(); restoreDisplayModesSync(); for (const id of [...ndiSenders.keys()]) stopNdi(id); });
app.on('window-all-closed', () => { if (started) app.quit(); });

// Une erreur imprévue ne doit jamais bloquer le show avec une boîte de dialogue
process.on('uncaughtException', err => { try { console.error(err); } catch {} });
global.__pv = { readShow };
