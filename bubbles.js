"use strict";

// The bubble view: the object is blown up like a balloon until it lies on the
// 4D sphere around its centre, which is then projected to 3D from one of its own
// points (stereographic projection). Straight edges become parts of circles and
// flat faces parts of spheres. The shaders do both steps; this only cuts edges
// and faces into pieces small enough to bend.

const FINEST = 0.07;             // length of a piece, as an angle seen from the centre
const MOST_LINES = 8000;
const MOST_TRIANGLES = 70000;
const TOO_CENTRAL = 0.1;         // of the object's radius

// Takes and returns what the renderer's setShape needs. Null if the object goes
// through its centre, because the centre has no place on the sphere. fineness: 1
// for the best quality, less for fewer pieces.
function makeBubbles(shape, smooth, fineness = 1) {
  const finest = FINEST / fineness, mostLines = MOST_LINES * fineness, mostTriangles = MOST_TRIANGLES * fineness;
  const { points, edges, triangles, corners } = shape;
  let central = false;
  const check = (x, y, z, w) => { if (x * x + y * y + z * z + w * w < TOO_CENTRAL ** 2) central = true; };
  if (smooth) {   // already made of small pieces
    for (let p = 0; p < points.length; p += 4) check(points[p], points[p + 1], points[p + 2], points[p + 3]);
    return central ? null : shape;
  }

  const angle = (a, b) => {
    let dot = 0, aa = 0, bb = 0;
    for (let k = 0; k < 4; k++) {
      const x = points[a * 4 + k], y = points[b * 4 + k];
      dot += x * y;
      aa += x * x;
      bb += y * y;
    }
    return Math.acos(Math.min(1, Math.max(-1, dot / Math.sqrt(aa * bb || 1))));
  };
  const place = [], slopes = [];
  const add = (p, u, v) => {
    check(...p);
    place.push(p[0], p[1], p[2], p[3]);
    for (const s of [u, v]) for (let k = 0; k < 4; k++) slopes.push(s ? s[k] : 0);
    return place.length / 4 - 1;
  };
  const at = (i) => [0, 1, 2, 3].map((k) => points[i * 4 + k]);
  for (let i = 0; i < corners; i++) add(at(i));

  const lines = [];
  let total = 0;
  for (let i = 0; i < edges.length; i += 2) total += angle(edges[i], edges[i + 1]);
  const piece = Math.max(finest, total / mostLines);
  for (let i = 0; i < edges.length; i += 2) {
    const a = at(edges[i]), b = at(edges[i + 1]), n = Math.ceil(angle(edges[i], edges[i + 1]) / piece) || 1;
    for (let j = 0; j <= n; j++) {
      const index = add(a.map((x, k) => x + (b[k] - x) * j / n));
      if (j) lines.push(index - 1, index);
    }
  }

  // The same number of rows in every triangle, so that neighbours fit together.
  let widest = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.subarray(i, i + 3);
    widest = Math.max(widest, angle(a, b), angle(b, c), angle(c, a));
  }
  const rows = Math.max(1, Math.min(Math.ceil(widest / finest), Math.floor(Math.sqrt(mostTriangles * 3 / triangles.length))));
  const small = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(triangles[i + k]));
    const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
    const start = place.length / 4, row = (r) => start + r * (r + 1) / 2;
    for (let r = 0; r <= rows; r++) for (let s = 0; s <= r; s++) {
      add(a.map((x, k) => x + (u[k] * (r - s) + v[k] * s) / rows), u, v);
      if (r === rows) continue;
      small.push(row(r) + s, row(r + 1) + s, row(r + 1) + s + 1);
      if (s < r) small.push(row(r) + s, row(r + 1) + s + 1, row(r) + s + 1);
    }
  }
  if (central) return null;
  return {
    points: new Float32Array(place), slopes: new Float32Array(slopes), corners,
    edges: new Uint32Array(lines), triangles: new Uint32Array(small),
  };
}
