"use strict";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Four colours each, from far in w to near in w.
const PALETTES = {
  Spectrum: ["#2f5bff", "#12c4b0", "#ffc53d", "#ff5a3c"],
  Ember: ["#3b2a9e", "#b0308a", "#ff6a3d", "#ffd98a"],
  Ice: ["#1d3fa8", "#2f8fe0", "#7fe0e8", "#f4fbff"],
  Aurora: ["#2436b8", "#10b38a", "#a4e356", "#f26fd8"],
  Neon: ["#00d9ff", "#6d4bff", "#ff2fae", "#ffee4a"],
  Mono: ["#2b2b2b", "#6e6e6e", "#b4b4b4", "#ffffff"],
};
const EYE_W = 2.2;            // viewer distance along w (4D -> 3D)
const EYE_Z = 3.2;              // viewer distance along z (3D -> 2D)
const SPIN_SPEED = 0.45;      // radians per second

// ---------- 4D maths ----------

const identity = () => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];

// Turn the whole orientation in the plane of axes a and b, as seen on screen.
// A positive angle carries the +b side of the object towards +a.
function rotate(m, a, b, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let k = 0; k < 4; k++) {
    const p = m[a][k], q = m[b][k];
    m[a][k] = c * p + s * q;
    m[b][k] = c * q - s * p;
  }
}

// Gram-Schmidt: stops rounding errors from slowly skewing the object.
function orthonormalise(m) {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < i; j++) {
      const d = m[i].reduce((t, v, k) => t + v * m[j][k], 0);
      for (let k = 0; k < 4; k++) m[i][k] -= d * m[j][k];
    }
    const n = Math.hypot(...m[i]);
    for (let k = 0; k < 4; k++) m[i][k] /= n;
  }
}

const distance = (p, q) => Math.hypot(...p.map((v, i) => v - q[i]));

function shortestEdges(vertices) {
  const pairs = [];
  let min = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = distance(vertices[i], vertices[j]);
      if (d < 1e-9) continue;
      pairs.push([i, j, d]);
      min = Math.min(min, d);
    }
  }
  return pairs.filter((p) => p[2] <= min * 1.001).map(([i, j]) => [i, j]);
}

// Faces as lists of vertex indices: every triangle of edges, or if there are
// none, every flat four-sided loop.
function findFaces(vertices, edges) {
  const near = vertices.map(() => new Set());
  for (const [i, j] of edges) {
    near[i].add(j);
    near[j].add(i);
  }
  const triangles = [], quads = [];
  for (const [i, j] of edges) {
    for (const k of near[i]) if (k > Math.max(i, j) && near[j].has(k)) triangles.push([i, j, k]);
  }
  if (triangles.length) return triangles;
  for (let a = 0; a < vertices.length; a++) {
    const next = [...near[a]].filter((n) => n > a);
    for (const b of next) for (const d of next) {
      if (b >= d) continue;
      for (const c of near[b]) {
        if (c > a && near[d].has(c) && isFlat([a, b, c, d].map((i) => vertices[i]))) quads.push([a, b, c, d]);
      }
    }
  }
  return quads;
}

function isFlat([a, b, c, d]) {
  const minus = (p, q, t = 1) => p.map((v, i) => v - q[i] * t);
  const dot = (p, q) => p.reduce((t, v, i) => t + v * q[i], 0);
  const u = minus(b, a);
  let v = minus(d, a);
  v = minus(v, u, dot(v, u) / dot(u, u));
  let rest = minus(c, a);
  rest = minus(rest, u, dot(rest, u) / dot(u, u));
  if (dot(v, v) > 1e-12) rest = minus(rest, v, dot(rest, v) / dot(v, v));
  return dot(rest, rest) < 1e-6 * dot(u, u);
}

// Gives a function that moves a point so that these vertices are centred on the
// origin and the furthest one is at distance 1.
function fitting(vertices) {
  const mid = [0, 1, 2, 3].map((k) => vertices.reduce((t, v) => t + v[k], 0) / vertices.length);
  const r = Math.max(...vertices.map((v) => distance(v, mid))) || 1;
  return (v) => v.map((x, k) => (x - mid[k]) / r);
}

// ---------- State ----------

let selected = 0;
let points = [];
let edges = [];
let faces = [];
let shape = null;              // the same as flat arrays, for the renderer
const look = { ramp: [], glow: 0.5, faces: 0.35, lines: 1, smooth: false, slice: false, bubbles: false, floor: true };
let orientation = identity();
let zoom = 1;
let pan = [0, 0];
let mode = "3d";
let glide = null;             // leftover drag motion after release
const spinning = new Set(["XW"]);   // chosen planes
let spinOn = !reducedMotion;
const pointers = new Map();
let rightReleased = -Infinity; // when a right-button drag last ended

// The slice view. `slicer` is made when first needed for a shape.
let slicer = null;
let slicerSource = null;       // what to make it from
let position = 0;              // where our space cuts the object, from -1 to 1
let sweeping = !reducedMotion;
let sweepTime = 0;

// The bubble view: made when first needed for a shape, null if it has none.
let wantBubbles = false;
let bubbles;

// Being inside a shape. null when not inside, see walk.js.
let walk = null;
let plan = null;               // its rooms, as sent to the graphics card
let alone = false;             // walking by itself
const keys = new Set();        // keys held down

// Flat-sided shapes can be folded out into 3D.
let net = null;                // made when first needed for a shape
let unfolded = 0;              // from 0 to 1
let folding = false;           // moving by itself
let foldTime = 0;
let resting = null;            // the unbroken human, while it can fall apart
let spinBefore = null;         // the planes to go back to after folding up

function resetView() {
  orientation = identity();
  rotate(orientation, 0, 2, 0.5);
  rotate(orientation, 1, 2, -0.35);
  zoom = 1;
  pan = [0, 0];
  glide = null;
}

function setVertices(vertices, newEdges, newFaces, { slopes, cells, solid, smooth, corners = vertices.length } = {}) {
  const fit = fitting(vertices);
  points = vertices.map(fit);
  edges = newEdges;
  faces = newFaces;
  look.smooth = !!smooth;
  shape = {
    points: new Float32Array(points.flat()),
    edges: new Uint32Array(edges.flat()),
    triangles: new Uint32Array(faces.flatMap((f) => f.slice(2).flatMap((v, i) => [f[0], f[i + 1], v]))),
    slopes: slopes ? new Float32Array(slopes.flat()) : null,
    corners,
  };
  slicer = null;
  bubbles = undefined;
  slicerSource = { fit, cells, solid, corners };
  if (renderer) renderer.setShape(shape);
  $("counts").textContent = look.smooth ? `${points.length} points` : `${corners} vertices, ${edges.length} edges, ${faces.length} faces`;
}

let original = null;           // edges and faces of the selected object, unedited

// Shapes that list their own cells are not convex.
const canUnfold = (o) => !o.smooth && !o.cells;
const isHypersphere = (o) => o.shape === hypersphere;
const canEnter = (o) => canUnfold(o) || isHypersphere(o);

function showOriginal() {
  const o = OBJECTS[selected];
  const e = o.edges || shortestEdges(o.vertices);
  original = { edges: e, faces: o.faces || findFaces(o.vertices, e) };
  setVertices(o.vertices, original.edges, original.faces, o);
  resting = o.fall ? { points: shape.points.slice(), slopes: shape.slopes.slice() } : null;
}

// The human falls apart in place: only its points move.
function setFallen(amount) {
  const o = OBJECTS[selected];
  if (!unfolded && !shape.slopes) {   // it was edited
    showOriginal();
    showCoordinates();
  }
  if (!unfolded) slicer = null;   // shards are skin only, so they are cut differently
  unfolded = amount;
  $("unfold").value = amount;
  o.fall(o.starts, resting, shape, amount);
  if (slicer) slicer.move(shape.points);
  bubbles = undefined;
  if (renderer) renderer.movePoints(shape);
}

function stopFolding() {
  folding = $("folding").checked = false;
}

function selectObject(i) {
  selected = i;
  forgetSpeed();
  const o = OBJECTS[i];
  if (o.shape && !o.vertices) Object.assign(o, o.shape());
  leaveRooms();
  $("enter").hidden = !canEnter(o);
  setUnfolded(0);
  stopFolding();
  net = null;
  $("unfolding").hidden = !canUnfold(o) && !o.fall;
  $("unfoldName").textContent = o.fall ? "Crumble" : "Unfold";
  $("foldingName").textContent = o.fall ? "Fall apart by itself" : "Fold and unfold by itself";
  showOriginal();
  $("note").textContent = o.note || "";
  showCoordinates();
  showError("");
  [...$("objects").children].forEach((b, k) => b.setAttribute("aria-pressed", k === i));
}

// ---------- Inside a shape ----------

function enterRooms() {
  const o = OBJECTS[selected];
  $("slice").checked = $("bubbles").checked = false;
  showView();
  stopFolding();
  setUnfolded(0);
  glide = null;
  keys.clear();
  if (isHypersphere(o)) {
    walk = createFloat();
    plan = null;
  } else {
    const fitted = o.vertices.map(fitting(o.vertices)), rooms = makeRooms(fitted, findCells(fitted, original.faces));
    walk = createWalk(rooms);
    plan = packRooms(rooms);
  }
  if (renderer) renderer.setInside(plan, sphereBalls());
  alone = !reducedMotion;
  forgetSpeed();
  describeRooms();
  showRooms();
}

function leaveRooms() {
  if (!walk) return;
  walk = null;
  forgetSpeed();
  showRooms();
}

function describeRooms() {
  const { rooms } = walk, loop = rooms && { 8: 4, 24: 6, 120: 10 }[rooms.length];
  $("aboutRooms").textContent = !rooms
    ? "This space is curved evenly and has no edges, only a few balls to look at. Things look smaller up to a quarter of the way round, and then larger again. Light that meets nothing goes all the way round, so you see your own back, spread over the whole background."
    : `You float through the ${rooms.length} cells. They are empty, and only the edges of the shape are there, as thin beams. Light goes straight on from cell to cell, as you do.`
      + (loop ? ` After ${loop} cells straight on it is back, so you can see yourself from behind.` : "")
      + " Along the edges a part of ordinary space is missing. That is why things behind them can appear twice.";
}

function showRooms() {
  $("enter").textContent = walk ? "Go outside" : "Go inside";
  $("legend").hidden = !!walk || $("slice").checked;
  $("walking").hidden = !walk;
  showSpin();
}

function drawRooms() {
  const { me } = walk, half = 0.75, wide = width / height;
  const lens = wide > 1 ? [half * wide, half] : [half, half / wide];
  const top = mix4(me.up, me.ahead, Math.cos(me.pitch), -Math.sin(me.pitch));
  renderer.drawInside(me, walk.gaze(), top, lens, look);
}

function moveInside(seconds) {
  const held = (...names) => names.some((n) => keys.has(n)) ? 1 : 0;
  const forward = held("w", "arrowup") - held("s", "arrowdown"), sideways = held("d") - held("a");
  const turning = held("arrowright", "e") - held("arrowleft", "q");
  if (forward || sideways || turning) {
    if (alone) {
      alone = false;
      showSpin();
    }
    if (turning) walk.look(turning * TURN_SPEED * seconds, 0);
    if (forward || sideways) walk.go(forward, sideways, seconds);
  } else if (alone && !pointers.size) walk.wander(seconds);
}

function setUnfolded(amount) {
  if (amount === unfolded) return;
  if (amount && OBJECTS[selected].fall) return setFallen(amount);
  if (!unfolded) {
    // Face the 3D space it opens into, and turn only in 3D, or it looks squashed.
    spinBefore = [...spinning];
    setSpin(["XZ"]);
    const { zoom: z, pan: p } = { zoom, pan };
    resetView();
    zoom = z;
    pan = p;
    // It unfolds from its original coordinates, so drop any edits.
    showCoordinates();
    showError("");
  }
  unfolded = amount;
  $("unfold").value = amount;
  const o = OBJECTS[selected];
  if (amount) {
    if (!net) {
      const fitted = o.vertices.map(fitting(o.vertices));
      net = makeNet(fitted, findCells(fitted, original.faces));
    }
    setVertices(net.place(amount), net.edges, net.faces, net);
    $("counts").textContent = `${net.cells.length} cells, joined by ${net.cells.length - 1} hinges`;
    return;
  }
  if (spinBefore) setSpin(spinBefore);
  spinBefore = null;
  showOriginal();
}

// Curved shapes have tens of thousands of lines here, slow for the browser to
// lay out, so the text is only made while the editor is open.
function showCoordinates() {
  $("coords").value = !$("editor").open ? "" : OBJECTS[selected].vertices
    .map((v) => "[" + v.map((x) => +x.toFixed(7)).join(", ") + "]").join(",\n");
}

function showError(text) {
  $("error").textContent = text;
  $("coords").setAttribute("aria-invalid", !!text);
}

// ---------- Drawing ----------

let renderer = null;
let width = 0, height = 0;
let screenScale = 0;           // the devicePixelRatio the picture was made for

// ---------- Quality ----------

// Auto starts high and goes down while the picture is too slow. It aims for 30
// frames per second, not 60, because browsers limit it to 30 to save a battery.
const TOO_SLOW = 36;           // milliseconds for one frame
let autoQuality = true;
let quality = 0;               // which of QUALITY
let frameTimes = [];
let slowSpells = 0;
let retry = { allowed: false, since: 0 };
const failures = QUALITY.map(() => 0);

function setQuality(level) {
  quality = level;
  frameTimes = [];
  slowSpells = 0;
  retry.since = performance.now();
  bubbles = undefined;
  if (renderer) {
    renderer.setQuality(QUALITY[level]);
    resize();
  }
  showQuality();
}

function showQuality() {
  $("quality").value = autoQuality ? "auto" : quality;
  $("quality").options[0].textContent = autoQuality ? `Auto (now ${QUALITY[quality].name.toLowerCase()})` : "Auto";
}

function watchSpeed(time) {
  if (!autoQuality || !renderer) return;
  frameTimes.push(time);
  if (frameTimes.length < 5 || frameTimes.reduce((a, b) => a + b) < 700) return;
  // The middle value, so that a single hiccup does not count.
  const usual = frameTimes.sort((a, b) => a - b)[frameTimes.length >> 1];
  frameTimes = [];
  slowSpells = usual > TOO_SLOW ? slowSpells + 1 : 0;
  if (slowSpells && quality < QUALITY.length - 1 && (slowSpells > 1 || usual > 120)) {
    failures[quality]++;
    retry.allowed = false;
    setQuality(quality + 1);
  } else if (!slowSpells && retry.allowed && quality > 0 && failures[quality - 1] < 2 && performance.now() - retry.since > 4000) {
    setQuality(quality - 1);   // another object may be lighter
  }
}

// The object or the view changed, so earlier times say nothing about it.
function forgetSpeed() {
  frameTimes = [];
  slowSpells = 0;
  retry = { allowed: true, since: performance.now() };
}
document.addEventListener("visibilitychange", () => { frameTimes = []; });

function startRenderer() {
  try {
    renderer = createRenderer(canvas);
  } catch (e) {
    console.error(e);
    renderer = null;
  }
  $("unsupported").hidden = !!renderer;
  if (renderer) {
    if (autoQuality && renderer.software) quality = QUALITY.length - 1;
    renderer.setQuality(QUALITY[quality]);
  }
  showQuality();
}

function resize() {
  const box = canvas.getBoundingClientRect();
  screenScale = window.devicePixelRatio;
  const dpr = Math.min(QUALITY[quality].pixels, screenScale || 1);
  width = Math.max(1, box.width);
  height = Math.max(1, box.height);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  if (renderer) renderer.resize(canvas.width, canvas.height);
}

function makeSlicer() {
  const { fit, cells, solid } = slicerSource;
  if (solid && !(resting && unfolded)) {
    const s = solid();
    return createSlicer({ ...s, vertices: (s.vertices || []).map(fit) });
  }
  if (!faces.length) return createSlicer({ vertices: points, dots: edges });
  if (look.smooth) return createSlicer({ vertices: points, lines: faces });
  return createSlicer({ vertices: points, cells: cells || findCells(points, faces), lines: faces, dots: edges });
}

// Whether the whole object lies in our space, like the tesseract's flat cross.
// There is nothing to cut then: its slice is the object itself.
function liesInSlice() {
  const [a, b, c, d] = orientation[3];
  const p = shape.points;
  for (let i = 0; i < p.length; i += 4) {
    if (Math.abs(a * p[i] + b * p[i + 1] + c * p[i + 2] + d * p[i + 3] - position) >= 0.01) return false;
  }
  return true;
}

function draw() {
  if (!renderer) return;
  if (walk) return drawRooms();
  look.slice = $("slice").checked && !liesInSlice();
  if (look.slice) {
    if (!slicer) {
      slicer = makeSlicer();
      if (resting && unfolded) slicer.move(shape.points);
    }
    renderer.setSlice(slicer(orientation, position));
  }
  if (wantBubbles && bubbles === undefined) {
    // Moving pieces pass the centre all the time, so they have no bubbles.
    bubbles = OBJECTS[selected].fall || unfolded ? null : makeBubbles(shape, look.smooth, QUALITY[quality].bubbles);
    if (bubbles) renderer.setBubbles(bubbles);
    $("noBubbles").hidden = !!bubbles;
  }
  look.bubbles = wantBubbles && !!bubbles;
  const unit = Math.min(width, height) * 0.27 * zoom;
  const view = {
    turn: [0, 1, 2, 3].flatMap((column) => orientation.map((row) => row[column])),
    scale: [2 * unit / width, 2 * unit / height],
    pan: [2 * pan[0] / width, -2 * pan[1] / height],
    eyeW: EYE_W,
    eyeZ: EYE_Z,
  };
  renderer.draw(view, look);
}

// The graphics card can drop the page's context, for example after sleep.
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  renderer = null;
  // It can also happen when the card takes too long, so ask less of it.
  if (autoQuality) setQuality(Math.min(quality + 1, QUALITY.length - 1));
});
canvas.addEventListener("webglcontextrestored", () => {
  startRenderer();
  if (renderer) renderer.setShape(shape);
  bubbles = undefined;
  if (renderer && walk) renderer.setInside(plan, sphereBalls());
  resize();
});

let last = performance.now();
function frame(now) {
  watchSpeed(now - last);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (window.devicePixelRatio !== screenScale) resize();   // moved to another screen
  if (walk) {
    moveInside(dt);
    draw();
    return requestAnimationFrame(frame);
  }
  if (!pointers.size) {
    if (spinOn) for (const plane of spinning) {
      rotate(orientation, "XYZW".indexOf(plane[0]), "XYZW".indexOf(plane[1]), SPIN_SPEED * dt);
    }
    if (glide) {
      turn(glide.dx * dt, glide.dy * dt, glide.axis);
      const fade = Math.exp(-4 * dt);
      glide.dx *= fade;
      glide.dy *= fade;
      if (Math.hypot(glide.dx, glide.dy) < 3) glide = null;
    }
  }
  if ($("slice").checked && sweeping) {
    sweepTime += dt * 0.5;
    position = Math.sin(sweepTime);
    $("position").value = position;
  }
  if (folding) {
    foldTime += dt;
    // Opens and closes, with a rest at both ends.
    const x = Math.min(1, Math.max(0, 0.5 - 0.7 * Math.cos(foldTime * 0.5)));
    setUnfolded(Math.max(0.001, x * x * (3 - 2 * x)));
  }
  orthonormalise(orientation);
  draw();
  requestAnimationFrame(frame);
}

// ---------- Dragging ----------

// Horizontal movement turns x, vertical turns y, against depth axis z (2) or w (3).
function turn(dx, dy, axis) {
  const perPixel = 1 / (Math.min(width, height) * 0.3);
  rotate(orientation, 0, axis, dx * perPixel);
  rotate(orientation, 1, axis, -dy * perPixel);
}

const setZoom = (z) => { zoom = Math.min(5, Math.max(0.3, z)); };

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, right: e.button === 2 });
  glide = null;
  canvas.classList.add("dragging");
});

canvas.addEventListener("pointermove", (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;

  if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
    const before = Math.hypot(p.x - other.x, p.y - other.y);
    const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (walk) walk.go(Math.sign(after - before), 0, Math.min(0.1, Math.abs(after - before) * 0.006));
    else if (before > 0) setZoom(zoom * after / before);
    glide = null;
  } else if (pointers.size === 1 && walk) {
    // Drag the view, as if turning your head.
    walk.look(-dx * 0.0035, dy * 0.0035);
  } else if (pointers.size === 1) {
    const in4d = mode === "4d" || e.shiftKey || p.right;
    if (mode === "move" && !in4d) {
      pan[0] += dx;
      pan[1] += dy;
    } else {
      const axis = in4d ? 3 : 2;
      turn(dx, dy, axis);
      const dt = Math.max(0.008, (e.timeStamp - p.t) / 1000);
      glide = { dx: dx / dt, dy: dy / dt, axis };
    }
  }
  p.x = e.clientX;
  p.y = e.clientY;
  p.t = e.timeStamp;
});

function release(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  if (p.right) rightReleased = performance.now();
  // No glide if the pointer was held still before letting go.
  if (reducedMotion || e.timeStamp - p.t > 60) glide = null;
  if (!pointers.size) canvas.classList.remove("dragging");
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("lostpointercapture", release);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
// A right-button drag can end outside the canvas.
document.addEventListener("contextmenu", (e) => { if (performance.now() - rightReleased < 200) e.preventDefault(); });
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const pixels = [1, 33, 600][e.deltaMode];   // some browsers count in lines or pages
  if (walk) walk.go(-Math.sign(e.deltaY), 0, Math.min(0.25, Math.abs(e.deltaY * pixels) * 0.0015));
  else setZoom(zoom * Math.exp(-e.deltaY * pixels * 0.001));
}, { passive: false });

// Inside a shape, keys work wherever the focus is, except in the panel's fields.
const walkKeys = ["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"];
document.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  if (!walk || !walkKeys.includes(key) || e.ctrlKey || e.altKey || e.metaKey || e.target.closest("input:not([type=checkbox]), select, textarea")) return;
  e.preventDefault();
  keys.add(key);
});
document.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => keys.clear());

canvas.addEventListener("keydown", (e) => {
  if (walk) return;
  const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
  if (!step) return;
  e.preventDefault();
  if (mode === "move" && !e.shiftKey) {
    pan[0] += step[0];
    pan[1] += step[1];
  } else {
    turn(...step, mode === "4d" || e.shiftKey ? 3 : 2);
  }
});

// ---------- Controls ----------

function addButton(parent, label, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => onClick(b));
  $(parent).append(b);
  return b;
}

OBJECTS.forEach((o, i) => addButton("objects", o.name, () => selectObject(i)));

function showSpin() {
  for (const b of $("planes").children) b.setAttribute("aria-pressed", spinning.has(b.textContent));
  if (walk) $("spin").textContent = alone ? "Stop floating" : "Float by itself";
  else $("spin").textContent = spinOn && spinning.size ? "Stop spinning" : "Start spinning";
}

function setSpin(planes) {
  spinning.clear();
  for (const plane of planes) spinning.add(plane);
  showSpin();
}

for (const plane of ["XY", "XZ", "YZ", "XW", "YW", "ZW"]) {
  addButton("planes", plane, () => {
    // Choosing a plane also starts it, so the click always shows something.
    if (!spinning.delete(plane)) {
      spinning.add(plane);
      spinOn = true;
    }
    spinBefore = null;   // keep this choice when the tesseract folds up
    showSpin();
  });
}

$("spin").addEventListener("click", () => {
  if (walk) {
    alone = !alone;
    return showSpin();
  }
  spinOn = !(spinOn && spinning.size);
  if (spinOn && !spinning.size) spinning.add("XW");
  if (!spinOn) glide = null;
  showSpin();
});
showSpin();

for (const [key, label] of [["3d", "Turn in 3D"], ["4d", "Turn in 4D"], ["move", "Move"]]) {
  addButton("modes", label, (b) => {
    mode = key;
    for (const x of $("modes").children) x.setAttribute("aria-pressed", x === b);
  }).setAttribute("aria-pressed", key === mode);
}

for (const [name, colours] of Object.entries(PALETTES)) {
  addButton("palettes", name, (b) => {
    look.ramp = colours.flatMap(hexToLinear);
    $("ramp").style.background = `linear-gradient(90deg, ${colours.join(", ")})`;
    for (const x of $("palettes").children) x.setAttribute("aria-pressed", x === b);
  });
}
$("palettes").firstChild.click();

// Only the picture fills the screen, without the panel.
$("full").hidden = !document.fullscreenEnabled;
$("full").addEventListener("click", () => {
  const change = document.fullscreenElement ? document.exitFullscreen() : document.querySelector("main").requestFullscreen();
  change.catch(() => {});   // the browser may refuse
});
document.addEventListener("fullscreenchange", () => {
  $("full").title = document.fullscreenElement ? "Leave full screen" : "Full screen";
  $("full").setAttribute("aria-label", $("full").title);
});

$("quality").addEventListener("change", () => {
  autoQuality = $("quality").value === "auto";
  if (autoQuality) failures.fill(0);
  setQuality(!autoQuality ? +$("quality").value : renderer && renderer.software ? QUALITY.length - 1 : 0);
});

$("floor").checked = look.floor;
$("floor").addEventListener("change", () => { look.floor = $("floor").checked; });

for (const key of ["glow", "faces", "lines"]) {
  $(key).value = look[key];
  $(key).addEventListener("input", () => { look[key] = +$(key).value; });
}

$("slice").checked = false;
$("sweep").checked = sweeping;
function showView() {
  if ($("slice").checked || $("bubbles").checked) leaveRooms();
  const slicing = $("slice").checked;
  forgetSpeed();
  wantBubbles = $("bubbles").checked;
  $("slicing").hidden = !slicing;
  $("legend").hidden = slicing;
  $("bubbling").hidden = !wantBubbles;
}
$("bubbles").checked = false;
// Only one of the two at a time.
for (const [id, other] of [["slice", "bubbles"], ["bubbles", "slice"]]) {
  $(id).addEventListener("change", () => {
    if ($(id).checked) $(other).checked = false;
    showView();
  });
}

$("enter").addEventListener("click", () => (walk ? leaveRooms() : enterRooms()));

$("unfold").value = 0;
$("unfold").addEventListener("input", () => {
  leaveRooms();
  stopFolding();
  setUnfolded(+$("unfold").value);
});
$("folding").checked = false;
$("folding").addEventListener("change", () => {
  leaveRooms();
  folding = $("folding").checked;
  if (!folding && unfolded < 0.0025) setUnfolded(0);   // as good as closed
  // Carry on from where it is: undo the smoothing, then the wave.
  const x = 0.5 - Math.sin(Math.asin(1 - 2 * unfolded) / 3);
  foldTime = Math.acos((0.5 - x) / 0.7) / 0.5;
});
$("sweep").addEventListener("change", () => {
  sweeping = $("sweep").checked;
  sweepTime = Math.asin(position);   // carry on from where it is
});
$("position").addEventListener("input", () => {
  position = +$("position").value;
  sweeping = $("sweep").checked = false;
});

$("reset").addEventListener("click", () => (walk ? enterRooms() : resetView()));
// Opening shows the original coordinates, so make the picture match them.
$("editor").addEventListener("toggle", () => { if ($("editor").open) selectObject(selected); });
$("restore").addEventListener("click", () => selectObject(selected));

$("coords").addEventListener("input", () => {
  leaveRooms();
  const count = OBJECTS[selected].vertices.length;
  stopFolding();
  let list;
  try {
    list = JSON.parse("[" + $("coords").value.trim().replace(/,$/, "") + "]");
  } catch {
    return showError("Can't read this yet. Use one [x, y, z, w] per line, separated by commas.");
  }
  // Also accept a complete pasted array: [[...], [...]]
  if (list.length === 1 && Array.isArray(list[0]) && Array.isArray(list[0][0])) list = list[0];
  if (list.length < 2) return showError("Add at least two points.");
  const bad = list.findIndex((v) => !Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite));
  if (bad >= 0) return showError(`Point ${bad + 1} needs exactly four numbers.`);
  showError("");
  setUnfolded(0);
  // Same number of points: keep the edges and faces, so moving one point stretches the shape.
  if (list.length === count) {
    const { cells, corners, smooth } = OBJECTS[selected];
    return setVertices(list, original.edges, original.faces, { cells, corners, smooth });
  }
  // Finding new edges compares every pair of points, too slow for the big curved shapes.
  if (list.length > 600) return showError(`Keep all ${count} points in this shape. You can change their numbers.`);
  const e = shortestEdges(list);
  setVertices(list, e, findFaces(list, e));
});

startRenderer();
// Resizing empties the canvas, so draw at once or it flashes black.
new ResizeObserver(() => { resize(); draw(); }).observe(canvas);
resize();
resetView();
selectObject(0);
requestAnimationFrame(frame);
