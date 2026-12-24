"use strict";

// Unfolds a convex 4D shape: its 3D cells are cut apart except for some shared
// faces, which become hinges, and opened until all of them lie in one 3D space.

const dot4 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3];
const minus4 = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2], p[3] - q[3]];
const unit4 = (p) => { const n = Math.hypot(...p) || 1; return p.map((x) => x / n); };
const middleOf = (list) => [0, 1, 2, 3].map((k) => list.reduce((t, p) => t + p[k], 0) / list.length);

// A movement is a 4 by 4 matrix by rows and a shift. This one turns from
// direction p towards direction q (both of length 1) and keeps `fixed` in place.
function turning(p, q, angle, fixed) {
  const c = dot4(p, q), side = unit4(q.map((x, k) => x - p[k] * c));
  const a = Math.cos(angle) - 1, b = Math.sin(angle);
  const m = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) =>
    (i === j ? 1 : 0) + a * (p[i] * p[j] + side[i] * side[j]) + b * (side[i] * p[j] - p[i] * side[j])));
  return { m, s: fixed.map((x, i) => x - dot4(m[i], fixed)) };
}
const move = ({ m, s }, p) => [dot4(m[0], p) + s[0], dot4(m[1], p) + s[1], dot4(m[2], p) + s[2], dot4(m[3], p) + s[3]];
function after(first, then) {   // both movements in one
  const m = then.m.map((row) => [0, 1, 2, 3].map((j) => row[0] * first.m[0][j] + row[1] * first.m[1][j] + row[2] * first.m[2][j] + row[3] * first.m[3][j]));
  return { m, s: move(then, first.s) };
}

// Whether two convex 3D pieces go into each other. Looks for a direction in which
// they are apart: across a face of either, or across an edge of both.
function overlap(p, q) {
  const apart = (n) => {
    const size = Math.hypot(n[0], n[1], n[2]);
    if (size < 1e-9) return false;
    let pLow = Infinity, pHigh = -Infinity, qLow = Infinity, qHigh = -Infinity;
    for (const v of p.points) { const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; if (d < pLow) pLow = d; if (d > pHigh) pHigh = d; }
    for (const v of q.points) { const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; if (d < qLow) qLow = d; if (d > qHigh) qHigh = d; }
    return Math.min(pHigh - qLow, qHigh - pLow) < 1e-4 * size;
  };
  if (p.across.some(apart) || q.across.some(apart)) return false;
  for (const a of p.along) for (const b of q.along) {
    if (apart([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])) return false;
  }
  return true;
}

// cells: lists of faces, as findCells gives them. Returns { edges, faces, cells,
// place }, where place(open) gives the points, open from 0 (closed) to 1 (flat).
function makeNet(vertices, cells) {
  const centre = middleOf(vertices);
  const own = cells.map((faces) => [...new Set(faces.flat())]);
  const middle = own.map((ids) => middleOf(ids.map((i) => vertices[i])));

  // The direction out of the shape, straight through each cell.
  const normal = own.map((ids) => {
    const base = [];
    for (const i of ids) {
      let d = minus4(vertices[i], vertices[ids[0]]);
      for (const b of base) { const t = dot4(d, b); d = d.map((x, k) => x - b[k] * t); }
      if (base.length < 3 && Math.hypot(...d) > 1e-4) base.push(unit4(d));
    }
    let n = minus4(middle[own.indexOf(ids)], centre);
    for (const b of base) { const t = dot4(n, b); n = n.map((x, k) => x - b[k] * t); }
    return unit4(n);
  });

  const byFace = new Map(), beside = cells.map(() => []);
  cells.forEach((faces, c) => faces.forEach((face) => {
    const key = [...face].sort((a, b) => a - b).join();
    if (!byFace.has(key)) return byFace.set(key, c);
    const other = byFace.get(key);
    beside[c].push({ cell: other, face });
    beside[other].push({ cell: c, face });
  }));

  // Start with the cell that already faces w, and turn it there completely.
  const w = [0, 0, 0, -1];
  let root = 0;
  normal.forEach((n, c) => { if (dot4(n, w) > dot4(normal[root], w) + 1e-6) root = c; });
  const upright = (open) => {
    const c = dot4(normal[root], w);
    return c > 1 - 1e-9 ? { m: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], s: [0, 0, 0, 0] }
      : turning(normal[root], w, open * Math.acos(c), centre);
  };
  const hinge = (cell, parent, face, open) =>
    turning(normal[cell], normal[parent], open * Math.acos(Math.min(1, Math.max(-1, dot4(normal[cell], normal[parent])))), vertices[face[0]]);

  // What a cell looks like when it is flat.
  const piece = (c, moved) => {
    const at = new Map(own[c].map((i) => [i, move(moved, vertices[i])]));
    const along = [], across = [];
    const add = (list, v) => {
      const n = Math.hypot(v[0], v[1], v[2]), u = v.map((x) => x / n);
      if (!list.some((o) => Math.abs(o[0] * u[0] + o[1] * u[1] + o[2] * u[2]) > 1 - 1e-6)) list.push(u);
    };
    for (const face of cells[c]) {
      const [p, q, r] = face.map((i) => at.get(i)), a = minus4(q, p), b = minus4(r, p);
      add(across, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
      face.forEach((i, k) => add(along, minus4(at.get(face[(k + 1) % face.length]), at.get(i)).slice(0, 3)));
    }
    const points = [...at.values()], m = middleOf(points);
    return { points, along, across, m, r: Math.max(...points.map((p) => Math.hypot(...minus4(p, m)))) };
  };

  // Attach the cells one by one, each where it does not run into another.
  const flat = new Map([[root, upright(1)]]), order = [{ cell: root }];
  const pieces = [piece(root, flat.get(root))];
  let choices = [];
  const offer = (parent) => {
    for (const { cell, face } of beside[parent]) {
      if (flat.has(cell)) continue;
      const moved = after(hinge(cell, parent, face, 1), flat.get(parent)), at = move(moved, middle[cell]);
      const out = Math.hypot(...minus4(at, pieces[0].m));
      const angle = Math.acos(Math.min(1, Math.max(-1, dot4(normal[cell], normal[root]))));
      // From the first cell outwards. Lower places win ties, which makes the
      // tesseract a cross with a long foot.
      choices.push({ cell, parent, face, moved, score: angle + out * 0.01 + at[1] * 1e-4 });
    }
  };
  offer(root);
  while (choices.length) {
    let best = 0;
    choices.forEach((c, i) => { if (c.score < choices[best].score) best = i; });
    const choice = choices[best];
    choices[best] = choices[choices.length - 1];
    choices.pop();
    if (flat.has(choice.cell)) continue;
    const next = piece(choice.cell, choice.moved);
    if (pieces.some((p) => Math.hypot(...minus4(p.m, next.m)) < p.r + next.r && overlap(p, next))) continue;
    flat.set(choice.cell, choice.moved);
    pieces.push(next);
    order.push({ cell: choice.cell, parent: choice.parent, face: choice.face });
    offer(choice.parent);
    offer(choice.cell);
    choices = choices.filter((c) => !flat.has(c.cell));
  }

  // The pieces share their points only at the hinges.
  const points = [], edges = [], faces = [], netCells = [], ids = new Map();
  const drawn = new Set();
  const once = (loop, list) => {
    const key = [...loop].sort((a, b) => a - b).join();
    if (!drawn.has(key)) list.push(loop);
    drawn.add(key);
  };
  for (const { cell, parent, face } of order) {
    const mine = new Map(face ? face.map((i) => [i, ids.get(parent).get(i)]) : []);
    for (const i of own[cell]) if (!mine.has(i)) mine.set(i, points.push({ cell, from: vertices[i] }) - 1);
    ids.set(cell, mine);
    const loops = cells[cell].map((f) => f.map((i) => mine.get(i)));
    for (const loop of loops) {
      once(loop, faces);
      loop.forEach((a, k) => once([a, loop[(k + 1) % loop.length]], edges));
    }
    netCells.push(loops);
  }
  const place = (open) => {
    const moved = new Map();
    for (const { cell, parent, face } of order) {
      moved.set(cell, face ? after(hinge(cell, parent, face, open), moved.get(parent)) : upright(open));
    }
    return points.map((p) => move(moved.get(p.cell), p.from));
  };
  return { edges, faces, cells: netCells, place };
}
