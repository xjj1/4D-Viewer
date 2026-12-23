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
  { name: "Hypersphere", note: "The 4D sphere, shown as slices that are ordinary spheres.", smooth: true, ...hypersphere() },
  { name: "Hopf circles", note: "Circles on the hypersphere. Each one is linked with all the others.", smooth: true, ...hopfCircles() },
  { name: "Flat torus", note: "A smooth doughnut surface with no stretching, which needs 4D.", smooth: true, ...flatTorus() },
  { name: "Klein bottle", note: "One-sided, and in 4D it never passes through itself.", smooth: true, ...kleinBottle() },
  { name: "Projective plane", note: "A sphere with opposite points joined. One-sided.", smooth: true, ...projectivePlane() },
  { name: "Complex z\u00b2", note: "The graph of squaring a complex number.", smooth: true, ...complexSquare() },
];
