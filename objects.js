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

const S = 1 / Math.sqrt(5);

const { sin, cos, PI } = Math;

// Samples a curved surface point(u, v), with u and v running from 0 to 1.
// Lines are drawn along every `every`-th row and column of the samples.
// closeU / closeV join the end of that direction to its start; closeU: "flip"
// joins it with v reversed, the twist that makes one-sided surfaces.
function surface(point, { nu, nv, every, closeU, closeV }) {
  const rows = closeU ? nu : nu + 1;
  const columns = closeV ? nv : nv + 1;
  const vertices = [], edges = [], faces = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns; j++) vertices.push(point(i / nu, j / nv));
  }
  const at = (i, j) => {
    if (closeU && i === nu) {
      i = 0;
      if (closeU === "flip") j = nv - j;
    }
    return i * columns + (closeV ? j % nv : j);
  };
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      if (i < nu && j < nv) faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      if (i < nu && j % every === 0 && !(closeV && j === nv)) edges.push([at(i, j), at(i + 1, j)]);
      if (j < nv && i % every === 0 && !(closeU && i === nu)) edges.push([at(i, j), at(i, j + 1)]);
    }
  }
  return { vertices, edges, faces };
}

// A closed loop point(t), with t running from 0 to 1.
function loop(point, n) {
  return {
    vertices: Array.from({ length: n }, (_, i) => point(i / n)),
    edges: Array.from({ length: n }, (_, i) => [i, (i + 1) % n]),
    faces: [],
  };
}

function combine(parts) {
  const all = { vertices: [], edges: [], faces: [] };
  for (const p of parts) {
    const start = all.vertices.length;
    all.vertices.push(...p.vertices);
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
    }, { nu: 40, nv: 20, every: 5, closeU: true });
  });
  const circles = [0, 1, 2].map((axis) => loop((t) => {
    const p = [0, 0, 0, cos(2 * PI * t)];
    p[axis] = sin(2 * PI * t);
    return p;
  }, 96));
  return combine([...slices, ...circles]);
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
      }, 72));
    }
  }
  return combine(circles);
}

const flatTorus = () => surface((u, v) => {
  const a = 2 * PI * u, b = 2 * PI * v;
  return [cos(a), sin(a), cos(b), sin(b)];
}, { nu: 60, nv: 60, every: 5, closeU: true, closeV: true });

const kleinBottle = () => surface((u, v) => {
  const a = 2 * PI * u, b = 2 * PI * v, r = 0.55;
  const ring = 1 + r * cos(b);
  return [ring * cos(a), ring * sin(a), r * sin(b) * cos(a / 2), r * sin(b) * sin(a / 2)];
}, { nu: 96, nv: 36, every: 6, closeU: "flip", closeV: true });

// A sphere with every pair of opposite points merged into one.
const projectivePlane = () => surface((u, v) => {
  const a = PI * u, b = PI * v;
  const x = sin(b) * cos(a), y = sin(b) * sin(a), z = cos(b);
  return [2 * x * y, 2 * x * z, y * y - z * z, 2 * y * z];
}, { nu: 60, nv: 60, every: 5, closeU: "flip" });

// The graph of z -> z squared: two dimensions for z and two for the result.
const complexSquare = () => surface((u, v) => {
  const a = 2 * PI * u;
  return [v * cos(a), v * sin(a), v * v * cos(2 * a), v * v * sin(2 * a)];
}, { nu: 96, nv: 24, every: 6, closeU: true });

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
    }, { nu: 14, nv: 14, every: 7 }));
  }
  return combine(patches);
}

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
  { name: "600-cell", note: "The 4D icosahedron, made of 600 tetrahedra.", ...cell600() },
  { name: "120-cell", note: "The 4D dodecahedron, made of 120 dodecahedra.", ...cell120() },
  { name: "Hypersphere", note: "The 4D sphere, shown as slices that are ordinary spheres.", smooth: true, ...hypersphere() },
  { name: "Hopf circles", note: "Circles on the hypersphere. Each one is linked with all the others.", smooth: true, ...hopfCircles() },
  { name: "Flat torus", note: "A smooth doughnut surface with no stretching, which needs 4D.", smooth: true, ...flatTorus() },
  { name: "Klein bottle", note: "One-sided, and in 4D it never passes through itself.", smooth: true, ...kleinBottle() },
  { name: "Projective plane", note: "A sphere with opposite points joined. One-sided.", smooth: true, ...projectivePlane() },
  { name: "Complex z\u00b2", note: "The graph of squaring a complex number.", smooth: true, ...complexSquare() },
  { name: "Calabi\u2013Yau", note: "A slice of the space string theory uses for its hidden dimensions.", smooth: true, ...calabiYau() },
];
