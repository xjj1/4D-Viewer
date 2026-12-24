// Each object is an array of [x, y, z, w] coordinates. Add your own to the list
// and it appears in the page. Any size works: objects are centred and scaled to fit.
//
// `edges` is optional: a list of [i, j] vertex index pairs. Without it, every
// pair of vertices at the shortest distance is joined, which is correct for all
// the regular shapes below.
//
// `faces` is optional too: a list of vertex index loops, such as [0, 1, 3, 2].
// Without it, triangles (or else flat four-sided loops) of edges are filled in.

//
// Curved shapes are arrays of coordinates as well, just long ones made by a
// formula. `smooth: true` draws them with thin lines and no dots on the points.
// `shape` is a function returning { vertices, edges, faces }, called the first
// time the object is selected, so that big shapes do not slow down the start.
//
// For the slice view, `cells` lists the 3D pieces of a solid shape, each as a list
// of its faces. Convex shapes do not need it. A curved solid has a `solid`
// function instead, returning a separate mesh of its 3D boundary: { vertices,
// normals, cells, lines }, or { ball: true }. Anything else is cut as a surface.

const S = 1 / Math.sqrt(5);

const { sin, cos, PI } = Math;

// Samples a curved surface point(u, v), with u and v running from 0 to 1.
// Lines are drawn along every `every`-th row and column of the samples.
// closeU / closeV join the end of that direction to its start; closeU: "flip"
// joins it with v reversed, the twist that makes one-sided surfaces.
// `slopes` holds the two directions along the surface at every point, eight
// numbers each, which the renderer uses for smooth shading.
function surface(point, { nu, nv, every, closeU, closeV }) {
  // A flipped join keeps its own last row: the points are the same as in the
  // first row, but the surface faces the other way there.
  const rows = closeU === true ? nu : nu + 1;
  const columns = closeV ? nv : nv + 1;
  const vertices = [], edges = [], faces = [], slopes = [];
  // Stay just inside open ends, where a direction can shrink to nothing.
  const inside = (t, closed) => (closed ? t : Math.min(0.998, Math.max(0.002, t)));
  const step = 1e-4;
  const slope = (a, b) => {
    const d = a.map((x, k) => b[k] - x), size = Math.hypot(...d) || 1;
    return d.map((x) => x / size);
  };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns; j++) {
      vertices.push(point(i / nu, j / nv));
      const u = inside(i / nu, closeU), v = inside(j / nv, closeV);
      slopes.push([
        ...slope(point(u - step, v), point(u + step, v)),
        ...slope(point(u, v - step), point(u, v + step)),
      ]);
    }
  }
  const at = (i, j) => (i % rows) * columns + (j % columns);
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      if (i < nu && j < nv) faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      if (i < nu && j % every === 0 && !(closeV && j === nv)) edges.push([at(i, j), at(i + 1, j)]);
      if (j < nv && i % every === 0 && !(closeU && i === nu)) edges.push([at(i, j), at(i, j + 1)]);
    }
  }
  return { vertices, edges, faces, slopes };
}

// A closed loop point(t), with t running from 0 to 1.
function loop(point, n) {
  return {
    vertices: Array.from({ length: n }, (_, i) => point(i / n)),
    edges: Array.from({ length: n }, (_, i) => [i, (i + 1) % n]),
    faces: [],
    slopes: Array.from({ length: n }, () => [0, 0, 0, 0, 0, 0, 0, 0]),
  };
}

function combine(parts) {
  const all = { vertices: [], edges: [], faces: [], slopes: [] };
  for (const p of parts) {
    const start = all.vertices.length;
    all.vertices.push(...p.vertices);
    all.slopes.push(...p.slopes);
    all.edges.push(...p.edges.map((e) => e.map((i) => i + start)));
    all.faces.push(...p.faces.map((f) => f.map((i) => i + start)));
  }
  return all;
}

// Every point at distance 1 from the centre, shown as five ordinary spheres
// (slices at fixed w) and three great circles running through both w poles.
function hypersphere() {
  const slices = [1, 2, 3, 4, 5].map((n) => {
    const r = sin(n * PI / 6), w = cos(n * PI / 6);
    return surface((u, v) => {
      const a = 2 * PI * u, b = PI * v;
      return [r * sin(b) * cos(a), r * cos(b), r * sin(b) * sin(a), w];
    }, { nu: 96, nv: 48, every: 12, closeU: true });
  });
  const circles = [0, 1, 2].map((axis) => loop((t) => {
    const p = [0, 0, 0, cos(2 * PI * t)];
    p[axis] = sin(2 * PI * t);
    return p;
  }, 240));
  return combine([...slices, ...circles]);
}

// ---------- Curved solids, for the slice view ----------

// Fills a curved 3D boundary point(u, v, t) with small boxes. `closed` tells
// which of the three directions join up with their start.
function boxes(point, normal, sizes, closed) {
  const [nu, nv, nt] = sizes, count = sizes.map((n, k) => (closed[k] ? n : n + 1));
  const vertices = [], normals = [], cells = [];
  for (let i = 0; i < count[0]; i++) for (let j = 0; j < count[1]; j++) for (let k = 0; k < count[2]; k++) {
    vertices.push(point(i / nu, j / nv, k / nt));
    normals.push(normal(i / nu, j / nv, k / nt));
  }
  const at = (i, j, k) => ((i % count[0]) * count[1] + (j % count[1])) * count[2] + (k % count[2]);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (let k = 0; k < nt; k++) {
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => at(i + (b & 1), j + (b >> 1 & 1), k + (b >> 2)));
    cells.push([[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].map((f) => f.map((n) => c[n])));
  }
  return { vertices, normals, cells, lines: [] };
}

function combineSolids(parts) {
  const all = { vertices: [], normals: [], cells: [], lines: [] };
  for (const p of parts) {
    const start = all.vertices.length, move = (loop) => loop.map((i) => i + start);
    for (const v of p.vertices) all.vertices.push(v);
    for (const v of p.normals) all.normals.push(v);
    for (const c of p.cells) all.cells.push(c.map(move));
    for (const l of p.lines) all.lines.push(move(l));
  }
  return all;
}

const onSphere = (u, v) => [sin(PI * v) * cos(2 * PI * u), cos(PI * v), sin(PI * v) * sin(2 * PI * u)];

function spherinderSolid() {
  const half = 0.8, ball = (w) => surface((u, v) => [...onSphere(u, v), w], { nu: 48, nv: 24, every: 24, closeU: true });
  const wall = boxes((u, v, t) => [...onSphere(u, v), half * (2 * t - 1)], (u, v) => [...onSphere(u, v), 0], [48, 24, 1], [true, false, false]);
  const lids = [-half, half].map(ball).map(({ vertices, faces }) =>
    ({ vertices, normals: vertices.map(() => [0, 0, 0, 0]), cells: [faces], lines: faces }));
  return combineSolids([wall, ...lids]);
}

function duocylinderSolid() {
  const n = 72, range = Array.from({ length: n }, (_, i) => i);
  const circle = (i) => [cos(2 * PI * i / n), sin(2 * PI * i / n)];
  const at = (i, j) => (i % n) * n + (j % n);
  const half = (place, lines) => {
    const vertices = [], normals = [];
    for (const i of range) for (const j of range) {
      vertices.push(place(circle(i), circle(j)));
      normals.push(place(circle(i), [0, 0]));
    }
    const side = (i, j) => [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    const disc = (i) => range.map((j) => at(i, j));
    return {
      vertices, normals,
      cells: range.map((i) => [disc(i), disc(i + 1), ...range.map((j) => side(i, j))]),
      lines: lines ? range.flatMap((i) => range.map((j) => side(i, j))) : [],
    };
  };
  return combineSolids([half((p, q) => [...p, ...q], true), half((p, q) => [...q, ...p], false)]);
}

// Two doughnut directions at once: a ring-shaped tube around a flat torus.
const tigerPoint = (u, v, t) => {
  const a = 2 * PI * u, b = 2 * PI * v, c = 2 * PI * t;
  const p = 1 + 0.45 * cos(c), q = 1 + 0.45 * sin(c);
  return [p * cos(a), p * sin(a), q * cos(b), q * sin(b)];
};
const tiger = () => combine([1, 3, 5, 7].map((n) => surface((u, v) => tigerPoint(u, v, n / 8),
  { nu: 80, nv: 80, every: 10, closeU: true, closeV: true })));
const tigerSolid = () => boxes(tigerPoint, (u, v, t) => {
  const a = 2 * PI * u, b = 2 * PI * v, c = 2 * PI * t;
  return [cos(c) * cos(a), cos(c) * sin(a), sin(c) * cos(b), sin(c) * sin(b)];
}, [40, 40, 16], [true, true, true]);

// All points as far from the centre in space as in time: the path of a flash of
// light, coming together in the past and spreading out in the future.
function lightCone() {
  const spheres = [-1, -2 / 3, -1 / 3, 1 / 3, 2 / 3, 1].map((w) => surface((u, v) =>
    [...onSphere(u, v).map((x) => x * Math.abs(w)), w], { nu: 64, nv: 32, every: 8, closeU: true }));
  const walls = [[0, 1], [1, 2], [2, 0]].map(([i, j]) => surface((u, v) => {
    const w = 2 * v - 1, p = [0, 0, 0, w];
    p[i] = w * cos(2 * PI * u);
    p[j] = w * sin(2 * PI * u);
    return p;
  }, { nu: 64, nv: 8, every: 8, closeU: true }));
  return combine([...spheres, ...walls]);
}
const lightConeSolid = () => combineSolids([-1, 1].map((side) => boxes(
  (u, v, t) => [...onSphere(u, v).map((x) => x * t), side * t],
  (u, v) => [...onSphere(u, v), -side], [64, 32, 1], [true, false, false])));

// Every combination of a point on a p-sided polygon and a point on a q-sided
// one, sized so that all edges are equally long.
function duoprism(p, q) {
  const corner = (n, i) => [cos(2 * PI * i / n), sin(2 * PI * i / n)].map((x) => x / (2 * sin(PI / n)));
  const at = (i, j) => (i % p) * q + (j % q);
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  const vertices = [], edges = [], faces = [];
  for (const i of range(p)) for (const j of range(q)) {
    vertices.push([...corner(p, i), ...corner(q, j)]);
    edges.push([at(i, j), at(i + 1, j)], [at(i, j), at(i, j + 1)]);
    faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
  }
  for (const i of range(p)) faces.push(range(q).map((j) => at(i, j)));
  for (const j of range(q)) faces.push(range(p).map((i) => at(i, j)));
  return { vertices, edges, faces };
}

// A disc in x, y combined with a disc in z, w. Its surface is two solid rings,
// shown as stacks of discs, which meet along a flat torus.
function duocylinder() {
  const discs = [];
  for (let n = 0; n < 8; n++) {
    const a = 2 * PI * n / 8;
    const disc = (place) => surface((u, r) => place(r * cos(2 * PI * u), r * sin(2 * PI * u)),
      { nu: 120, nv: 8, every: 15, closeU: true });
    discs.push(disc((x, y) => [cos(a), sin(a), x, y]), disc((x, y) => [x, y, cos(a), sin(a)]));
  }
  const ridge = surface((u, v) => [cos(2 * PI * u), sin(2 * PI * u), cos(2 * PI * v), sin(2 * PI * v)],
    { nu: 120, nv: 120, every: 15, closeU: true, closeV: true });
  return combine([ridge, ...discs]);
}

// A ball stretched along w: a sphere at each end, joined here by straight walls
// through three great circles.
function spherinder() {
  const half = 0.8;
  const ends = [-half, half].map((w) => surface((u, v) => {
    const a = 2 * PI * u, b = PI * v;
    return [sin(b) * cos(a), cos(b), sin(b) * sin(a), w];
  }, { nu: 96, nv: 48, every: 12, closeU: true }));
  const walls = [[0, 1], [1, 2], [2, 0]].map(([i, j]) => surface((u, v) => {
    const p = [0, 0, 0, half * (2 * v - 1)];
    p[i] = cos(2 * PI * u);
    p[j] = sin(2 * PI * u);
    return p;
  }, { nu: 96, nv: 11, every: 12, closeU: true }));
  return combine([...ends, ...walls]);
}

// Circles that fill the hypersphere without touching, each linked with every other.
function hopfCircles() {
  const circles = [];
  for (const tilt of [PI / 8, PI / 4, 3 * PI / 8]) {
    for (let n = 0; n < 14; n++) {
      const shift = 2 * PI * n / 14;
      circles.push(loop((t) => {
        const a = 2 * PI * t;
        return [cos(tilt) * cos(a + shift), cos(tilt) * sin(a + shift), sin(tilt) * cos(a), sin(tilt) * sin(a)];
      }, 180));
    }
  }
  return combine(circles);
}

const flatTorus = () => surface((u, v) => {
  const a = 2 * PI * u, b = 2 * PI * v;
  return [cos(a), sin(a), cos(b), sin(b)];
}, { nu: 144, nv: 144, every: 12, closeU: true, closeV: true });

const kleinBottle = () => surface((u, v) => {
  const a = 2 * PI * u, b = 2 * PI * v, r = 0.55;
  const ring = 1 + r * cos(b);
  return [ring * cos(a), ring * sin(a), r * sin(b) * cos(a / 2), r * sin(b) * sin(a / 2)];
}, { nu: 256, nv: 96, every: 16, closeU: "flip", closeV: true });

// A sphere with every pair of opposite points merged into one.
const projectivePlane = () => surface((u, v) => {
  const a = PI * u, b = PI * v;
  const x = sin(b) * cos(a), y = sin(b) * sin(a), z = cos(b);
  return [2 * x * y, 2 * x * z, y * y - z * z, 2 * y * z];
}, { nu: 144, nv: 144, every: 12, closeU: "flip" });

// The graph of z -> z squared: two dimensions for z and two for the result.
const complexSquare = () => surface((u, v) => {
  const a = 2 * PI * u;
  return [v * cos(a), v * sin(a), v * v * cos(2 * a), v * v * sin(2 * a)];
}, { nu: 256, nv: 64, every: 16, closeU: true });

// The 600-cell: 120 points built from the golden ratio.
function cell600() {
  const golden = (1 + Math.sqrt(5)) / 2;
  const vertices = [];
  for (let axis = 0; axis < 4; axis++) {
    for (const s of [1, -1]) vertices.push([0, 1, 2, 3].map((k) => (k === axis ? s : 0)));
  }
  const signs = (n) => Array.from({ length: 2 ** n }, (_, bits) =>
    Array.from({ length: n }, (_, k) => (bits >> k & 1 ? -1 : 1)));
  for (const s of signs(4)) vertices.push(s.map((v) => v / 2));
  // Every even reordering of (golden, 1, 1 / golden, 0) / 2, with all signs.
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) {
    if (a === b || b === c || a === c) continue;
    const order = [a, b, c, 6 - a - b - c];
    let swaps = 0;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (order[i] > order[j]) swaps++;
    if (swaps % 2) continue;
    for (const s of signs(3)) {
      const p = [0, 0, 0, 0];
      p[a] = s[0] * golden / 2;
      p[b] = s[1] / 2;
      p[c] = s[2] / golden / 2;
      vertices.push(p);
    }
  }
  return { vertices };
}

// The 600-cell with 24 of its points cut off, those of a 24-cell inside it. The
// function above lists exactly those 24 first.
const snub24 = () => ({ vertices: cell600().vertices.slice(24) });

// A star made of 720 five-pointed stars, with the points of the 600-cell. Each
// flat star lies around one edge of the 600-cell.
function stellated120() {
  const vertices = cell600().vertices, corners = vertices.length;
  const apart = (i, j) => Math.hypot(...vertices[i].map((x, k) => x - vertices[j][k]));
  const close = Array.from({ length: corners }, (_, i) =>
    new Set(Array.from({ length: corners }, (_, j) => j).filter((j) => j !== i && apart(i, j) < 0.62)));
  const edges = new Map(), faces = [];
  for (let a = 0; a < corners; a++) for (const b of close[a]) {
    if (b < a) continue;
    const ring = [[...close[a]].find((n) => close[b].has(n))];
    while (ring.length < 5) ring.push([...close[a]].find((n) => close[b].has(n) && close[ring[ring.length - 1]].has(n) && !ring.includes(n)));
    // The inner corners of the star are extra points, only used by the faces.
    const middle = [0, 1, 2, 3].map((k) => ring.reduce((t, n) => t + vertices[n][k], 0) / 5);
    const inner = ring.map((_, i) => {
      const opposite = vertices[ring[(i + 3) % 5]], shrink = (3 - Math.sqrt(5)) / 2;
      return vertices.push(middle.map((m, k) => m - (opposite[k] - m) * shrink)) - 1;
    });
    const centre = vertices.push(middle) - 1;
    ring.forEach((n, i) => {
      const m = ring[(i + 2) % 5];
      edges.set([Math.min(n, m), Math.max(n, m)].join(), [n, m]);
      faces.push([centre, inner[(i + 4) % 5], n, inner[i]]);
    });
  }
  return { vertices, edges: [...edges.values()], faces, cells: [], corners };
}

// The 120-cell has one point in the middle of each of the 600-cell's 600
// tetrahedra, one edge through each triangle, and one pentagon around each edge.
function cell120() {
  const v = cell600().vertices;
  const touching = (i, j) => Math.hypot(...v[i].map((x, k) => x - v[j][k])) < 0.62; // edges are 0.618 long
  const next = v.map((_, i) => v.map((_, j) => j).filter((j) => j > i && touching(i, j)));

  const vertices = [], byTriangle = new Map(), byEdge = new Map();
  const add = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);
  for (let a = 0; a < v.length; a++) for (const b of next[a]) for (const c of next[b]) {
    if (!next[a].includes(c)) continue;
    for (const d of next[c]) {
      if (!next[a].includes(d) || !next[b].includes(d)) continue;
      const n = vertices.length;
      vertices.push([0, 1, 2, 3].map((k) => (v[a][k] + v[b][k] + v[c][k] + v[d][k]) / 4));
      for (const t of [[a, b, c], [a, b, d], [a, c, d], [b, c, d]]) add(byTriangle, t.join(), n);
      for (const e of [[a, b], [a, c], [a, d], [b, c], [b, d], [c, d]]) add(byEdge, e.join(), n);
    }
  }

  const edges = [...byTriangle.values()];
  const joined = new Set(edges.map((e) => e.join()));
  const faces = [...byEdge.values()].map((ring) => {
    // Put the five points in order by walking from neighbour to neighbour.
    const path = [ring[0]];
    while (path.length < ring.length) {
      const last = path[path.length - 1];
      path.push(ring.find((n) => !path.includes(n) && (joined.has([last, n].join()) || joined.has([n, last].join()))));
    }
    return path;
  });
  return { vertices, edges, faces };
}

// The surface z1^5 + z2^5 = 1 in two complex numbers, a slice of the quintic
// Calabi-Yau space. It is made of 25 patches, following Andrew Hanson's formula.
function calabiYau() {
  const n = 5, patches = [];
  const power = (re, im, turn) => {
    const size = Math.hypot(re, im) ** (2 / n), angle = Math.atan2(im, re) * 2 / n + 2 * PI * turn / n;
    return [size * cos(angle), size * sin(angle)];
  };
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    patches.push(surface((u, v) => {
      const a = u * PI / 2, b = 2 * v - 1;
      const z1 = power(cos(a) * Math.cosh(b), -sin(a) * Math.sinh(b), j);
      const z2 = power(sin(a) * Math.cosh(b), cos(a) * Math.sinh(b), k);
      return [z1[0], z2[0], z1[1], z2[1]];
    }, { nu: 32, nv: 32, every: 16 }));
  }
  return combine(patches);
}

// A sphere tied in a knot, which needs four dimensions. A string with a trefoil
// knot in it, both ends fixed to a plane, is spun once around that plane.
const knottedSphere = () => surface((u, v) => {
  const a = 2 * PI * u, t = 2.15 * sin(PI * (v - 0.5));
  const height = Math.sqrt(Math.max(0, 2.15 ** 4 - 4 * 2.15 ** 2 - (t ** 4 - 4 * t ** 2)));
  return [0.6 * (t ** 3 - 3 * t), 0.14 * (t ** 5 - 10 * t), height * cos(a), height * sin(a)];
}, { nu: 128, nv: 256, every: 16, closeU: true });

// A 5-cell made of five half-size copies of itself, each made of five more, and
// so on.
function fractal(depth) {
  const corners = OBJECTS.find((o) => o.name === "5-cell").vertices;
  let centres = [[0, 0, 0, 0]], size = 1;
  for (let d = 0; d < depth; d++) {
    size /= 2;
    centres = centres.flatMap((c) => corners.map((p) => p.map((x, k) => c[k] + x * size)));
  }
  const vertices = [], edges = [], faces = [], cells = [], known = new Map();
  for (const c of centres) {
    // Neighbouring copies touch, so they share points.
    const at = corners.map((p) => {
      const point = p.map((x, k) => c[k] + x * size), key = point.map((x) => Math.round(x * 1e6)).join();
      if (!known.has(key)) known.set(key, vertices.push(point) - 1);
      return known.get(key);
    });
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
      edges.push([at[i], at[j]]);
      for (let k = j + 1; k < 5; k++) faces.push([at[i], at[j], at[k]]);
    }
    // Leaving out one corner at a time gives the five tetrahedra.
    for (let i = 0; i < 5; i++) {
      const [p, q, r, s] = at.filter((_, n) => n !== i);
      cells.push([[p, q, r], [p, q, s], [p, r, s], [q, r, s]]);
    }
  }
  return { vertices, edges, faces, cells };
}

// The path of a point pushed around by a 4D version of the Lorenz equations.
// It never repeats, and tiny changes to the start give a different path.
function chaos() {
  const push = ([x, y, z, w]) => [10 * (y - x) + w, 28 * x - y - x * z, x * y - 8 / 3 * z, -y * z - w];
  const add = (p, q, t) => p.map((x, k) => x + q[k] * t);
  const step = 0.0025, path = [];
  let p = [1, 1, 1, 1];
  for (let i = 0; i < 34000; i++) {
    const a = push(p), b = push(add(p, a, step / 2)), c = push(add(p, b, step / 2)), d = push(add(p, c, step));
    p = p.map((x, k) => x + step / 6 * (a[k] + 2 * b[k] + 2 * c[k] + d[k]));
    if (i > 4000 && i % 2 === 0) path.push(p);   // skip the way in from the start
  }
  // The four directions have very different sizes, so give them equal weight.
  const low = [0, 1, 2, 3].map((k) => path.reduce((m, q) => Math.min(m, q[k]), Infinity));
  const high = [0, 1, 2, 3].map((k) => path.reduce((m, q) => Math.max(m, q[k]), -Infinity));
  return {
    vertices: path.map((q) => q.map((x, k) => 2 * (x - low[k]) / (high[k] - low[k]) - 1)),
    edges: path.slice(1).map((_, i) => [i, i + 1]),
    faces: [],
  };
}

// The graph of z -> e to the power z.
const complexExponential = () => surface((u, v) => {
  const x = 3.3 * v - 2.2, y = 4 * PI * (u - 0.5);
  return [x, y / 2, Math.exp(x) * cos(y), Math.exp(x) * sin(y)];
}, { nu: 256, nv: 64, every: 16 });

// The tesseract cut open into its eight cubes, still joined at seven squares, and
// folded out into 3D as a cross. open: 0 is the whole tesseract, 1 the flat cross.
// Six cubes hang on the sides of the first one, and the last hangs on the lowest.
function unfoldedTesseract(open) {
  const a = open * PI / 2;
  const vertices = [], edges = [], faces = [], cells = [], known = new Map(), used = new Set();
  // A cube is given by where its eight corners go; bits 1, 2 and 4 are its directions.
  const cube = (corner) => {
    const ids = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => {
      const [key, point] = corner(n);
      if (!known.has(key)) known.set(key, vertices.push(point) - 1);
      return known.get(key);
    });
    const once = (loop, list) => {
      const key = [...loop].sort((p, q) => p - q).join();
      if (!used.has(key)) list.push(loop);
      used.add(key);
    };
    for (let n = 0; n < 8; n++) for (const bit of [1, 2, 4]) if (!(n & bit)) once([ids[n], ids[n | bit]], edges);
    const sides = [[1, 2, 4], [1, 4, 2], [2, 4, 1]].flatMap(([p, q, r]) =>
      [0, r].map((s) => [s, s | p, s | p | q, s | q].map((n) => ids[n])));
    for (const side of sides) once(side, faces);
    cells.push(sides);
  };
  const sign = (n, bit) => (n & bit ? 1 : -1);
  cube((n) => {
    const p = [sign(n, 1), sign(n, 2), sign(n, 4), -1];
    return [p.slice(0, 3).join(), p];
  });
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
    const [i, j] = [0, 1, 2].filter((k) => k !== axis);
    const corner = (far) => (n) => {
      const p = [0, 0, 0, 0];
      p[i] = sign(n, 1);
      p[j] = sign(n, 2);
      // Steps away from the hinge: `steps` along the side cube, then the last one.
      const steps = far + (n & 4 ? 1 : 0);
      const first = Math.min(steps, 1) * 2, second = Math.max(steps - 1, 0) * 2;
      p[axis] = side * (1 + first * sin(a) + second * sin(2 * a - PI / 2));
      p[3] = -1 + first * cos(a) + second * cos(2 * a - PI / 2);
      const flat = [...p.slice(0, 3)];
      flat[axis] = side * (1 + 2 * steps);
      return [flat.join(), p];
    };
    cube(corner(0));
    if (axis === 1 && side === -1) cube(corner(1));
  }
  return { vertices, edges, faces, cells };
}

// A Moebius band whose single edge is a perfect circle, made of half circles.
const mobiusBand = () => surface((u, v) => {
  const a = PI * u, b = PI * v;
  return [cos(b) * cos(a), cos(b) * sin(a), sin(b) * cos(2 * a), sin(b) * sin(2 * a)];
}, { nu: 160, nv: 120, every: 10, closeU: "flip" });

// A ball carried around a circle. Placed so that the usual spin changes its slice
// from a doughnut to two balls.
const spheritorusPoint = (t, [a, b, c]) => {
  const r = 1 + 0.45 * a;
  return [r * cos(2 * PI * t), 0.45 * b, r * sin(2 * PI * t), 0.45 * c];
};
function spheritorus() {
  const balls = Array.from({ length: 8 }, (_, n) => surface((u, v) => spheritorusPoint(n / 8, onSphere(u, v)),
    { nu: 48, nv: 24, every: 6, closeU: true }));
  const rings = [(c, s) => [c, s, 0], (c, s) => [c, 0, s]].map((place) => surface((u, v) =>
    spheritorusPoint(u, place(cos(2 * PI * v), sin(2 * PI * v))), { nu: 120, nv: 48, every: 6, closeU: true, closeV: true }));
  return combine([...balls, ...rings]);
}
const spheritorusSolid = () => boxes((t, u, v) => spheritorusPoint(t, onSphere(u, v)), (t, u, v) => {
  const [a, b, c] = onSphere(u, v);
  return [a * cos(2 * PI * t), b, a * sin(2 * PI * t), c];
}, [64, 28, 14], [true, true, false]);

// Circles from the Hopf family, chosen along a wavy ring so that they form petals.
const hopfFlower = () => surface((u, v) => {
  const a = 2 * PI * u, b = 2 * PI * v, tilt = PI / 4 + 0.32 * sin(5 * a);
  return [cos(tilt) * cos(b), cos(tilt) * sin(b), sin(tilt) * cos(a + b), sin(tilt) * sin(a + b)];
}, { nu: 240, nv: 100, every: 10, closeU: true, closeV: true });

const OBJECTS = [
  {
    name: "Tesseract",
    note: "The 4D cube, made of 8 cubes.",
    unfold: unfoldedTesseract,
    vertices: [
      [-1, -1, -1, -1], [1, -1, -1, -1], [-1, 1, -1, -1], [1, 1, -1, -1],
      [-1, -1,  1, -1], [1, -1,  1, -1], [-1, 1,  1, -1], [1, 1,  1, -1],
      [-1, -1, -1,  1], [1, -1, -1,  1], [-1, 1, -1,  1], [1, 1, -1,  1],
      [-1, -1,  1,  1], [1, -1,  1,  1], [-1, 1,  1,  1], [1, 1,  1,  1],
    ],
  },
  {
    name: "5-cell",
    note: "The 4D tetrahedron, made of 5 tetrahedra.",
    vertices: [
      [ 1,  1,  1, -S],
      [ 1, -1, -1, -S],
      [-1,  1, -1, -S],
      [-1, -1,  1, -S],
      [ 0,  0,  0, 4 * S],
    ],
  },
  {
    name: "16-cell",
    note: "The 4D octahedron, made of 16 tetrahedra.",
    vertices: [
      [1, 0, 0, 0], [-1, 0, 0, 0],
      [0, 1, 0, 0], [0, -1, 0, 0],
      [0, 0, 1, 0], [0, 0, -1, 0],
      [0, 0, 0, 1], [0, 0, 0, -1],
    ],
  },
  {
    name: "24-cell",
    note: "Made of 24 octahedra. It has no 3D counterpart.",
    vertices: [
      [1, 1, 0, 0], [1, -1, 0, 0], [-1, 1, 0, 0], [-1, -1, 0, 0],
      [1, 0, 1, 0], [1, 0, -1, 0], [-1, 0, 1, 0], [-1, 0, -1, 0],
      [1, 0, 0, 1], [1, 0, 0, -1], [-1, 0, 0, 1], [-1, 0, 0, -1],
      [0, 1, 1, 0], [0, 1, -1, 0], [0, -1, 1, 0], [0, -1, -1, 0],
      [0, 1, 0, 1], [0, 1, 0, -1], [0, -1, 0, 1], [0, -1, 0, -1],
      [0, 0, 1, 1], [0, 0, 1, -1], [0, 0, -1, 1], [0, 0, -1, -1],
    ],
  },
  { name: "600-cell", note: "The 4D icosahedron, made of 600 tetrahedra.", shape: cell600 },
  { name: "120-cell", note: "The 4D dodecahedron, made of 120 dodecahedra.", shape: cell120 },
  { name: "Snub 24-cell", note: "Made of 24 icosahedra and 120 tetrahedra.", shape: snub24 },
  { name: "Star 120-cell", note: "720 flat five-pointed stars passing through each other.", shape: stellated120 },
  { name: "3\u20133 duoprism", note: "A triangle multiplied by a triangle.", shape: () => duoprism(3, 3) },
  { name: "3\u20138 duoprism", note: "A triangle multiplied by an octagon.", shape: () => duoprism(3, 8) },
  { name: "5\u20135 duoprism", note: "A pentagon multiplied by a pentagon. The tesseract is the 4\u20134 duoprism.", shape: () => duoprism(5, 5) },
  { name: "Hypersphere", note: "The 4D sphere, shown as slices that are ordinary spheres.", smooth: true, shape: hypersphere, solid: () => ({ ball: true }) },
  { name: "Spherinder", note: "A ball stretched along the fourth dimension.", smooth: true, shape: spherinder, solid: spherinderSolid },
  { name: "Duocylinder", note: "A disc multiplied by a disc. It can roll in two separate directions.", smooth: true, shape: duocylinder, solid: duocylinderSolid },
  { name: "Hopf circles", note: "Circles on the hypersphere. Each one is linked with all the others.", smooth: true, shape: hopfCircles },
  { name: "Flat torus", note: "A smooth doughnut surface with no stretching, which needs 4D.", smooth: true, shape: flatTorus },
  { name: "Klein bottle", note: "One-sided, and in 4D it never passes through itself.", smooth: true, shape: kleinBottle },
  { name: "Projective plane", note: "A sphere with opposite points joined. One-sided.", smooth: true, shape: projectivePlane },
  { name: "Complex z\u00b2", note: "The graph of squaring a complex number.", smooth: true, shape: complexSquare },
  { name: "Calabi\u2013Yau", note: "A slice of the space string theory uses for its hidden dimensions.", smooth: true, shape: calabiYau },
  { name: "Knotted sphere", note: "A sphere tied in a knot that cannot be undone. Only possible in 4D.", smooth: true, shape: knottedSphere },
  { name: "Complex exp", note: "The graph of the complex exponential. A spiral staircase from one side, a trumpet from another.", smooth: true, shape: complexExponential },
  { name: "Fractal 5-cell", note: "Copies of itself inside copies of itself. The 4D Sierpinski triangle.", shape: () => fractal(3) },
  { name: "Hyperchaos", note: "One endless path that never repeats, chaotic in two directions at once.", smooth: true, shape: chaos },
  { name: "Tiger", note: "A doughnut in two directions at once. Its slices split in two and merge again.", smooth: true, shape: tiger, solid: tigerSolid },
  { name: "Light cone", note: "The path of a flash of light through space and time, from Einstein's relativity.", smooth: true, shape: lightCone, solid: lightConeSolid },
  { name: "M\u00f6bius band", note: "One side and one edge. In 4D the edge can be a perfect circle.", smooth: true, shape: mobiusBand },
  { name: "Spheritorus", note: "A doughnut made by carrying a ball around a circle. Its slices turn from a normal doughnut into two balls.", smooth: true, shape: spheritorus, solid: spheritorusSolid },
  { name: "Hopf flower", note: "A torus with five petals, made entirely of perfect circles. Try it as bubbles.", smooth: true, shape: hopfFlower },
  { name: "Human", note: "A 4D body: every part is as thick in the fourth direction as in ours. A slice through the middle is a normal human.", smooth: true, shape: humanFigure, solid: humanSolid, fall: fallApart },
];
