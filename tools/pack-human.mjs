// Makes human-data.js from the MakeHuman base mesh:
//   node tools/pack-human.mjs path/to/base.obj
// Only needed to change the figure. It keeps the skin that can be seen from
// outside, measures how thick the body is under every point, and makes a coarser
// copy for the slices.
import fs from "node:fs";

const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p) => { const n = Math.hypot(...p) || 1; return p.map((x) => x / n); };

let points = [], quads = [], group = "";
for (const line of fs.readFileSync(process.argv[2], "utf8").split("\n")) {
  const p = line.trim().split(/\s+/);
  if (p[0] === "v") points.push(p.slice(1, 4).map(Number));
  else if (p[0] === "g") group = p[1];
  else if (p[0] === "f" && ["body", "helper-l-eye", "helper-r-eye"].includes(group)) quads.push(p.slice(1, 5).map((x) => parseInt(x) - 1));
}
const triangles = (list) => list.flatMap((f) => f.slice(2).map((v, i) => [f[0], f[i + 1], v]));

// Leave out what is hidden inside, such as the mouth. Looks from many sides.
const seen = new Uint8Array(points.length), SIZE = 700, VIEWS = 90;
for (let n = 0; n < VIEWS; n++) {
  const y = 1 - 2 * (n + 0.5) / VIEWS, a = n * 2.39996, r = Math.sqrt(1 - y * y);
  const to = [r * Math.cos(a), y, r * Math.sin(a)], u = unit(cross(Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0], to)), v = cross(to, u);
  const at = points.map((p) => [dot(p, u) * 34 + SIZE / 2, dot(p, v) * 34 + SIZE / 2, dot(p, to)]);
  const depth = new Float32Array(SIZE * SIZE).fill(-1e9);
  for (const [i, j, k] of triangles(quads)) {
    const [p, q, s] = [at[i], at[j], at[k]], area = (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let Y = Math.ceil(Math.min(p[1], q[1], s[1])); Y <= Math.max(p[1], q[1], s[1]); Y++) for (let X = Math.ceil(Math.min(p[0], q[0], s[0])); X <= Math.max(p[0], q[0], s[0]); X++) {
      const b = ((X - p[0]) * (s[1] - p[1]) - (Y - p[1]) * (s[0] - p[0])) / area, c = ((q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0])) / area;
      if (b < 0 || c < 0 || b + c > 1 || X < 0 || Y < 0 || X >= SIZE || Y >= SIZE) continue;
      depth[Y * SIZE + X] = Math.max(depth[Y * SIZE + X], p[2] + (q[2] - p[2]) * b + (s[2] - p[2]) * c);
    }
  }
  for (const f of quads) for (const i of f) if (at[i][2] > depth[Math.round(at[i][1]) * SIZE + Math.round(at[i][0])] - 0.04) seen[i]++;
}
quads = quads.filter((f) => f.some((i) => seen[i] > 4));
const used = [...new Set(quads.flat())], place = new Map(used.map((old, i) => [old, i]));
points = used.map((i) => points[i]);
quads = quads.map((f) => f.map((i) => place.get(i)));

function normalsOf(points, faces) {
  const out = points.map(() => [0, 0, 0]);
  for (const [a, b, c] of triangles(faces)) {
    const n = cross(minus(points[b], points[a]), minus(points[c], points[a]));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) out[i][k] += n[k];
  }
  return out.map(unit);
}

// The radius of the largest ball inside the body that touches the skin here.
const normals = normalsOf(points, quads);
function radiusAt(p, n) {
  let best = 1.6;
  for (let j = 0; j < points.length; j++) {
    const d = minus(p, points[j]), inward = dot(d, n), far = dot(d, d);
    // Skip near neighbours, whose angles are mostly noise.
    if (inward > 0.25 * Math.sqrt(far) && far > 0.0004) best = Math.min(best, far / (2 * inward));
  }
  return best;
}
const near = points.map(() => new Set());
for (const f of quads) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); });
let radii = points.map((p, i) => radiusAt(p, normals[i]));
for (let pass = 0; pass < 12; pass++) radii = radii.map((r, i) => (r + [...near[i]].reduce((t, j) => t + radii[j], 0) / near[i].size) / 2);

// Coarser copy: keep joining the two ends of the edge that changes the shape least.
function simplify(points, faces, target) {
  points = points.map((p) => [...p]);
  faces = triangles(faces);
  const from = points.map((_, i) => [i]);
  while (faces.length > target) {
    const Q = points.map(() => new Float64Array(10)), around = points.map(() => []), sides = new Map();
    faces.forEach((f, n) => {
      const c = cross(minus(points[f[1]], points[f[0]]), minus(points[f[2]], points[f[0]])), size = Math.hypot(...c) || 1e-12;
      const [x, y, z] = c.map((v) => v / size), w = -dot([x, y, z], points[f[0]]);
      const q = [x * x, x * y, x * z, x * w, y * y, y * z, y * w, z * z, z * w, w * w];
      f.forEach((i, k) => {
        around[i].push(n);
        for (let m = 0; m < 10; m++) Q[i][m] += q[m] * size;
        const j = f[(k + 1) % 3], key = Math.min(i, j) * 1e6 + Math.max(i, j);
        sides.set(key, (sides.get(key) || 0) + 1);
      });
    });
    const rim = new Set();
    for (const [key, n] of sides) if (n !== 2) { rim.add(Math.floor(key / 1e6)); rim.add(key % 1e6); }
    const choices = [...sides.keys()].map((key) => {
      const i = Math.floor(key / 1e6), j = key % 1e6, q = Q[i].map((v, m) => v + Q[j][m]);
      const cost = ([x, y, z]) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
      const options = rim.has(i) || rim.has(j) ? [] : [points[i], points[j], points[i].map((x, k) => (x + points[j][k]) / 2)];
      const best = options.map((p) => [cost(p) + 1e-4 * dot(minus(points[i], points[j]), minus(points[i], points[j])), p]).sort((a, b) => a[0] - b[0])[0];
      return best && [best[0], i, j, best[1]];
    }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    const busy = new Uint8Array(points.length), gone = new Uint8Array(faces.length), into = points.map((_, i) => i);
    let left = faces.length, done = 0;
    for (const [, i, j, p] of choices.slice(0, Math.ceil(choices.length / 4))) {
      if (left <= target) break;
      const ring = (v) => new Set(around[v].flatMap((n) => faces[n]));
      const a = ring(i), b = ring(j), shared = [...a].filter((v) => b.has(v));
      if (shared.length !== 4 || [...a, ...b].some((v) => busy[v])) continue;
      const flips = [...new Set([...around[i], ...around[j]])].some((n) => {
        const f = faces[n];
        if (f.includes(i) && f.includes(j)) return false;
        const before = f.map((v) => points[v]), after = f.map((v) => (v === i || v === j ? p : points[v]));
        const [x, y] = [before, after].map(([s, t, u]) => unit(cross(minus(t, s), minus(u, s))));
        return dot(x, y) < 0.3;
      });
      if (flips) continue;
      for (const v of [...a, ...b]) busy[v] = 1;
      points[i] = p;
      into[j] = i;
      left -= 2;
      done++;
    }
    if (!done) break;
    faces = faces.map((f) => f.map((v) => into[v])).filter((f) => new Set(f).size === 3);
  }
  const used = [...new Set(faces.flat())], place = new Map(used.map((old, i) => [old, i]));
  return { points: used.map((i) => points[i]), faces: faces.map((f) => f.map((i) => place.get(i))) };
}
const coarse = simplify(points, quads, 5000);
// Its thickness is that of the nearest point of the fine skin.
const coarseRadii = coarse.points.map((p) => {
  let best = 0, distance = Infinity;
  points.forEach((q, i) => { const d = minus(p, q), far = dot(d, d); if (far < distance) { distance = far; best = i; } });
  return radii[best];
});

const scale = Math.floor(32000 / Math.max(...points.flat().map(Math.abs)));
const text = (Type, list) => Buffer.from(new Type(list).buffer).toString("base64");
const whole = (list) => list.flat().map((x) => Math.round(x * scale));
fs.writeFileSync(new URL("../human-data.js", import.meta.url), `"use strict";

// The visible skin of the MakeHuman base mesh (hm08), public domain (CC0 1.0).
// Source: https://github.com/makehumancommunity/makehuman, makehuman/data/3dobjs/base.obj
// Made by tools/pack-human.mjs. All are 16-bit numbers. points: three each, to be
// divided by scale. radii: how thick the body is under each point, also to be
// divided. faces: indices, four each, or three each in the coarse copy for slices.
const HUMAN = {
  scale: ${scale},
  points: "${text(Int16Array, whole(points))}",
  radii: "${text(Uint16Array, whole(radii))}",
  faces: "${text(Uint16Array, quads.flat())}",
  coarse: {
    points: "${text(Int16Array, whole(coarse.points))}",
    radii: "${text(Uint16Array, whole(coarseRadii))}",
    faces: "${text(Uint16Array, coarse.faces.flat())}",
  },
};
`);
const sorted = [...radii].sort((a, b) => a - b);
console.log(`${points.length} points, ${quads.length} quads; coarse ${coarse.points.length} points, ${coarse.faces.length} triangles`);
console.log("thickness, thinnest to thickest:", [0, 0.1, 0.5, 0.9, 0.999].map((q) => sorted[Math.floor(q * sorted.length)].toFixed(3)).join(" "));
