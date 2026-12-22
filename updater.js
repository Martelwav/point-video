'use strict';
// Mises à jour de Point Vidéo : vérification sur le site French AV, téléchargement et installation.
// Source principale : https://martelwav.github.io/french-av/updates/point-video.json
//   { "app", "version", "date", "page_url", "notes_url", "notes_fr", "notes_en",
//     "downloads": { "windows", "mac-arm64", "mac-x64" }, "sha256": { idem, facultatif } }
// Repli si le site ne répond pas : la dernière release GitHub du dépôt.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const SITE_JSON = 'https://martelwav.github.io/french-av/updates/point-video.json';
const SITE_PAGE = 'https://martelwav.github.io/french-av/point-video.html';

function platformKey(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
  return null;
}

// Compare deux versions « 3.1.0 », « v3.2.0-beta.2 »… Renvoie >0 si a est plus récente que b.
function parseVer(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim());
  if (!m) return null;
  return { n: [+m[1], +(m[2] || 0), +(m[3] || 0)], pre: m[4] ? m[4].split('.') : [] };
}
function compareVersions(a, b) {
  const x = parseVer(a), y = parseVer(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn && +p !== +q) return +p - +q;
    if (pn !== qn) return pn ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

const okUrl = u => typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u);
const okSha = s => typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s.replace(/^sha256:/i, ''));

// Fiche du site → format commun
function fromSite(j) {
  if (!j || typeof j !== 'object' || !parseVer(j.version)) throw new Error('fiche invalide');
  const downloads = {}, sha256 = {};
  for (const k of ['windows', 'mac-arm64', 'mac-x64']) {
    if (j.downloads && okUrl(j.downloads[k])) downloads[k] = j.downloads[k];
    if (j.sha256 && okSha(j.sha256[k])) sha256[k] = j.sha256[k].replace(/^sha256:/i, '').toLowerCase();
  }
  return { version: String(j.version).replace(/^v/, ''), date: String(j.date || '').slice(0, 20),
    notes_fr: String(j.notes_fr || '').slice(0, 4000), notes_en: String(j.notes_en || j.notes_fr || '').slice(0, 4000),
    page: okUrl(j.page_url) ? j.page_url : okUrl(j.notes_url) ? j.notes_url : SITE_PAGE,
    notesUrl: okUrl(j.notes_url) ? j.notes_url : null, downloads, sha256, source: 'site' };
}
// Release GitHub → format commun
function fromGithub(r, repo) {
  if (!r || !parseVer(r.tag_name)) throw new Error('release invalide');
  const downloads = {}, sha256 = {};
  const pick = { windows: /Windows\.zip$/i, 'mac-arm64': /Mac-Apple-Silicon\.zip$/i, 'mac-x64': /Mac-Intel\.zip$/i };
  for (const a of r.assets || []) for (const [k, re] of Object.entries(pick)) {
    if (re.test(a.name || '') && okUrl(a.browser_download_url)) {
      downloads[k] = a.browser_download_url;
      if (okSha(a.digest)) sha256[k] = a.digest.replace(/^sha256:/i, '').toLowerCase();
    }
  }
  // Notes de release (Markdown) → texte simple, sans le tableau des téléchargements
  let body = String(r.body || '');
  // Seulement la première entrée de « Nouveautés » si la release en a une
  const nv = /^#+\s*(Nouveautés|What's new)[^\n]*\n([\s\S]*)$/im.exec(body);
  if (nv) body = (nv[2].split(/\n\s*\n/).find(x => x.trim()) || body);
  const notes = body.split(/\r?\n/)
    .filter(l => !/^\s*\|/.test(l))
    .map(l => l.replace(/^#+\s*/, '').replace(/\*\*|`/g, '').replace(/^\s*[-*]\s+/, '• '))
    .join('\n').replace(/^(Téléchargements|Downloads)[^\n]*$/gim, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
  return { version: String(r.tag_name).replace(/^v/, ''), date: String(r.published_at || '').slice(0, 10), notes_fr: notes, notes_en: notes,
    page: okUrl(r.html_url) ? r.html_url : `https://github.com/Martelwav/${repo}/releases`, downloads, sha256, source: 'github' };
}

function withTimeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}
async function getJson(fetchFn, url, ms = 10000) {
  const to = withTimeout(ms);
  try {
    const r = await fetchFn(url, { signal: to.signal, cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { to.done(); }
}

// Vérifie s'il existe une version plus récente. Ne lève jamais d'erreur : renvoie { ok:false, error } si hors ligne.
async function check({ fetchFn, current, beta = false, platform = process.platform, arch = process.arch }) {
  const key = platformKey(platform, arch);
  const repo = beta ? 'point-video-beta' : 'point-video';
  let info = null, errors = [];
  if (!beta) {
    try { info = fromSite(await getJson(fetchFn, SITE_JSON + '?t=' + Date.now())); } catch (e) { errors.push('site: ' + (e.message || e)); }
  }
  if (!info) {
    try {
      if (beta) {
        const list = await getJson(fetchFn, `https://api.github.com/repos/Martelwav/${repo}/releases?per_page=10`);
        const r = (Array.isArray(list) ? list : []).filter(x => !x.draft).sort((a, b) => compareVersions(b.tag_name, a.tag_name))[0];
        info = fromGithub(r, repo);
      } else info = fromGithub(await getJson(fetchFn, `https://api.github.com/repos/Martelwav/${repo}/releases/latest`), repo);
    } catch (e) { errors.push('github: ' + (e.message || e)); }
  }
  if (!info) return { ok: false, current, error: errors.join(' ; ') };
  const newer = compareVersions(info.version, current) > 0;
  return { ok: true, current, available: newer, ...info,
    url: (key && info.downloads[key]) || null, sha256: (key && info.sha256[key]) || null, platformKey: key };
}

// Téléchargement en flux, avec progression (0..1) et contrôle sha256 si fourni
async function download({ fetchFn, url, sha256, dir, onProgress, signal }) {
  if (!okUrl(url)) throw new Error('adresse de téléchargement invalide');
  fs.mkdirSync(dir, { recursive: true });
  const name = decodeURIComponent(url.split('/').pop().split('?')[0] || 'update.zip').replace(/[^\w.() -]+/g, '_') || 'update.zip';
  const file = path.join(dir, name);
  const r = await fetchFn(url, { signal, cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const total = Number(r.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  let got = 0, last = 0, werr = null, fail;
  // Disque plein, dossier retiré… : l'erreur d'écriture arrête le téléchargement au lieu de le bloquer
  const broken = new Promise((_, rej) => { fail = rej; });
  broken.catch(() => {});
  out.on('error', e => { werr = e; fail(e); });
  try {
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), broken]);
      if (done) break;
      const buf = Buffer.from(value);
      hash.update(buf); got += buf.length;
      if (werr) throw werr;
      if (!out.write(buf)) await Promise.race([new Promise(res => out.once('drain', res)), broken]);
      const now = Date.now();
      if (onProgress && now - last > 150) { last = now; onProgress(total ? got / total : 0, got, total); }
    }
  } catch (e) { out.destroy(); try { fs.unlinkSync(file); } catch {} throw e; }
  try { await Promise.race([new Promise((res, rej) => out.end(err => (err ? rej(err) : res()))), broken]); }
  catch (e) { try { fs.unlinkSync(file); } catch {} throw e; }
  if (onProgress) onProgress(1, got, total || got);
  if (total && got !== total) { try { fs.unlinkSync(file); } catch {} throw new Error('téléchargement incomplet'); }
  const digest = hash.digest('hex');
  if (sha256 && digest !== sha256) { try { fs.unlinkSync(file); } catch {} throw new Error('fichier corrompu (sha256 différent)'); }
  return { file, size: got, sha256: digest };
}

const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true, maxBuffer: 1e7 }, (e, so, se) => (e ? rej(new Error((se || e.message || '').toString().trim().slice(0, 300))) : res(so))));

function findFirst(dir, test, depth = 4) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) { const p = path.join(dir, e.name); if (test(e, p)) return p; }
  if (depth > 0) for (const e of entries) if (e.isDirectory() && !/\.app$/i.test(e.name)) { const f = findFirst(path.join(dir, e.name), test, depth - 1); if (f) return f; }
  return null;
}

async function extract(zip, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === 'darwin') { await run('/usr/bin/ditto', ['-x', '-k', zip, dest]); return; }
  try { await run('tar', ['-xf', zip, '-C', dest]); }
  catch { await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`]); }
}

// Dossier .app en cours d'exécution (Mac)
function currentBundle(execPath = process.execPath) {
  const m = /^(.*?\.app)(\/|$)/.exec(execPath);
  return m ? m[1] : null;
}

// Prépare l'installation et renvoie une fonction à lancer juste avant de quitter.
// Windows : lance l'installateur NSIS (l'utilisateur garde la main : dossier, puis « Lancer Point Vidéo »).
// Mac : un petit script attend la fermeture de l'appli, remplace le .app au même endroit et relance.
async function prepareInstall({ file, workDir, pid = process.pid }) {
  const dest = path.join(workDir, 'extrait');
  await extract(file, dest);
  if (process.platform === 'win32') {
    const exe = findFirst(dest, (e) => e.isFile() && /^Install.*\.exe$/i.test(e.name));
    if (!exe) throw new Error('installateur introuvable dans le zip');
    return { kind: 'windows', target: exe, launch: () => spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false }).unref() };
  }
  if (process.platform === 'darwin') {
    const newApp = findFirst(dest, (e) => e.isDirectory() && /\.app$/i.test(e.name));
    if (!newApp) throw new Error('application introuvable dans le zip');
    const old = currentBundle();
    if (!old) throw new Error('emplacement de l\'appli inconnu');
    const parent = path.dirname(old);
    try { fs.accessSync(parent, fs.constants.W_OK); fs.accessSync(old, fs.constants.W_OK); }
    catch { return { kind: 'mac-manual', target: newApp, launch: () => spawn('/usr/bin/open', ['-R', newApp], { detached: true, stdio: 'ignore' }).unref() }; }
    // Même nom que la nouvelle appli (« Point Video.app »), à la place de l'ancienne
    const target = path.join(parent, path.basename(newApp));
    const script = path.join(workDir, 'installer.sh');
    const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
    fs.writeFileSync(script, [
      '#!/bin/bash',
      `PID=${Number(pid) || 0}; OLD=${q(old)}; NEW=${q(newApp)}; DEST=${q(target)}; BK=${q(path.join(workDir, 'ancienne.app'))}`,
      'for i in $(seq 1 300); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done',
      'sleep 1',
      'rm -rf "$BK"',
      'mv "$OLD" "$BK" || { open "$OLD"; exit 1; }',
      '[ "$DEST" != "$OLD" ] && [ -e "$DEST" ] && rm -rf "$DEST"',
      'if /usr/bin/ditto "$NEW" "$DEST"; then',
      '  /usr/bin/xattr -dr com.apple.quarantine "$DEST" 2>/dev/null',
      '  rm -rf "$BK"; open "$DEST"',
      'else',
      '  rm -rf "$DEST"; mv "$BK" "$OLD"; open "$OLD"',
      'fi',
      ''
    ].join('\n'), { mode: 0o755 });
    return { kind: 'mac', target, launch: () => spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref() };
  }
  throw new Error('système non pris en charge');
}

module.exports = { SITE_JSON, SITE_PAGE, platformKey, compareVersions, fromSite, fromGithub, check, download, prepareInstall, currentBundle, workDir: () => path.join(os.tmpdir(), 'point-video-maj') };
