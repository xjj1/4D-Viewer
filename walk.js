"use strict";

// Being inside a shape: floating through its cells, which are empty spaces framed
// by the edges. A visitor is a point in 4D that stays within the cells, and light
// stays within them too. Two cells meet at an angle in 4D, but that cannot be
// noticed from inside: at the face between them, the direction that leads out of
// the old cell simply becomes the one that leads into the new cell, and the
// directions along the face stay the same. The shaders in renderer.js follow
// lines of sight by the same rule.

const MOVE_SPEED = 1;
const TURN_SPEED = 1.6;

const mix4 = (p, q, a, b) => [p[0] * a + q[0] * b, p[1] * a + q[1] * b, p[2] * a + q[2] * b, p[3] * a + q[3] * b];
// The cells of a convex shape, enlarged so that the closest face is 1 away from
// the middle of its cell. doors: the faces, which lead to other cells.
function makeRooms(vertices, cells) {
  const own = cells.map((faces) => [...new Set(faces.flat())]);
  const middle = own.map((ids) => middleOf(ids.map((i) => vertices[i])));
  const rooms = cells.map((faces, c) => ({ centre: middle[c], doors: [], corners: own[c].map((i) => vertices[i]) }));
  const waiting = new Map();
  cells.forEach((faces, c) => faces.forEach((face) => {
    const corners = face.map((i) => vertices[i]), at = middleOf(corners);
    // Straight out through this wall, staying within the space of the room.
    const along = [];
    let out = minus4(at, middle[c]);
    for (let k = 1; k < 3; k++) {
      let d = minus4(corners[k], corners[0]);
      for (const a of along) d = mix4(d, a, 1, -dot4(d, a));
      along.push(unit4(d));
    }
    for (const a of along) out = mix4(out, a, 1, -dot4(out, a));
    const door = { out: unit4(out), away: Math.hypot(...out), at };
    rooms[c].doors.push(door);
    const key = [...face].sort((a, b) => a - b).join();
    if (!waiting.has(key)) return waiting.set(key, { door, room: c });
    const other = waiting.get(key);
    Object.assign(door, { to: other.room, into: other.door.out.map((x) => -x) });
    Object.assign(other.door, { to: c, into: door.out.map((x) => -x) });
  }));

  const size = 1 / Math.min(...rooms.flatMap((r) => r.doors.map((d) => d.away)));
  for (const room of rooms) {
    room.centre = room.centre.map((x) => x * size);
    room.corners = room.corners.map((p) => p.map((x) => x * size));
    for (const door of room.doors) {
      door.at = door.at.map((x) => x * size);
      door.away *= size;
    }
  }
  return rooms;
}

// Plain painted balls to look at, one in every cell or in some of many cells.
// They hang off the middle, towards a corner.
const PAINTS = [[0.55, 0.2, 0.15], [0.2, 0.32, 0.5], [0.6, 0.48, 0.22], [0.25, 0.42, 0.25], [0.62, 0.6, 0.55], [0.4, 0.25, 0.4]];

// For the shader: 4 numbers in each of 4 texels for every cell, then every face
// and every corner.
function packRooms(rooms) {
  const list = [];
  let start = rooms.length, corner = start + rooms.reduce((t, r) => t + r.doors.length, 0);
  rooms.forEach((room, i) => {
    const ball = i > 0 && (rooms.length <= 24 || i % 4 === 1) ? 0.16 : 0;
    const hung = mix4(room.centre, unit4(minus4(room.corners[0], room.centre)), 1, 0.6);
    list.push(start, room.doors.length, ball, corner, ...PAINTS[(i * 5) % 6], room.corners.length, ...room.centre, ...hung);
    start += room.doors.length;
    corner += room.corners.length;
  });
  for (const room of rooms) for (const d of room.doors) list.push(...d.out.map((x) => x / d.away), ...d.into, d.away, d.to, 0, 0, 0, 0, 0, 0);
  for (const room of rooms) for (const p of room.corners) list.push(...p, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  return new Float32Array(list);
}

// What both kinds of walk share: a level view that can turn, and tilt.
function createVisitor(at, ahead, up) {
  const me = { at, ahead, up, right: [0, 0, 0, 0], pitch: 0 };
  return {
    me,
    gaze: () => mix4(me.ahead, me.up, Math.cos(me.pitch), Math.sin(me.pitch)),
    look(turn, tilt) {
      const c = Math.cos(turn), s = Math.sin(turn), ahead = mix4(me.ahead, me.right, c, s);
      me.right = mix4(me.right, me.ahead, c, -s);
      me.ahead = ahead;
      me.pitch = Math.min(1.45, Math.max(-1.45, me.pitch + tilt));
    },
    // Turns the whole view, by at most `most`, so that `goal` lies ahead.
    face(goal, most) {
      const c = Math.min(1, Math.max(-1, dot4(me.ahead, goal))), angle = Math.acos(c);
      if (angle < 1e-4) return angle;
      const side = unit4(mix4(goal, me.ahead, 1, -c)), a = Math.min(angle, most);
      for (const name of ["ahead", "up", "right"]) {
        const v = me[name], x = dot4(v, me.aheadBefore ||= [...me.ahead]), y = dot4(v, side);
        const turned = [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
        me[name] = v.map((n, k) => n + me.aheadBefore[k] * (turned[0] - x) + side[k] * (turned[1] - y));
      }
      me.aheadBefore = null;
      return angle - a;
    },
    // Keeps the three directions square to each other and to `out`, the direction
    // that leads out of the space. Stops rounding errors from adding up.
    tidy(out) {
      const done = [out];
      for (const name of ["ahead", "up", "right"]) {
        for (const d of done) me[name] = mix4(me[name], d, 1, -dot4(me[name], d));
        me[name] = unit4(me[name]);
        done.push(me[name]);
      }
    },
  };
}

// A direction square to all of these. With their order, it also sets which side
// is right: seen from outside the shape, all rooms have the same handedness.
function square(a, b, c) {
  const minor = (x, y, z) => a[x] * (b[y] * c[z] - b[z] * c[y]) - a[y] * (b[x] * c[z] - b[z] * c[x]) + a[z] * (b[x] * c[y] - b[y] * c[x]);
  return unit4([minor(1, 2, 3), -minor(0, 2, 3), minor(0, 1, 3), -minor(0, 1, 2)]);
}

function createWalk(rooms) {
  // The direction out of the whole shape, square to a cell.
  const outOf = rooms.map((room) => {
    let n = [...room.centre];
    const base = [];
    for (const d of room.doors) {
      let v = d.out;
      for (const b of base) v = mix4(v, b, 1, -dot4(v, b));
      if (base.length < 3 && Math.hypot(...v) > 1e-3) base.push(unit4(v));
    }
    for (const b of base) n = mix4(n, b, 1, -dot4(n, b));
    return unit4(n);
  });

  const first = rooms[0], front = first.doors[0];
  const level = [...first.doors].sort((a, b) => Math.abs(dot4(a.out, front.out)) - Math.abs(dot4(b.out, front.out)))[0];
  const up = unit4(mix4(level.out, front.out, 1, -dot4(level.out, front.out)));
  const visitor = createVisitor(mix4(first.centre, front.out, 1, -0.45), [...front.out], up);
  const { me } = visitor;
  me.right = square(outOf[0], me.up, me.ahead);
  Object.assign(me, { room: 0, crossed: 0, visits: rooms.map(() => 0), seen: new Set([0]) });
  let goal = null, atCentre = false;   // for walking alone

  // Returns what a direction becomes on the other side.
  function cross(door, direction) {
    const through = (v) => mix4(v, mix4(door.into, door.out, 1, -1), 1, dot4(v, door.out));
    for (const name of ["right", "up", "ahead"]) me[name] = through(me[name]);
    me.room = door.to;
    me.crossed++;
    me.visits[me.room]++;
    me.seen.add(me.room);
    goal = null;
    atCentre = false;
    visitor.tidy(outOf[me.room]);
    // Stay exactly within the new cell's space.
    const off = dot4(minus4(me.at, rooms[me.room].centre), outOf[me.room]);
    me.at = mix4(me.at, outOf[me.room], 1, -off);
    return through(direction);
  }

  // Straight on, exactly from face to face, as light goes.
  function step(direction, length) {
    for (let i = 0; i < 50; i++) {
      const { centre, doors } = rooms[me.room], from = minus4(me.at, centre);
      let first = null, way = length;
      for (const d of doors) {
        const towards = dot4(direction, d.out);
        if (towards < 1e-9) continue;
        const own = Math.max(0, (d.away - dot4(from, d.out)) / towards);
        if (own < way) { way = own; first = d; }
      }
      me.at = mix4(me.at, direction, 1, way);
      if (!first) return;
      length -= way;
      direction = cross(first, direction);
    }
  }

  // forward and sideways: -1 to 1. Looking up and moving takes you up.
  function go(forward, sideways, seconds) {
    const size = Math.hypot(forward, sideways);
    step(mix4(visitor.gaze(), me.right, forward / size, sideways / size), MOVE_SPEED * seconds * Math.min(1, size));
    goal = null;
    atCentre = true;
  }

  // Goes from the middle of a cell through the middle of a face, as straight on as
  // possible, but rather to cells it has seen less often.
  function wander(seconds) {
    visitor.look(0, -me.pitch * Math.min(1, 3 * seconds));
    const room = rooms[me.room];
    if (!goal) {
      const score = (d) => dot4(d.out, me.ahead) - 1.05 * me.visits[d.to];
      goal = room.doors.reduce((a, b) => (score(b) > score(a) + 1e-6 ? b : a));
    }
    const target = atCentre ? mix4(goal.at, goal.out, 1, 0.2) : room.centre;
    const way = minus4(target, me.at), far = Math.hypot(...way);
    if (!atCentre && far < 0.12) atCentre = true;
    const left = visitor.face(goal.out, TURN_SPEED * 0.7 * seconds);
    // Wait for the view to come round before going on.
    const speed = MOVE_SPEED * 0.8 * (atCentre ? Math.max(0, 1 - left * 1.2) : 1);
    if (far > 1e-6 && speed > 0) step(way.map((x) => x / far), Math.min(far, speed * seconds));
  }

  return { ...visitor, rooms, go, wander };
}

// The hypersphere is curved evenly, so every point is alike and there are no
// edges. Going straight on leads round it and back. Points are directions from
// its centre, and all lengths are angles.
function createFloat() {
  const visitor = createVisitor(unit4([1, 0.35, 0.2, 0.1]), unit4([-0.1, 0, 0, 1]), [0, 0, 1, 0]), { me } = visitor;
  me.right = square(me.at, me.up, me.ahead);
  visitor.tidy(me.at);
  function step(direction, angle) {
    const from = me.at, c = Math.cos(angle), s = Math.sin(angle);
    for (const name of ["right", "up", "ahead"]) {
      const along = dot4(me[name], direction);
      me[name] = me[name].map((x, k) => x + along * (direction[k] * (c - 1) - from[k] * s));
    }
    me.at = unit4(mix4(from, direction, c, s));
    visitor.tidy(me.at);
  }
  return {
    ...visitor,
    go(forward, sideways, seconds) {
      const size = Math.hypot(forward, sideways);
      step(mix4(visitor.gaze(), me.right, forward / size, sideways / size), 0.5 * seconds * Math.min(1, size));
    },
    wander(seconds) {
      visitor.look(0.05 * seconds, -me.pitch * Math.min(1, 3 * seconds));
      step(me.ahead, 0.35 * seconds);
    },
  };
}

// Things to look at in the hypersphere: balls at the 24 corners of a 24-cell.
function sphereBalls() {
  const list = [];
  for (let a = 0; a < 4; a++) for (const x of [1, -1]) list.push([0, 1, 2, 3].map((k) => (k === a ? x : 0)));
  for (let n = 0; n < 16; n++) list.push([0, 1, 2, 3].map((k) => (n >> k & 1 ? 0.5 : -0.5)));
  return new Float32Array(list.flat());
}
