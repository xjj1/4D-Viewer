"use strict";

// Cuts a 4D object with our 3D space, as a flat creature would see a 3D object
// that passes through its world. Solid pieces are cut into polygons, faces into
// lines, and edges into dots.

// The 3D cells of a convex shape, each as a list of its faces. Two faces that
// share an edge span a 3D space; if the whole shape lies on one side of it, the
// faces lying in it bound a cell.
function findCells(vertices, faces) {
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3];
  const minus = (p, q) => p.map((x, k) => x - q[k]);
  const size = Math.max(...vertices.map((v) => Math.hypot(...v)));
  const byEdge = new Map();
  faces.forEach((f, n) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], key = a < b ? a + "," + b : b + "," + a;
    if (!byEdge.has(key)) byEdge.set(key, []);
    byEdge.get(key).push(n);
  }));

  const cells = [], inCells = faces.map(() => []);
  for (const [key, around] of byEdge) {
    const [a, b] = key.split(",").map(Number);
    for (let i = 0; i < around.length; i++) for (let j = i + 1; j < around.length; j++) {
      const f = around[i], g = around[j];
      if (inCells[f].some((c) => inCells[g].includes(c))) continue;
      const other = (n) => faces[n].find((v) => v !== a && v !== b);
      const [p, q, r] = [b, other(f), other(g)].map((v) => minus(vertices[v], vertices[a]));
      const minor = (x, y, z) => p[x] * (q[y] * r[z] - q[z] * r[y]) - p[y] * (q[x] * r[z] - q[z] * r[x]) + p[z] * (q[x] * r[y] - q[y] * r[x]);
      const normal = [minor(1, 2, 3), -minor(0, 2, 3), minor(0, 1, 3), -minor(0, 1, 2)];
      const length = Math.hypot(...normal);
      if (length < 1e-9 * size ** 3) continue;
      const side = vertices.map((v) => dot(minus(v, vertices[a]), normal) / length / size);
      if (side.some((s) => s > 1e-5) && side.some((s) => s < -1e-5)) continue;
      const cell = [];
      faces.forEach((loop, n) => {
        if (loop.every((v) => Math.abs(side[v]) < 1e-5)) {
          cell.push(loop);
          inCells[n].push(cells.length);
        }
      });
      cells.push(cell);
    }
  }
  return cells;
}

const fan = (loop) => loop.slice(2).flatMap((v, i) => [loop[0], loop[i + 1], v]);
const tint = (w) => Math.min(1, Math.max(0, 0.5 + 0.625 * w));

// A list of 4-number points that keeps its memory from one frame to the next.
function pointList() {
  let data = new Float32Array(4096), used = 0;
  return {
    clear() { used = 0; },
    add(a, b, c, d) {
      if (used + 4 > data.length) {
        const bigger = new Float32Array(data.length * 2);
        bigger.set(data);
        data = bigger;
      }
      data[used++] = a; data[used++] = b; data[used++] = c; data[used++] = d;
    },
    get() { return data.subarray(0, used); },
  };
}

// vertices: 4D points. normals: 4D directions out of a curved surface, or null.
// cells: lists of faces. lines: faces to cut into lines. dots: edges to cut into
// dots. ball: true for the hypersphere, whose slices are simply spheres.
function createSlicer({ vertices, normals, cells = [], lines = [], dots = [], ball }) {
  const ends = pointList(), spots = pointList(), surface = pointList(), directions = pointList();
  // The lists are used again by the next cut, so use or copy them before that.
  const result = () => ({
    ends: ends.get(), dots: spots.get(), surface: surface.get(),
    normals: normals || ball ? directions.get() : null,
  });
  if (ball) {
    const sphere = ballTriangles(40, 80);
    return ([X, Y, Z, W], w) => {
      surface.clear();
      directions.clear();
      if (Math.abs(w) >= 1) return result();
      const r = Math.sqrt(1 - w * w);
      for (const [x, y, z] of sphere) {
        surface.add(x * r, y * r, z * r, tint(w * W[3] + r * (x * X[3] + y * Y[3] + z * Z[3])));
        directions.add(x, y, z, 0);
      }
      return result();
    };
  }

  const points = new Float64Array(vertices.flat());
  const outward = normals ? new Float64Array(normals.flat()) : null;
  const cellTriangles = [], cellEnds = [];
  let largest = 0;
  for (const cell of cells) {
    const start = cellTriangles.length;
    for (const loop of cell) for (const v of fan(loop)) cellTriangles.push(v);
    cellEnds.push(cellTriangles.length);
    largest = Math.max(largest, cellTriangles.length - start);
  }
  const solid = new Uint32Array(cellTriangles);
  const sheet = new Uint32Array(lines.flatMap(fan));
  const wire = new Uint32Array(dots.flat());
  const height = new Float64Array(vertices.length);
  // The outline of the cut through one cell: two points for each triangle.
  const outline = new Float64Array(Math.max(8, largest / 3 * 8)), out = new Float64Array(outline.length);
  const middle = [0, 0, 0, 0], middleOut = [0, 0, 0, 0];

  // Everything returned is already turned, as [x, y, z, colour] with colour
  // from 0 to 1, except the normals.
  function cut(orientation, w) {
    const [[Xx, Xy, Xz, Xw], [Yx, Yy, Yz, Yw], [Zx, Zy, Zz, Zw], W] = orientation;
    for (const list of [ends, spots, surface, directions]) list.clear();
    for (let i = 0, p = 0; i < height.length; i++, p += 4) {
      height[i] = W[0] * points[p] + W[1] * points[p + 1] + W[2] * points[p + 2] + W[3] * points[p + 3] - w;
    }
    // Writes where the edge from point i to point j passes through our space.
    const crossing = (i, j, from, into, at) => {
      if (i > j) { const k = i; i = j; j = k; }   // the same answer for both faces of an edge
      const t = height[i] / (height[i] - height[j]), p = i * 4, q = j * 4;
      const a = from[p] + (from[q] - from[p]) * t, b = from[p + 1] + (from[q + 1] - from[p + 1]) * t;
      const c = from[p + 2] + (from[q + 2] - from[p + 2]) * t, d = from[p + 3] + (from[q + 3] - from[p + 3]) * t;
      into[at] = Xx * a + Xy * b + Xz * c + Xw * d;
      into[at + 1] = Yx * a + Yy * b + Yz * c + Yw * d;
      into[at + 2] = Zx * a + Zy * b + Zz * c + Zw * d;
      into[at + 3] = tint(d);
    };
    // Cuts triangle n of a list, giving two points. False if it is not cut.
    const cutTriangle = (list, n, at) => {
      let a = list[n], b = list[n + 1], c = list[n + 2];
      const A = height[a] >= 0, B = height[b] >= 0, C = height[c] >= 0;
      if (A === B && B === C) return false;
      if (A === C) { const k = a; a = b; b = k; }          // `a` is the corner
      else if (A === B) { const k = a; a = c; c = k; }     // alone on its side
      crossing(a, b, points, outline, at);
      crossing(a, c, points, outline, at + 4);
      if (outward && list === solid) {
        crossing(a, b, outward, out, at);
        crossing(a, c, outward, out, at + 4);
      }
      return true;
    };
    const copy = (list, from, at) => list.add(from[at], from[at + 1], from[at + 2], from[at + 3]);

    for (let i = 0; i < wire.length; i += 2) {
      if (height[wire[i]] >= 0 === height[wire[i + 1]] >= 0) continue;
      crossing(wire[i], wire[i + 1], points, outline, 0);
      copy(spots, outline, 0);
    }
    for (let i = 0; i < sheet.length; i += 3) {
      if (!cutTriangle(sheet, i, 0)) continue;
      copy(ends, outline, 0);
      copy(ends, outline, 4);
    }

    // The cut through a cell is a convex polygon. Each cut triangle gives one
    // piece of its outline, which is joined to the middle.
    for (let n = 0, i = 0; n < cellEnds.length; n++) {
      let used = 0;
      for (; i < cellEnds[n]; i += 3) if (cutTriangle(solid, i, used)) used += 8;
      if (!used) continue;
      average(outline, used, middle);
      if (outward) average(out, used, middleOut);
      const own = (n * 0.618034) % 1;   // flat cells keep one colour each
      for (let k = 0; k < used; k += 8) {
        if (outward) {
          copy(surface, middle, 0);
          copy(surface, outline, k);
          copy(surface, outline, k + 4);
          copy(directions, middleOut, 0);
          copy(directions, out, k);
          copy(directions, out, k + 4);
        } else {
          surface.add(middle[0], middle[1], middle[2], own);
          surface.add(outline[k], outline[k + 1], outline[k + 2], own);
          surface.add(outline[k + 4], outline[k + 5], outline[k + 6], own);
        }
      }
    }
    return result();
  }
  // For shapes that change: new places for the same points, as a flat array.
  cut.move = (places) => points.set(places);
  return cut;
}

function average(list, used, into) {
  into.fill(0);
  for (let i = 0; i < used; i++) into[i & 3] += list[i] * 4 / used;
}

// The corners of all triangles of a sphere with radius 1.
function ballTriangles(rows, columns) {
  const at = (i, j) => {
    const a = Math.PI * i / rows, b = 2 * Math.PI * j / columns;
    return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
  };
  const corners = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
    const p = at(i, j), q = at(i + 1, j), s = at(i + 1, j + 1), t = at(i, j + 1);
    corners.push(p, q, s, p, s, t);
  }
  return corners;
}
