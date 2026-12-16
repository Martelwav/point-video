'use strict';
/* Calcul de la déformation par grille, partagé entre la fenêtre de mapping et l'éditeur.
   Les 4 coins donnent une perspective (homographie) ; les points intérieurs ajoutent des
   corrections locales, lissées par des courbes (Catmull-Rom). */
(function (root) {
  function homography(c) {
    // carré unité -> 4 coins (haut gauche, haut droit, bas droit, bas gauche)
    const [p0, p1, p2, p3] = c;
    const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0];
    const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
    let g = 0, h = 0;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) > 1e-12) { g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den; }
    const a = p1[0] - p0[0] + g * p1[0], b = p3[0] - p0[0] + h * p3[0], cc = p0[0];
    const d = p1[1] - p0[1] + g * p1[1], e = p3[1] - p0[1] + h * p3[1], f = p0[1];
    // Coins croisés ou quadrilatère retourné : la perspective n'a plus de sens (division par ~0, image qui part
    // à l'infini). On passe alors en interpolation simple entre les 4 coins, qui reste toujours affichable.
    let ok = true;
    for (let j = 0; j <= 4 && ok; j++) for (let i = 0; i <= 4; i++) if (!(g * i / 4 + h * j / 4 + 1 > 0.05)) { ok = false; break; }
    if (!ok || ![a, b, cc, d, e, f, g, h].every(Number.isFinite)) {
      return (s, t) => [
        (1 - s) * (1 - t) * p0[0] + s * (1 - t) * p1[0] + s * t * p2[0] + (1 - s) * t * p3[0],
        (1 - s) * (1 - t) * p0[1] + s * (1 - t) * p1[1] + s * t * p2[1] + (1 - s) * t * p3[1]];
    }
    return (s, t) => { const w = g * s + h * t + 1; return [(a * s + b * t + cc) / w, (d * s + e * t + f) / w]; };
  }
  const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  // Renvoie f(s, t) -> [x, y] (coordonnées normalisées dans l'écran de la sortie)
  function warpFn(grid) {
    const cols = Math.max(2, grid.cols | 0), rows = Math.max(2, grid.rows | 0);
    const pts = Array.isArray(grid.pts) && grid.pts.length === cols * rows ? grid.pts : null;
    const P = (i, j) => pts ? pts[j * cols + i] : [i / (cols - 1), j / (rows - 1)];
    const H = homography([P(0, 0), P(cols - 1, 0), P(cols - 1, rows - 1), P(0, rows - 1)]);
    const off = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const h = H(i / (cols - 1), j / (rows - 1)), p = P(i, j);
      off.push([p[0] - h[0], p[1] - h[1]]);
    }
    const O = (i, j, k) => off[Math.max(0, Math.min(rows - 1, j)) * cols + Math.max(0, Math.min(cols - 1, i))][k];
    const interp = (s, t, k) => {
      const fx = s * (cols - 1), fy = t * (rows - 1);
      const i = Math.min(cols - 2, Math.max(0, Math.floor(fx))), j = Math.min(rows - 2, Math.max(0, Math.floor(fy)));
      const u = fx - i, v = fy - j;
      const r = [];
      for (let m = -1; m <= 2; m++) r.push(cr(O(i - 1, j + m, k), O(i, j + m, k), O(i + 1, j + m, k), O(i + 2, j + m, k), u));
      return cr(r[0], r[1], r[2], r[3], v);
    };
    return (s, t) => { const h = H(s, t); return [h[0] + interp(s, t, 0), h[1] + interp(s, t, 1)]; };
  }
  // Change la densité de la grille en gardant la déformation actuelle
  function resample(grid, cols, rows) {
    const f = warpFn(grid), pts = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push(f(i / (cols - 1), j / (rows - 1)));
    return { cols, rows, pts };
  }
  const flatGrid = (cols, rows) => { const pts = []; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push([i / (cols - 1), j / (rows - 1)]); return { cols, rows, pts }; };
  root.MapMath = { homography, warpFn, resample, flatGrid };
})(typeof window !== 'undefined' ? window : globalThis);
