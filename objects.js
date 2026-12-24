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
      { nu: 120, nv: 1, every: 15, closeU: true });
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
  }, { nu: 96, nv: 1, every: 12, closeU: true }));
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
  const vertices = [], edges = [], faces = [], known = new Map();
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
  }
  return { vertices, edges, faces };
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

const OBJECTS = [
  {
    name: "Tesseract",
    note: "The 4D cube, made of 8 cubes.",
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
  { name: "3\u20133 duoprism", note: "A triangle multiplied by a triangle.", shape: () => duoprism(3, 3) },
  { name: "3\u20138 duoprism", note: "A triangle multiplied by an octagon.", shape: () => duoprism(3, 8) },
  { name: "5\u20135 duoprism", note: "A pentagon multiplied by a pentagon. The tesseract is the 4\u20134 duoprism.", shape: () => duoprism(5, 5) },
  { name: "Hypersphere", note: "The 4D sphere, shown as slices that are ordinary spheres.", smooth: true, shape: hypersphere },
  { name: "Spherinder", note: "A ball stretched along the fourth dimension.", smooth: true, shape: spherinder },
  { name: "Duocylinder", note: "A disc multiplied by a disc. It can roll in two separate directions.", smooth: true, shape: duocylinder },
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
];
