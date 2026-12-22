'use strict';
/* ======================================================================
   Point Vidéo Bêta — moteur de mapping
   Tout est d'abord composé sur une seule image virtuelle (la « composition »),
   décodée une seule fois. Chaque sortie (projecteur) en découpe une zone, la tourne,
   la retourne, la déforme (grille à points), applique ses fondus (soft edge) et ses masques.
   Une seule fenêtre couvre tous les projecteurs : une seule horloge, aucun décalage entre eux.
   ====================================================================== */
(function () {
  if (!window.MAPPING) return;

  const warpEl = document.getElementById('warp');
  const stageEl = document.getElementById('stage');
  const bgEl = document.getElementById('bg');
  const bgImg = document.getElementById('bgImg');
  const testEl = document.getElementById('test');

  let cfg = null;          // réglages de mapping (composition + sorties)
  let views = [];          // emplacement de chaque sortie dans la fenêtre (px CSS) : { id, x, y, w, h }
  let showIds = false;     // repère de chaque sortie (pendant les réglages)

  /* ---------- Toile de rendu ---------- */
  const canvas = document.createElement('canvas');
  canvas.id = 'mapCanvas';
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:10;background:#000';
  document.body.append(canvas);
  // La scène HTML reste là (lecture, fondus, mise en page) mais invisible : on la recopie dans la composition
  warpEl.style.opacity = '0';
  warpEl.style.zIndex = '0';
  warpEl.style.right = 'auto'; warpEl.style.bottom = 'auto';

  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false,
    preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) { console.error('Mapping : WebGL indisponible'); canvas.remove(); warpEl.style.opacity = ''; return; }   // au moins l'image non déformée
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  const compile = (vs, fs) => {
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u, pos: gl.getAttribLocation(p, 'pos'), tc: gl.getAttribLocation(p, 'tc') };
  };

  // 1. Calques -> composition (quad texturé avec opacité)
  const QUAD = compile(`
    attribute vec2 pos; attribute vec2 tc; uniform vec4 dst; uniform vec2 comp; varying vec2 v;
    void main() { vec2 p = (dst.xy + pos * dst.zw) / comp; gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0); v = tc; }`, `
    precision mediump float; uniform sampler2D img; uniform vec4 uvr; uniform float alpha; varying vec2 v;
    void main() { vec4 c = texture2D(img, uvr.xy + v * uvr.zw); gl_FragColor = vec4(c.rgb, c.a * alpha); }`);

  // 2. Composition -> sortie (maillage déformé, rotation, fondus, gamma, niveau du noir, masque)
  const OUT = compile(`
    attribute vec2 pos; attribute vec2 tc; uniform vec4 vp; uniform vec2 win; varying vec2 st;
    void main() { vec2 p = (vp.xy + pos * vp.zw) / win; gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0); st = tc; }`, `
    precision highp float;
    uniform sampler2D comp; uniform sampler2D mask; uniform float hasMask;
    uniform vec4 src; uniform vec2 csize; uniform int rot; uniform vec2 flip;
    uniform vec4 vpgl; uniform vec4 edge; uniform float curve; uniform float gamma; uniform float black; uniform float ids; uniform vec3 idc;
    varying vec2 st;
    float ramp(float x, float w) {
      if (w <= 0.0) return 1.0;
      float t = clamp(x / w, 0.0, 1.0);
      return t < 0.5 ? 0.5 * pow(2.0 * t, curve) : 1.0 - 0.5 * pow(2.0 * (1.0 - t), curve);
    }
    float zone(float x, float w) { return w <= 0.0 ? 1.0 : step(w, x); }
    void main() {
      vec2 c = st;                                   // position dans l'image de la sortie, avant rotation
      if (rot == 1) c = vec2(st.y, 1.0 - st.x);
      else if (rot == 2) c = vec2(1.0 - st.x, 1.0 - st.y);
      else if (rot == 3) c = vec2(1.0 - st.y, st.x);
      if (flip.x > 0.5) c.x = 1.0 - c.x;
      if (flip.y > 0.5) c.y = 1.0 - c.y;
      vec2 px = c * src.zw;                          // en pixels de la zone découpée
      vec2 uv = (src.xy + px) / csize;
      vec3 col = texture2D(comp, vec2(uv.x, 1.0 - uv.y)).rgb;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) col = vec3(0.0);
      float b = ramp(px.x, edge.x) * ramp(src.z - px.x, edge.y) * ramp(px.y, edge.z) * ramp(src.w - px.y, edge.w);
      float inside = zone(px.x, edge.x) * zone(src.z - px.x, edge.y) * zone(px.y, edge.z) * zone(src.w - px.y, edge.w);
      vec3 lin = pow(col, vec3(gamma)) * b;          // le fondu se fait en lumière (linéaire), pas en valeur
      vec3 o = pow(lin, vec3(1.0 / gamma));
      o = o + black * inside * (1.0 - o);            // relève le noir hors recouvrement pour égaliser
      if (ids > 0.5) {
        float bd = min(min(st.x, 1.0 - st.x), min(st.y, 1.0 - st.y));
        if (bd < 0.006) o = idc;
      }
      if (hasMask > 0.5) { vec2 mq = (gl_FragCoord.xy - vpgl.xy) / vpgl.zw; o *= 1.0 - texture2D(mask, vec2(mq.x, 1.0 - mq.y)).r; }
      gl_FragColor = vec4(o, 1.0);
    }`);

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1]), gl.STATIC_DRAW);

  const newTex = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  /* ---------- Composition (image virtuelle) ---------- */
  let fbo = null, fboTex = null, cw = 0, ch = 0;
  function ensureComp() {
    const w = Math.max(16, Math.min(maxTex, Math.round(cfg.comp.w))), h = Math.max(16, Math.min(maxTex, Math.round(cfg.comp.h)));
    if (w === cw && h === ch && fbo) return;
    cw = w; ch = h;
    if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteTexture(fboTex); }
    fboTex = newTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // La scène HTML prend la taille de la composition : la mise en page des cues (adapter, remplir, recadrage) s'y fait telle quelle
    const dpr = window.devicePixelRatio || 1;
    warpEl.style.width = (w / dpr) + 'px'; warpEl.style.height = (h / dpr) + 'px';
    window.dispatchEvent(new Event('resize'));
    testCanvas = null;
  }

  /* ---------- Textures des médias ---------- */
  const texOf = new WeakMap();   // élément -> { tex, w, h, seen }
  const live = new Set();
  let frameNo = 0;
  function sourceTex(el) {
    let t = texOf.get(el);
    if (!t) { t = { tex: newTex(), w: 0, h: 0, fresh: true }; texOf.set(el, t); live.add(el);
      if (el.tagName === 'VIDEO' && el.requestVideoFrameCallback) {
        const cb = () => { t.fresh = true; if (texOf.get(el)) el.requestVideoFrameCallback(cb); };
        el.requestVideoFrameCallback(cb);
      } }
    t.seen = frameNo;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    const tag = el.tagName;
    try {
      if (tag === 'VIDEO') {
        // nouvelle image : signalée par la vidéo, ou repérée au temps de lecture (la vidéo est invisible, le signal peut manquer)
        if (el.readyState >= 2 && (t.fresh || el.currentTime !== t.ct || !t.w)) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
          t.fresh = false; t.ct = el.currentTime; t.w = el.videoWidth; t.h = el.videoHeight;
        }
      } else if (tag === 'IMG') {
        if (t.fresh && el.complete && el.naturalWidth) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); t.fresh = false; t.w = el.naturalWidth; t.h = el.naturalHeight; }
      } else if (tag === 'CANVAS') {
        if (el.width && el.height) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); t.w = el.width; t.h = el.height; }
      }
    } catch { /* image pas encore prête */ }
    return t.w ? t : null;
  }
  function sweepTextures() {
    for (const el of live) {
      const t = texOf.get(el);
      if (!t) { live.delete(el); continue; }
      if (frameNo - t.seen > 90 || !el.isConnected) { gl.deleteTexture(t.tex); texOf.delete(el); live.delete(el); }
    }
  }

  // Compte à rebours : le texte est dessiné dans une image à la taille de la composition
  const cdCanvas = document.createElement('canvas'); let cdKey = '';
  function countdownSource(el) {
    const label = (el.querySelector('.cdl') || {}).textContent || '', time = (el.querySelector('.cdt') || {}).textContent || '';
    const size = /size-s/.test(el.className) ? 's' : /size-l/.test(el.className) ? 'l' : 'm';
    const key = `${cw}x${ch}|${label}|${time}|${size}`;
    if (key !== cdKey) {
      cdKey = key;
      cdCanvas.width = cw; cdCanvas.height = ch;
      const g = cdCanvas.getContext('2d');
      g.clearRect(0, 0, cw, ch);
      const k = { s: [0.045, 0.15], m: [0.07, 0.26], l: [0.09, 0.38] }[size];
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = ch * 0.024; g.shadowOffsetY = ch * 0.004;
      const tH = ch * k[1], lH = ch * k[0];
      const total = (label ? lH * 1.1 + ch * 0.01 : 0) + tH * 0.95;
      let y = ch / 2 - total / 2;
      if (label) { g.font = `600 ${lH}px "Barlow Condensed", sans-serif`; g.fillText(label, cw / 2, y + lH * 0.55, cw * 0.9); y += lH * 1.1 + ch * 0.01; }
      g.font = `700 ${tH}px "Barlow Condensed", sans-serif`; g.fillText(time, cw / 2, y + tH * 0.5);
      const t = texOf.get(cdCanvas); if (t) t.fresh = true;
    }
    return cdCanvas;
  }

  // Mire de mapping : grille sur toute la composition, repère et nom de chaque sortie, zones de fondu
  let testCanvas = null;
  const OUT_COLORS = ['#ff4d4d', '#3dd17a', '#4c8dff', '#ffc43d'];
  function testSource() {
    if (testCanvas) return testCanvas;
    testCanvas = document.createElement('canvas');
    testCanvas.width = cw; testCanvas.height = ch;
    const g = testCanvas.getContext('2d');
    g.fillStyle = '#101418'; g.fillRect(0, 0, cw, ch);
    const step = Math.max(20, Math.round(ch / 16));
    g.lineWidth = Math.max(1, ch / 900); g.strokeStyle = 'rgba(255,255,255,.55)';
    g.beginPath();
    for (let x = 0; x <= cw; x += step) { g.moveTo(x + .5, 0); g.lineTo(x + .5, ch); }
    for (let y = 0; y <= ch; y += step) { g.moveTo(0, y + .5); g.lineTo(cw, y + .5); }
    g.stroke();
    g.lineWidth = Math.max(2, ch / 300); g.strokeStyle = '#fff';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(cw, ch); g.moveTo(cw, 0); g.lineTo(0, ch); g.stroke();
    (cfg.outputs || []).forEach((o, i) => {
      const s = o.src, col = OUT_COLORS[i % 4];
      g.strokeStyle = col; g.lineWidth = Math.max(3, ch / 200);
      g.strokeRect(s.x + g.lineWidth / 2, s.y + g.lineWidth / 2, s.w - g.lineWidth, s.h - g.lineWidth);
      g.beginPath(); g.arc(s.x + s.w / 2, s.y + s.h / 2, Math.min(s.w, s.h) * 0.42, 0, Math.PI * 2); g.stroke();
      g.fillStyle = col; g.font = `700 ${Math.round(s.h * 0.09)}px "Barlow Condensed", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(o.name || `Sortie ${i + 1}`, s.x + s.w / 2, s.y + s.h / 2);
    });
    g.fillStyle = '#fff'; g.font = `600 ${Math.round(ch * 0.03)}px "Segoe UI", sans-serif`; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(`Composition ${cw} × ${ch}`, step * 0.3, step * 0.3);
    return testCanvas;
  }

  /* ---------- Masques (polygones noirs, en coordonnées de la sortie) ---------- */
  const maskTex = new Map();
  function buildMask(o) {
    const old = maskTex.get(o.id); if (old) { gl.deleteTexture(old); maskTex.delete(o.id); }
    const polys = (o.masks || []).filter(p => Array.isArray(p) && p.length >= 3);
    if (!polys.length) return;
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = '#fff';
    for (const p of polys) { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, x * 1024, y * 1024)); g.closePath(); g.fill(); }
    const t = newTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    maskTex.set(o.id, t);
  }

  /* ---------- Maillage déformé de chaque sortie ---------- */
  // Les 4 coins de la grille donnent une perspective (comme un trapèze) ; les points intérieurs ajoutent
  // des corrections locales lissées (courbes), pour épouser une surface bombée ou irrégulière.
  const SUB = 40;
  const meshes = new Map();
  function buildMesh(o) {
    const f = MapMath.warpFn(o.grid || {});
    const n = SUB + 1, data = new Float32Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const s = i / SUB, t = j / SUB, p = f(s, t), k = (j * n + i) * 4;
      data[k] = p[0]; data[k + 1] = p[1]; data[k + 2] = s; data[k + 3] = t;
    }
    const idx = new Uint16Array(SUB * SUB * 6); let q = 0;
    for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.set([a, b, c, b, d, c], q); q += 6;
    }
    let m = meshes.get(o.id);
    if (!m) { m = { vb: gl.createBuffer(), ib: gl.createBuffer() }; meshes.set(o.id, m); }
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    m.count = idx.length;
  }

  /* ---------- Rendu ---------- */
  let blackT = null;
  function blackTex() {
    if (!blackT) {
      blackT = newTex();
      gl.bindTexture(gl.TEXTURE_2D, blackT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    }
    return blackT;
  }
  function drawQuad(tex, dst, uvr, alpha) {
    gl.useProgram(QUAD.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(QUAD.pos); gl.vertexAttribPointer(QUAD.pos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(QUAD.tc); gl.vertexAttribPointer(QUAD.tc, 2, gl.FLOAT, false, 16, 8);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(QUAD.u.img, 0);
    // la composition est dessinée « à l'endroit » : y vers le bas, retourné au moment de la lecture
    gl.uniform4f(QUAD.u.dst, dst[0], dst[1], dst[2], dst[3]);
    gl.uniform2f(QUAD.u.comp, cw, ch);
    gl.uniform4f(QUAD.u.uvr, uvr[0], uvr[1], uvr[2], uvr[3]);
    gl.uniform1f(QUAD.u.alpha, alpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function composeScene() {
    const dpr = window.devicePixelRatio || 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (testEl.classList.contains('on')) {
      const t = sourceTex(testSource());
      if (t) { const tt = texOf.get(testCanvas); tt.fresh = false; drawQuad(t.tex, [0, 0, cw, ch], [0, 0, 1, 1], 1); }
      return;
    }
    // Image de fond (ajustée sans déformation)
    const bgA = parseFloat(getComputedStyle(bgEl).opacity) || 0;
    if (bgA > 0.002 && bgImg.naturalWidth) {
      const t = sourceTex(bgImg);
      if (t) {
        const k = Math.min(cw / t.w, ch / t.h), w = t.w * k, h = t.h * k;
        drawQuad(t.tex, [(cw - w) / 2, (ch - h) / 2, w, h], [0, 0, 1, 1], bgA);
      }
    }
    // Calques du show, dans l'ordre d'empilement
    const order = [...stageEl.children].sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0));
    for (const layerEl of order) {
      const a = parseFloat(getComputedStyle(layerEl).opacity) || 0;
      if (a < 0.002) continue;
      const media = layerEl.querySelector('.media');
      if (!media || media.tagName === 'AUDIO') continue;
      if (media.classList.contains('countdown')) {
        const src = countdownSource(media), t = sourceTex(src);
        if (t) drawQuad(t.tex, [0, 0, cw, ch], [0, 0, 1, 1], a);
        continue;
      }
      const t = sourceTex(media);
      if (!t) continue;
      const s = media.style;
      const x = (parseFloat(s.left) || 0) * dpr, y = (parseFloat(s.top) || 0) * dpr;
      const w = (parseFloat(s.width) || stageEl.clientWidth) * dpr, h = (parseFloat(s.height) || stageEl.clientHeight) * dpr;
      // recadrage du cue (clip-path inset en %)
      const m = /inset\(([\d.]+)% ([\d.]+)% ([\d.]+)% ([\d.]+)%\)/.exec(s.clipPath || '');
      const [ct, cr2, cb, cl] = m ? m.slice(1).map(v => +v / 100) : [0, 0, 0, 0];
      const mx = x + w * cl, my = y + h * ct, mw = w * (1 - cl - cr2), mh = h * (1 - ct - cb);
      // Bandes noires autour d'un média opaque : le fond et le cue précédent ne doivent pas apparaître sur les côtés
      if (/^(#000|black|rgb\(0, 0, 0\))/.test(layerEl.style.background)) {
        const bar = (bx, by, bw, bh) => { if (bw > 0.5 && bh > 0.5) drawQuad(blackTex(), [bx, by, bw, bh], [0, 0, 1, 1], a); };
        const x0 = Math.max(0, mx), x1 = Math.min(cw, mx + mw);
        bar(0, 0, mx, ch); bar(mx + mw, 0, cw - mx - mw, ch);
        bar(x0, 0, x1 - x0, my); bar(x0, my + mh, x1 - x0, ch - my - mh);
      }
      drawQuad(t.tex, [mx, my, mw, mh], [cl, ct, 1 - cl - cr2, 1 - ct - cb], a);
    }
  }

  function renderOutputs() {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(OUT.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboTex); gl.uniform1i(OUT.u.comp, 0);
    gl.uniform2f(OUT.u.win, W, H);
    gl.uniform2f(OUT.u.csize, cw, ch);
    (cfg.outputs || []).forEach((o, i) => {
      const v = views.find(x => x.id === o.id);
      if (!v) return;
      const m = meshes.get(o.id); if (!m) return;
      gl.uniform4f(OUT.u.vp, v.x * dpr, v.y * dpr, v.w * dpr, v.h * dpr);
      gl.uniform4f(OUT.u.vpgl, v.x * dpr, H - (v.y + v.h) * dpr, v.w * dpr, v.h * dpr);
      gl.uniform4f(OUT.u.src, o.src.x, o.src.y, o.src.w, o.src.h);
      gl.uniform1i(OUT.u.rot, ((o.rot || 0) / 90) & 3);
      gl.uniform2f(OUT.u.flip, o.flipH ? 1 : 0, o.flipV ? 1 : 0);
      const b = o.blend || {};
      gl.uniform4f(OUT.u.edge, +b.l || 0, +b.r || 0, +b.t || 0, +b.b || 0);
      gl.uniform1f(OUT.u.curve, Math.max(0.5, +o.curve || 2));
      gl.uniform1f(OUT.u.gamma, Math.max(1, +o.gamma || 2.2));
      gl.uniform1f(OUT.u.black, Math.max(0, Math.min(0.3, +o.black || 0)));
      gl.uniform1f(OUT.u.ids, showIds ? 1 : 0);
      const c = OUT_COLORS[i % 4];
      gl.uniform3f(OUT.u.idc, parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
      const mt = maskTex.get(o.id);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mt || null); gl.uniform1i(OUT.u.mask, 1);
      gl.uniform1f(OUT.u.hasMask, mt ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb);
      gl.enableVertexAttribArray(OUT.pos); gl.vertexAttribPointer(OUT.pos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(OUT.tc); gl.vertexAttribPointer(OUT.tc, 2, gl.FLOAT, false, 16, 8);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    });
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!cfg || !fbo) return;
    frameNo++;
    try { composeScene(); renderOutputs(); } catch (e) { if (frameNo % 300 === 1) console.error('Mapping', e); }
    if (frameNo % 60 === 0) sweepTextures();
  }
  requestAnimationFrame(loop);

  /* ---------- Commandes de la régie ---------- */
  window.mappingCommand = m => {
    if (m.type === 'mapping') {
      cfg = m.cfg;
      ensureComp();
      testCanvas = null;
      for (const o of cfg.outputs || []) { buildMesh(o); buildMask(o); }
      for (const id of [...meshes.keys()]) if (!(cfg.outputs || []).some(o => o.id === id)) meshes.delete(id);
    } else if (m.type === 'mapviews') {
      views = m.views || [];
    } else if (m.type === 'mapids') {
      showIds = !!m.on;
    }
  };
  window.__mapStats = () => ({ comp: [cw, ch], views, outputs: (cfg && cfg.outputs || []).length, textures: live.size, frame: frameNo });
})();
