"use strict";

// A human with a real 4D body. A 3D body is filled by balls that touch its skin
// from inside. Here each of them is a 4D ball with the same radius, so every part
// is as thick in the fourth direction as it is in ours, and cutting through the
// middle gives exactly the usual figure. It can also be broken into shards that
// tumble into a heap. The model is in human-data.js.

const SHARDS = 220;

// The same "random" numbers every time.
function dice(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const LEVELS = 26;                                // contour lines from feet to head
const SKINS = [-Math.PI / 3, 0, Math.PI / 3];     // which parts of the 4D skin to draw

const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p) => { const n = Math.hypot(...p) || 1; return p.map((x) => x / n); };

// The usual 3D skin: places, directions out of it, and thickness below it.
function unpack({ points, radii, faces }, sides) {
  const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
  const packed = new Int16Array(bytes(points)), corners = new Uint16Array(bytes(faces));
  const place = Array.from({ length: packed.length / 3 }, (_, i) => [0, 1, 2].map((k) => packed[i * 3 + k] / HUMAN.scale));
  const loops = Array.from({ length: corners.length / sides }, (_, i) => [...corners.subarray(i * sides, (i + 1) * sides)]);
  const out = place.map(() => [0, 0, 0]);
  for (const loop of loops) {
    const [a, b, c, d = loop[0]] = loop;
    const n = cross(minus(place[c], place[a]), minus(place[d], place[b]));
    for (const i of loop) for (let k = 0; k < 3; k++) out[i][k] += n[k];
  }
  return { place, loops, out: out.map(unit), radius: Array.from(new Uint16Array(bytes(radii)), (r) => r / HUMAN.scale) };
}

// Around the ball that touches the skin at p: 0 is p itself, a quarter turn either
// way leads to the ball's furthest points in w.
function around(p, out, radius, angle) {
  const inward = radius * (1 - Math.cos(angle));
  return [p[0] - out[0] * inward, p[1] - out[1] * inward, p[2] - out[2] * inward, radius * Math.sin(angle)];
}

// The whole 4D skin, for the slices.
function humanSolid() {
  const { place, loops, out, radius } = unpack(HUMAN.coarse, 3);
  const steps = 6, vertices = [], normals = [], cells = [];
  place.forEach((p, i) => {
    for (let s = 0; s <= steps; s++) {
      const angle = Math.PI * (s / steps - 0.5), c = Math.cos(angle);
      vertices.push(around(p, out[i], radius[i], angle));
      normals.push([out[i][0] * c, out[i][1] * c, out[i][2] * c, Math.sin(angle)]);
    }
  });
  for (const loop of loops) for (let s = 0; s < steps; s++) {
    const [a, b, c] = loop.map((i) => i * (steps + 1) + s);
    cells.push([[a, b, c], [a + 1, b + 1, c + 1], [a, b, b + 1, a + 1], [b, c, c + 1, b + 1], [c, a, a + 1, c + 1]]);
  }
  return { vertices, normals, cells };
}

function humanFigure() {
  const { place, loops: quads, out, radius } = unpack(HUMAN, 4);
  // Smooth shading needs two directions along the skin at every point.
  const slope = out.map((n) => {
    const u = unit(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n));
    return [...u, 0, ...cross(n, u), 0];
  });

  // Each shard is everything nearest to one of some evenly spread points.
  const middles = quads.map((q) => [0, 1, 2].map((k) => q.reduce((t, i) => t + place[i][k], 0) / 4));
  const nearest = middles.map(() => Infinity), shardOf = middles.map(() => 0);
  let next = 0;
  for (let s = 0; s < SHARDS; s++) {
    const seed = middles[next];
    let far = -1;
    middles.forEach((m, i) => {
      const d = (m[0] - seed[0]) ** 2 + (m[1] - seed[1]) ** 2 + (m[2] - seed[2]) ** 2;
      if (d < nearest[i]) {
        nearest[i] = d;
        shardOf[i] = s;
      }
      if (nearest[i] > far) {
        far = nearest[i];
        next = i;
      }
    });
  }

  // Contour lines, like the ones for height on a map.
  const heights = place.map((p) => p[1]), low = Math.min(...heights), gap = (Math.max(...heights) - low) / LEVELS;
  const contours = (quad) => {
    const found = [];
    for (const corners of [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]]) {
      const level = corners.map((i) => (heights[i] - low) / gap - 0.5);
      for (let n = Math.ceil(Math.min(...level)); n < Math.max(...level); n++) {
        const ends = [];
        corners.forEach((i, k) => {
          const j = corners[(k + 1) % 3], a = level[k], b = level[(k + 1) % 3];
          if (a >= n === b >= n) return;
          const t = (n - a) / (b - a), mix = (p, q) => p.map((x, m) => x + (q[m] - x) * t);
          ends.push([mix(place[i], place[j]), mix(out[i], out[j]), radius[i] + (radius[j] - radius[i]) * t]);
        });
        if (ends.length === 2) found.push(ends);
      }
    }
    return found;
  };

  // Shards get their own copies of shared points.
  const vertices = [], slopes = [], faces = [], edges = [], starts = [];
  const none = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let s = 0; s < SHARDS; s++) {
    starts.push(vertices.length);
    const own = quads.filter((_, n) => shardOf[n] === s), lines = own.flatMap(contours);
    for (const angle of SKINS) {
      const known = new Map();
      for (const q of own) {
        faces.push(q.map((i) => {
          if (!known.has(i)) {
            known.set(i, vertices.push(around(place[i], out[i], radius[i], angle)) - 1);
            slopes.push(slope[i]);
          }
          return known.get(i);
        }));
      }
      for (const line of lines) {
        edges.push(line.map(([p, n, r]) => vertices.push(around(p, n, r, angle)) - 1));
        slopes.push(none, none);
      }
    }
  }
  starts.push(vertices.length);
  return { vertices, slopes, faces, edges, starts };
}

// Moves the shards. rest and moved: { points, slopes } as flat arrays, unbroken
// and to be filled in. amount: 0 is whole, 1 is a heap on the floor.
function fallApart(starts, rest, moved, amount) {
  const { points, slopes } = rest;
  let floor = Infinity, top = -Infinity;
  for (let i = 1; i < points.length; i += 4) {
    floor = Math.min(floor, points[i]);
    top = Math.max(top, points[i]);
  }
  const random = dice(4);
  for (let s = 0; s + 1 < starts.length; s++) {
    const from = starts[s], to = starts[s + 1], c = [0, 0, 0, 0];
    for (let i = from; i < to; i++) for (let k = 0; k < 4; k++) c[k] += points[i * 4 + k] / (to - from);
    const r = Array.from({ length: 8 }, random);

    // It crumbles from the head down.
    const delay = 0.5 * (1 - (c[1] - floor) / (top - floor)) + 0.1 * r[0];
    const t = Math.min(1, Math.max(0, (amount - delay) / 0.4));
    const angle = 2 * Math.PI * r[1], spread = 0.15 + 0.5 * Math.sqrt(r[2]);
    const heap = floor + 0.02 + 0.3 * r[3] * (1 - spread);
    const shift = [
      (spread * Math.cos(angle) - c[0] * 0.5) * t,
      (heap - c[1]) * t * t,
      spread * Math.sin(angle) * t,
      (r[4] - 0.5) * 0.9 * t,
    ];

    // Turn in a plane with w, and in the plane of the two other directions.
    const a = Math.floor(r[5] * 3), b = (a + 1) % 3, d = (a + 2) % 3;
    const one = (r[6] - 0.5) * 9 * t, two = (r[7] - 0.5) * 9 * t;
    const c1 = Math.cos(one), s1 = Math.sin(one), c2 = Math.cos(two), s2 = Math.sin(two);
    const p = [0, 0, 0, 0];
    const turn = (list, at, into, centre, move) => {
      for (let k = 0; k < 4; k++) p[k] = list[at + k] - (centre ? centre[k] : 0);
      const x = p[a], y = p[b], z = p[d], w = p[3];
      p[a] = c1 * x - s1 * w;
      p[3] = s1 * x + c1 * w;
      p[b] = c2 * y - s2 * z;
      p[d] = s2 * y + c2 * z;
      for (let k = 0; k < 4; k++) into[at + k] = p[k] + (centre ? centre[k] + move[k] : 0);
    };
    for (let i = from; i < to; i++) {
      turn(points, i * 4, moved.points, c, shift);
      turn(slopes, i * 8, moved.slopes);
      turn(slopes, i * 8 + 4, moved.slopes);
    }
  }
}
