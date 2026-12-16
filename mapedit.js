'use strict';
/* ======================================================================
   Point Vidéo Bêta — éditeur de mapping (fenêtre de régie)
   Chaque modification est appliquée tout de suite sur les projecteurs,
   puis enregistrée sur ce PC (le mapping dépend de la salle, pas du show).
   ====================================================================== */
const ME = { m: null, orig: null, sel: 0, view: 'out', pt: -1, drag: null, drawing: null, test: false, ids: false, saveT: null, raf: 0 };
const MAP_COLORS = ['#ff4d4d', '#3dd17a', '#4c8dff', '#ffc43d'];
const clone = o => JSON.parse(JSON.stringify(o));
const mcv = $('mapCanvas');

function mapOpen() {
  if (!S.locked) {} // le mapping se règle hors du mode live (bouton masqué en live)
  ME.m = clone(S.config.mapping);
  ME.orig = clone(S.config.mapping);
  ME.sel = Math.min(ME.sel, ME.m.outputs.length - 1);
  ME.pt = -1; ME.drawing = null;
  $('mapModal').hidden = false;
  mapCheck(false);
  mapFill();
  requestAnimationFrame(mapDraw);
  mcv.focus();
}
function mapClose() {
  if (ME.drawing) ME.drawing = null;
  if (ME.test) mapSetTest(false);
  if (ME.ids) { ME.ids = false; $('mapIds').classList.remove('on'); api.toOutput(['map'], { type: 'mapids', on: false }); }
  mapCommit(true);
  $('mapModal').hidden = true;
}
$('btnMapping').onclick = mapOpen;
$('btnMappingOpen').onclick = () => { $('settings').hidden = true; mapOpen(); };
$('mapClose').onclick = mapClose;
$('mapRevert').onclick = () => {
  if (!confirm(T('Revenir aux réglages du mapping d\'avant l\'ouverture de cette fenêtre ?'))) return;
  ME.m = clone(ME.orig); ME.sel = 0; ME.pt = -1; mapChanged(); mapFill();
};
function mapSetTest(on) { ME.test = on; $('mapTest').classList.toggle('on', on); api.toOutput(['map'], { type: 'test', on }); }
$('mapTest').onclick = () => mapSetTest(!ME.test);
$('mapIds').onclick = () => { ME.ids = !ME.ids; $('mapIds').classList.toggle('on', ME.ids); api.toOutput(['map'], { type: 'mapids', on: ME.ids }); };

// Application en direct (une fois par image au plus), enregistrement une seconde après la dernière modification
function mapChanged() {
  if (!ME.raf) ME.raf = requestAnimationFrame(() => { ME.raf = 0; api.mapLive(ME.m); mapDraw(); });
  clearTimeout(ME.saveT);
  ME.saveT = setTimeout(() => mapCommit(false), 1000);
}
function mapCommit(force) {
  clearTimeout(ME.saveT);
  if (!ME.m) return;
  if (!force && JSON.stringify(ME.m) === JSON.stringify(S.config.mapping)) return;
  api.mapLive(ME.m);
  S.config.mapping = clone(ME.m);
  api.mapSave();
}
const curOut = () => ME.m.outputs[ME.sel];

/* ---------- Champs ---------- */
const GRID_N = [2, 3, 4, 5, 6, 7, 8, 9];
$('mpCols').innerHTML = $('mpRows').innerHTML = GRID_N.map(n => `<option>${n}</option>`).join('');
function mapFill() {
  const m = ME.m, o = curOut();
  setV($('mcW'), m.comp.w); setV($('mcH'), m.comp.h);
  $('mpTabs').innerHTML = m.outputs.map((x, i) =>
    `<button class="mpTab ${i === ME.sel ? 'on' : ''}" data-i="${i}" style="--c:${MAP_COLORS[i]}"><i></i>${esc(x.name)}</button>`).join('') +
    (m.outputs.length < 4 ? `<button class="mpTab add" id="mpAdd" title="${T('Ajouter un projecteur')}">+</button>` : '') +
    (m.outputs.length > 1 ? `<button class="mpTab rem" id="mpRem" title="${T('Retirer ce projecteur')}">−</button>` : '');
  const disp = (S.displays || []);
  const ctlDisp = disp.find(d => d.control) || disp.find(d => d.primary);
  // L'écran de la régie ne peut pas être choisi : la fenêtre du mapping le recouvrirait
  $('mpDisp').innerHTML = `<option value="">${T('Aucun : aperçu en fenêtre')}</option>` +
    disp.map(d => `<option value="${d.id}"${d === ctlDisp ? ' disabled' : ''}>${esc(d.label)}${d === ctlDisp ? ' — ' + T('écran de la régie') : ''}</option>`).join('');
  setV($('mpName'), o.name);
  $('mpDisp').value = o.displayId == null ? '' : String(o.displayId);
  setV($('mpX'), Math.round(o.src.x)); setV($('mpY'), Math.round(o.src.y)); setV($('mpW'), Math.round(o.src.w)); setV($('mpH'), Math.round(o.src.h));
  $('mpRot').value = String(o.rot || 0);
  $('mpFH').checked = !!o.flipH; $('mpFV').checked = !!o.flipV;
  setV($('mpBL'), Math.round(o.blend.l)); setV($('mpBR'), Math.round(o.blend.r)); setV($('mpBT'), Math.round(o.blend.t)); setV($('mpBB'), Math.round(o.blend.b));
  $('mpCurve').value = o.curve; $('mpCurveV').textContent = (+o.curve).toFixed(2);
  $('mpGamma').value = o.gamma; $('mpGammaV').textContent = (+o.gamma).toFixed(2);
  $('mpBlack').value = o.black; $('mpBlackV').textContent = Math.round(o.black * 100) + ' %';
  $('mpCols').value = String(o.grid.cols); $('mpRows').value = String(o.grid.rows);
  $('mpMask').classList.toggle('on', !!ME.drawing);
  $('mpMask').textContent = !ME.drawing ? T('Dessiner un masque') : ME.drawing.length >= 3 ? T('Fermer le masque') : T('Annuler le masque');
  $('mpMaskClear').disabled = !(o.masks && o.masks.length);
  const warn = ctlDisp && String(o.displayId) === String(ctlDisp.id);
  $('mapHelp').textContent = ME.view === 'comp'
    ? T('Glisser une zone pour la déplacer, son coin bas droit pour la redimensionner.')
    : ME.drawing ? T('Cliquer pour poser les points du masque. Pour le fermer : cliquer sur le premier point, double-cliquer, Entrée ou « Fermer le masque ». Retour arrière : enlever le dernier point. Échap : annuler.')
    : T('Glisser les points de la grille. Flèches : réglage fin du point choisi (Maj : plus grand pas).') + (warn ? ' ' + T('Attention : cet écran est celui de la régie.') : '');
}
$('mpTabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mpAdd') {
    const n = ME.m.outputs.length, prev = ME.m.outputs[n - 1];
    ME.m.outputs.push({ id: 'ABCD'.split('').find(c => !ME.m.outputs.some(o => o.id === c)), name: L`Projecteur ${n + 1}`, displayId: null,
      src: { ...prev.src }, rot: 0, flipH: false, flipV: false, blend: { l: 0, r: 0, t: 0, b: 0 }, curve: 2, gamma: 2.2, black: 0,
      grid: MapMath.flatGrid(2, 2), masks: [] });
    ME.sel = n;
  } else if (b.id === 'mpRem') {
    if (!confirm(L`Retirer « ${curOut().name} » ?`)) return;
    ME.m.outputs.splice(ME.sel, 1); ME.sel = Math.max(0, ME.sel - 1);
  } else ME.sel = +b.dataset.i;
  ME.pt = -1; ME.drawing = null;
  mapChanged(); mapFill();
});
const mNum = (el, d) => { const v = parseFloat(el.value); return Number.isFinite(v) ? v : d; };
const onField = (id, fn) => $(id).addEventListener($(id).type === 'range' || $(id).tagName === 'SELECT' || $(id).type === 'checkbox' ? 'input' : 'change', () => { fn(curOut()); mapChanged(); mapFill(); });
$('mcW').addEventListener('change', () => { ME.m.comp.w = Math.max(64, Math.min(16384, Math.round(mNum($('mcW'), 1920)))); mapChanged(); mapFill(); });
$('mcH').addEventListener('change', () => { ME.m.comp.h = Math.max(64, Math.min(16384, Math.round(mNum($('mcH'), 1080)))); mapChanged(); mapFill(); });
onField('mpName', o => { o.name = $('mpName').value.trim().slice(0, 40) || o.name; });
onField('mpDisp', o => {
  const v = $('mpDisp').value; o.displayId = v ? Number(v) : null;
  // un écran ne sert qu'à un projecteur
  if (v) ME.m.outputs.forEach(x => { if (x !== o && String(x.displayId) === v) x.displayId = null; });
  setTimeout(() => mapCheck(false), 400);
});
onField('mpX', o => { o.src.x = Math.max(0, mNum($('mpX'), o.src.x)); });
onField('mpY', o => { o.src.y = Math.max(0, mNum($('mpY'), o.src.y)); });
onField('mpW', o => { o.src.w = Math.max(16, mNum($('mpW'), o.src.w)); });
onField('mpH', o => { o.src.h = Math.max(16, mNum($('mpH'), o.src.h)); });
onField('mpRot', o => { o.rot = +$('mpRot').value; });
onField('mpFH', o => { o.flipH = $('mpFH').checked; });
onField('mpFV', o => { o.flipV = $('mpFV').checked; });
onField('mpBL', o => { o.blend.l = Math.max(0, mNum($('mpBL'), 0)); });
onField('mpBR', o => { o.blend.r = Math.max(0, mNum($('mpBR'), 0)); });
onField('mpBT', o => { o.blend.t = Math.max(0, mNum($('mpBT'), 0)); });
onField('mpBB', o => { o.blend.b = Math.max(0, mNum($('mpBB'), 0)); });
onField('mpCurve', o => { o.curve = +$('mpCurve').value; });
onField('mpGamma', o => { o.gamma = +$('mpGamma').value; });
onField('mpBlack', o => { o.black = +$('mpBlack').value; });
const regrid = o => { o.grid = MapMath.resample(o.grid, +$('mpCols').value, +$('mpRows').value); ME.pt = -1; };
onField('mpCols', regrid);
onField('mpRows', regrid);
$('mpFlat').onclick = () => { const o = curOut(); o.grid = MapMath.flatGrid(o.grid.cols, o.grid.rows); ME.pt = -1; mapChanged(); mapFill(); };
$('mpMask').onclick = () => {
  if (ME.drawing) { if (ME.drawing.length >= 3) finishMask(); else { ME.drawing = null; ME.hover = null; mapFill(); mapDraw(); } return; }
  ME.drawing = []; ME.view = 'out'; mapViewButtons(); mapFill(); mapDraw(); mcv.focus();
};
$('mpMaskClear').onclick = () => { curOut().masks = []; ME.drawing = null; mapChanged(); mapFill(); };

/* ---------- Assistant ---------- */
$('maApply').onclick = () => {
  const n = +$('maN').value, lay = $('maLay').value, portrait = $('maPortrait').checked;
  let pw = Math.max(64, mNum($('maW'), 1920)), ph = Math.max(64, mNum($('maH'), 1080));
  const ov = Math.max(0, mNum($('maOv'), 0));
  if (portrait) [pw, ph] = [ph, pw];               // taille de l'image vue par le projecteur une fois tourné
  if (!confirm(T('Remplacer les réglages actuels du mapping (zones, fondus, grilles et masques) ?'))) return;
  // écrans proposés : tous sauf celui de la régie, de gauche à droite
  const disp = (S.displays || []).filter(d => !d.control && !(d.primary && !(S.displays || []).some(x => x.control)));
  const zones = [];
  let cw, ch;
  if (lay === 'h' || n === 1) { cw = n * pw - (n - 1) * ov; ch = ph; for (let i = 0; i < n; i++) zones.push({ x: i * (pw - ov), y: 0, l: i ? ov : 0, r: i < n - 1 ? ov : 0, t: 0, b: 0 }); }
  else if (lay === 'v') { cw = pw; ch = n * ph - (n - 1) * ov; for (let i = 0; i < n; i++) zones.push({ x: 0, y: i * (ph - ov), l: 0, r: 0, t: i ? ov : 0, b: i < n - 1 ? ov : 0 }); }
  else if (lay === 'g') {
    cw = 2 * pw - ov; ch = 2 * ph - ov;
    for (let i = 0; i < n; i++) { const c = i % 2, r = Math.floor(i / 2); zones.push({ x: c * (pw - ov), y: r * (ph - ov), l: c ? ov : 0, r: c ? 0 : ov, t: r ? ov : 0, b: r || n <= 2 ? 0 : ov }); }
  } else { cw = n * pw; ch = ph; for (let i = 0; i < n; i++) zones.push({ x: i * pw, y: 0, l: 0, r: 0, t: 0, b: 0 }); }
  ME.m.comp = { w: Math.round(cw), h: Math.round(ch) };
  ME.m.outputs = zones.map((z, i) => ({
    id: 'ABCD'[i], name: L`Projecteur ${i + 1}`, displayId: disp[i] ? disp[i].id : null,
    src: { x: z.x, y: z.y, w: pw, h: ph }, rot: portrait ? 90 : 0, flipH: false, flipV: false,
    blend: { l: z.l, r: z.r, t: z.t, b: z.b }, curve: 2, gamma: 2.2, black: 0, grid: MapMath.flatGrid(2, 2), masks: []
  }));
  ME.sel = 0; ME.pt = -1;
  mapChanged(); mapFill();
  toast(L`Composition ${Math.round(cw)} × ${Math.round(ch)} px, ${n} projecteur(s)`);
};

/* ---------- Vues ---------- */
function mapViewButtons() { document.querySelectorAll('[data-mview]').forEach(b => b.classList.toggle('on', b.dataset.mview === ME.view)); }
document.querySelectorAll('[data-mview]').forEach(b => b.onclick = () => { ME.view = b.dataset.mview; ME.drawing = null; mapViewButtons(); mapFill(); mapDraw(); });

// Géométrie de la vue « projecteur » : le cadre de l'écran, avec une marge pour sortir des bords
function outFrame() {
  const r = mcv.getBoundingClientRect(), o = curOut();
  const d = (S.displays || []).find(x => String(x.id) === String(o.displayId));
  let ar = 16 / 9;
  if (d && d.w && d.h) ar = d.w / d.h;
  const M = 0.1, W = r.width * (1 - 2 * M), H = r.height * (1 - 2 * M);
  let w = W, h = W / ar; if (h > H) { h = H; w = H * ar; }
  return { x: (r.width - w) / 2, y: (r.height - h) / 2, w, h };
}
function compFrame() {
  const r = mcv.getBoundingClientRect(), c = ME.m.comp, M = 30;
  const k = Math.min((r.width - 2 * M) / c.w, (r.height - 2 * M) / c.h);
  return { x: (r.width - c.w * k) / 2, y: (r.height - c.h * k) / 2, k };
}

function mapDraw() {
  if ($('mapModal').hidden || !ME.m) return;
  const r = mcv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (mcv.width !== Math.round(r.width * dpr) || mcv.height !== Math.round(r.height * dpr)) { mcv.width = Math.round(r.width * dpr); mcv.height = Math.round(r.height * dpr); }
  const g = mcv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, r.width, r.height);
  g.fillStyle = '#0b0e13'; g.fillRect(0, 0, r.width, r.height);
  if (ME.view === 'comp') drawComp(g); else drawOut(g);
}
window.addEventListener('resize', () => mapDraw());

function drawComp(g) {
  const f = compFrame(), c = ME.m.comp;
  g.fillStyle = '#1a1f28'; g.fillRect(f.x, f.y, c.w * f.k, c.h * f.k);
  g.strokeStyle = '#3a4352'; g.lineWidth = 1; g.strokeRect(f.x + .5, f.y + .5, c.w * f.k, c.h * f.k);
  g.fillStyle = '#8e98a7'; g.font = '600 12px "Barlow Semi Condensed", sans-serif';
  g.fillText(L`Composition ${c.w} × ${c.h}`, f.x, f.y - 8);
  ME.m.outputs.forEach((o, i) => {
    const col = MAP_COLORS[i], s = o.src;
    const x = f.x + s.x * f.k, y = f.y + s.y * f.k, w = s.w * f.k, h = s.h * f.k;
    g.fillStyle = col + (i === ME.sel ? '33' : '1a'); g.fillRect(x, y, w, h);
    // zones de fondu
    g.fillStyle = col + '40';
    const b = o.blend;
    if (b.l) g.fillRect(x, y, b.l * f.k, h); if (b.r) g.fillRect(x + w - b.r * f.k, y, b.r * f.k, h);
    if (b.t) g.fillRect(x, y, w, b.t * f.k); if (b.b) g.fillRect(x, y + h - b.b * f.k, w, b.b * f.k);
    g.strokeStyle = col; g.lineWidth = i === ME.sel ? 2.5 : 1.5; g.strokeRect(x, y, w, h);
    g.fillStyle = col; g.fillRect(x + w - 8, y + h - 8, 8, 8);
    g.font = '700 15px "Barlow Condensed", sans-serif'; g.fillText(o.name, x + 8, y + 20);
    g.font = '500 12px "Barlow Semi Condensed", sans-serif'; g.fillStyle = '#c9d0da';
    g.fillText(`${Math.round(s.w)} × ${Math.round(s.h)}${o.rot ? ' · ' + o.rot + '°' : ''}`, x + 8, y + 36);
  });
}

function drawOut(g) {
  const o = curOut(), F = outFrame(), col = MAP_COLORS[ME.sel];
  const P = (p) => [F.x + p[0] * F.w, F.y + p[1] * F.h];
  // l'écran du projecteur
  g.fillStyle = '#151a22'; g.fillRect(F.x, F.y, F.w, F.h);
  g.strokeStyle = '#3a4352'; g.setLineDash([4, 4]); g.strokeRect(F.x + .5, F.y + .5, F.w, F.h); g.setLineDash([]);
  // image déformée : grille fine
  const f = MapMath.warpFn(o.grid), N = 16;
  g.strokeStyle = col + '88'; g.lineWidth = 1;
  for (let k = 0; k <= N; k++) {
    g.beginPath(); for (let j = 0; j <= 48; j++) { const p = P(f(k / N, j / 48)); j ? g.lineTo(...p) : g.moveTo(...p); } g.stroke();
    g.beginPath(); for (let j = 0; j <= 48; j++) { const p = P(f(j / 48, k / N)); j ? g.lineTo(...p) : g.moveTo(...p); } g.stroke();
  }
  // contour
  g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
  const edge = [];
  for (let j = 0; j <= 48; j++) edge.push(f(j / 48, 0));
  for (let j = 0; j <= 48; j++) edge.push(f(1, j / 48));
  for (let j = 48; j >= 0; j--) edge.push(f(j / 48, 1));
  for (let j = 48; j >= 0; j--) edge.push(f(0, j / 48));
  edge.forEach((p, i) => { const q = P(p); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.stroke();
  // haut de l'image (repère d'orientation)
  const top = P(f(0.5, 0)); g.fillStyle = col; g.font = '600 12px "Barlow Semi Condensed", sans-serif'; g.textAlign = 'center';
  g.fillText(T('haut de l\'image'), top[0], top[1] - 8); g.textAlign = 'left';
  // masques
  for (const m of o.masks || []) {
    g.fillStyle = 'rgba(0,0,0,.75)'; g.strokeStyle = '#e2433f'; g.lineWidth = 1.5; g.beginPath();
    m.forEach((p, i) => { const q = P(p); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fill(); g.stroke();
  }
  if (ME.drawing) {
    g.strokeStyle = '#e2433f'; g.setLineDash([5, 4]); g.beginPath();
    ME.drawing.forEach((p, i) => { const q = P(p); i ? g.lineTo(...q) : g.moveTo(...q); });
    if (ME.hover) g.lineTo(...P(ME.hover));
    g.stroke(); g.setLineDash([]);
    ME.drawing.forEach(p => { const q = P(p); g.fillStyle = '#e2433f'; g.fillRect(q[0] - 3, q[1] - 3, 6, 6); });
    if (ME.drawing.length >= 3) { const q = P(ME.drawing[0]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(q[0], q[1], 8, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1; }
  }
  // points de la grille
  o.grid.pts.forEach((p, i) => {
    const q = P(p);
    g.beginPath(); g.arc(q[0], q[1], i === ME.pt ? 8 : 6, 0, Math.PI * 2);
    g.fillStyle = i === ME.pt ? '#fff' : col; g.fill();
    g.lineWidth = 2; g.strokeStyle = '#0b0e13'; g.stroke();
  });
  g.fillStyle = '#8e98a7'; g.font = '600 12px "Barlow Semi Condensed", sans-serif';
  g.fillText(L`${o.name} — écran du projecteur (pointillés)`, F.x, F.y - 10);
}

/* ---------- Souris ---------- */
function mouse(e) { const r = mcv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
mcv.addEventListener('pointerdown', e => {
  const [mx, my] = mouse(e);
  mcv.focus();
  if (ME.view === 'comp') {
    const f = compFrame();
    // la zone choisie d'abord, puis les autres du dessus vers le dessous
    const order = [ME.sel, ...ME.m.outputs.map((_, i) => i).filter(i => i !== ME.sel).reverse()];
    for (const i of order) {
      const s = ME.m.outputs[i].src, x = f.x + s.x * f.k, y = f.y + s.y * f.k, w = s.w * f.k, h = s.h * f.k;
      const corner = Math.abs(mx - (x + w)) < 10 && Math.abs(my - (y + h)) < 10;
      if (corner || (mx >= x && mx <= x + w && my >= y && my <= y + h)) {
        ME.sel = i; ME.drag = { kind: corner ? 'size' : 'move', mx, my, src: { ...s }, k: f.k };
        try { mcv.setPointerCapture(e.pointerId); } catch {}
        mapFill(); mapDraw(); return;
      }
    }
    return;
  }
  const F = outFrame(), p = [(mx - F.x) / F.w, (my - F.y) / F.h];
  if (ME.drawing) {
    mcv.focus();
    const d0 = ME.drawing.length ? Math.hypot(F.x + ME.drawing[0][0] * F.w - mx, F.y + ME.drawing[0][1] * F.h - my) : 1e9;
    if (ME.drawing.length >= 3 && d0 < 12) { finishMask(); return; }
    const last = ME.drawing[ME.drawing.length - 1];
    if (last && Math.hypot(F.x + last[0] * F.w - mx, F.y + last[1] * F.h - my) < 4) return;   // même endroit (double-clic)
    ME.drawing.push(p); mapFill(); mapDraw(); return;
  }
  const o = curOut();
  let best = -1, bd = 14;
  o.grid.pts.forEach((q, i) => { const d = Math.hypot(F.x + q[0] * F.w - mx, F.y + q[1] * F.h - my); if (d < bd) { bd = d; best = i; } });
  ME.pt = best;
  if (best >= 0) { ME.drag = { kind: 'pt', F }; try { mcv.setPointerCapture(e.pointerId); } catch {} }
  mapDraw();
});
mcv.addEventListener('pointermove', e => {
  const [mx, my] = mouse(e);
  if (ME.drawing && ME.view === 'out') { const F = outFrame(); ME.hover = [(mx - F.x) / F.w, (my - F.y) / F.h]; mapDraw(); return; }
  if (!ME.drag) return;
  const o = curOut(), d = ME.drag;
  if (d.kind === 'pt') {
    const lim = v => Math.max(-0.5, Math.min(1.5, v));
    o.grid.pts[ME.pt] = [lim((mx - d.F.x) / d.F.w), lim((my - d.F.y) / d.F.h)];
  } else if (d.kind === 'move') {
    o.src.x = Math.max(0, Math.round(d.src.x + (mx - d.mx) / d.k)); o.src.y = Math.max(0, Math.round(d.src.y + (my - d.my) / d.k));
  } else if (d.kind === 'size') {
    o.src.w = Math.max(16, Math.round(d.src.w + (mx - d.mx) / d.k)); o.src.h = Math.max(16, Math.round(d.src.h + (my - d.my) / d.k));
  }
  mapChanged();
});
mcv.addEventListener('dblclick', e => { if (ME.drawing && ME.drawing.length >= 3) { e.preventDefault(); finishMask(); } });
const endDrag = () => { if (ME.drag) { ME.drag = null; mapFill(); } };
mcv.addEventListener('pointerup', endDrag);
mcv.addEventListener('pointercancel', endDrag);
function finishMask() {
  const o = curOut();
  if (ME.drawing && ME.drawing.length >= 3) { o.masks = [...(o.masks || []), ME.drawing]; mapChanged(); }
  ME.drawing = null; ME.hover = null; mapFill(); mapDraw();
}
document.addEventListener('keydown', e => {
  if (!ME.drawing || $('mapModal').hidden) return;
  if (e.target && e.target.matches && e.target.matches('input, select, textarea')) return;
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishMask(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ME.drawing = null; ME.hover = null; mapFill(); mapDraw(); }
  else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); ME.drawing.pop(); mapFill(); mapDraw(); }
}, true);
mcv.addEventListener('keydown', e => {
  if (ME.drawing) return;
  if (ME.view !== 'out' || ME.pt < 0) return;
  const step = e.shiftKey ? 0.01 : 0.001, k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!k) return;
  e.preventDefault(); e.stopPropagation();
  const p = curOut().grid.pts[ME.pt];
  curOut().grid.pts[ME.pt] = [p[0] + k[0] * step, p[1] + k[1] * step];
  mapChanged();
});

/* ---------- Vérification des écrans des projecteurs ---------- */
let mapKeepTimer = null;
async function mapCheck(alertIfBad) {
  let r;
  try { r = await api.invoke('mapping-check'); } catch { return; }
  const box = $('mapWarn'), issues = (r && r.issues) || [];
  const text = i => i.kind === 'hz'
    ? L`Les écrans des projecteurs n'ont pas la même fréquence (${i.list.map(x => `${x.name} : ${x.hz} Hz`).join(', ')}) : l'image peut saccader ou se décaler entre projecteurs.`
    : i.kind === 'scale'
      ? L`Les écrans des projecteurs n'ont pas la même échelle d'affichage dans Windows (${i.list.map(x => `${x.name} : ${x.scale} %`).join(', ')}). Mettre tous les écrans des projecteurs à 100 %.`
      : i.kind === 'spaces'
        ? T('Sur Mac, une seule fenêtre ne peut couvrir plusieurs projecteurs que si « Les écrans disposent d\'espaces distincts » est désactivé (Réglages Système > Bureau et Dock).')
        : i.kind === 'covers'
          ? T('Les projecteurs choisis entourent l\'écran de la régie : la fenêtre du mapping s\'affiche en aperçu pour ne pas le recouvrir. Choisir des écrans voisins.')
          : L`L'écran de la régie ne peut pas servir de projecteur : ${i.names.join(', ')} n'est pas affiché. Choisir un autre écran.`;
  const btn = i => i.kind === 'hz' && i.fix ? `<button class="small" data-fix="hz">${L`Tout mettre à ${i.target} Hz`}</button>`
    : i.kind === 'scale' ? `<button class="small" data-fix="scale">${T('Ouvrir les paramètres d\'affichage')}</button>`
    : i.kind === 'spaces' ? `<button class="small" data-fix="spaces">${T('Corriger')}</button>` : '';
  box.innerHTML = issues.map(i => `<div class="mw"><span>${esc(text(i))}</span>${btn(i)}</div>`).join('');
  box.hidden = !issues.length;
  if (alertIfBad && issues.length) showAlert('bad', T('Mapping : écrans à régler'), text(issues[0]) + ' ' + T('Les réglages du mapping proposent de corriger.'), 15000);
}
$('mapWarn').addEventListener('click', async e => {
  const b = e.target.closest('[data-fix]'); if (!b) return;
  b.disabled = true;
  const r = await api.invoke('mapping-fix', b.dataset.fix);
  b.disabled = false;
  if (b.dataset.fix === 'spaces' && r && r.ok) showAlert('ok', T('Réglage modifié'), T('Fermer la session macOS (menu Pomme > Fermer la session) puis relancer Point Vidéo pour que le changement soit pris en compte.'), 0);
  if (b.dataset.fix === 'hz' && r && r.changed && r.changed.length) {
    // Comme Windows : retour automatique si on ne confirme pas (écran noir, mode refusé…)
    let left = 12;
    const box = $('keepMode');
    const upd = () => { $('keepText').textContent = L`Projecteurs à ${r.target} Hz. Garder ce réglage ? Retour automatique dans ${left} s`; };
    upd(); box.hidden = false;
    clearInterval(mapKeepTimer);
    const revert = async () => {
      clearInterval(mapKeepTimer); box.hidden = true;
      for (const c of r.changed) await api.invoke('set-display-mode', { device: c.device, w: c.prev.w, h: c.prev.h, hz: c.prev.hz });
      toast(T('Mode précédent rétabli')); setTimeout(() => mapCheck(), 1500);
    };
    mapKeepTimer = setInterval(() => { left--; upd(); if (left <= 0) revert(); }, 1000);
    $('btnKeepMode').onclick = () => { clearInterval(mapKeepTimer); box.hidden = true; toast(T('Réglage conservé')); setTimeout(() => mapCheck(), 800); };
    $('btnRevertMode').onclick = revert;
  } else if (r && r.failed && r.failed.length) toast(L`Fréquence non disponible pour : ${r.failed.join(', ')}`);
  setTimeout(() => mapCheck(), 1500);
});

// Le mode Mapping se choisit dans les paramètres ; le bouton « Mapping » n'apparaît que dans ce mode
let mapWasOn = false;
window.mapEditorRefresh = () => {
  document.body.classList.toggle('mapping', isMapping());
  if (!isMapping() && !$('mapModal').hidden) mapClose();
  if (isMapping() && !mapWasOn) setTimeout(() => mapCheck(true), 1500);   // à l'ouverture du mode mapping
  mapWasOn = isMapping();
};
