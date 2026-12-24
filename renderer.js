"use strict";

// WebGL2 renderer. The shape's 4D points are sent to the graphics card once;
// its shaders do the turning and the projection to 3D for every frame.
//
// A projected point is [x, y, z, k], where k = eyeW / (eyeW - w) is the 4D
// perspective scale. k varies linearly along projected edges and faces, so
// shaders can recover the exact w at every pixel from it.
//
// Each frame: lit tubes and balls -> see-through faces -> the two combined ->
// blur chain for the glow -> tone mapping to the screen.

const COMMON = `#version 300 es
precision highp float;
uniform vec3 uRamp[4];
uniform float uEyeW, uEyeZ;
uniform bool uSlice;    // points come from the slicer: [x, y, z, colour], already turned
uniform bool uBubble;   // project from the sphere, see bubbles.js; k is then w itself

// Points reach w = 1 only when facing us exactly, so the full colour range ends at 0.8.
float depth4(float k) {
  if (uBubble) return k * 0.5 + 0.5;
  return uSlice ? k : clamp((uEyeW - uEyeW / k) * 0.625 + 0.5, 0.0, 1.0);
}

// Bubbles can reach out to infinity, so they dissolve before they reach the eye.
float nearness(vec3 p) { return uBubble ? 1.0 - smoothstep(1.5, 2.5, length(p)) : 1.0; }

vec3 ramp(float t) {
  float s = t * 3.0;
  vec3 c = mix(uRamp[0], uRamp[1], smoothstep(0.0, 1.0, s));
  c = mix(c, uRamp[2], smoothstep(1.0, 2.0, s));
  return mix(c, uRamp[3], smoothstep(2.0, 3.0, s));
}
`;

const PROJECT = `
uniform mat4 uTurn;
uniform vec2 uScale, uPan;
const float BUBBLE = 0.42;   // size of the bubble view
vec4 to3D(vec4 p) {
  if (uSlice) return p;
  vec4 q = uTurn * p;
  if (uBubble) {
    q = normalize(q);
    return vec4(q.xyz * BUBBLE / max(1.0 - q.w, 1e-5), q.w);
  }
  float k = uEyeW / (uEyeW - q.w);
  return vec4(q.xyz * k, k);
}
float thickness(float k) {
  if (uBubble) return clamp(1.0 / (1.0 - k + 1e-5), 0.6, 3.0);
  return uSlice ? 1.0 : k;
}
// How a 4D direction at a point appears after the projection to 3D. p is the
// point itself, q the same point projected.
vec3 slopeTo3D(vec4 slope, vec4 p, vec4 q) {
  vec4 s = uTurn * slope;
  if (uBubble) {
    vec4 n = uTurn * p;
    n = normalize(n);
    s -= n * dot(n, s);   // along the sphere; only the direction matters
    return s.xyz * (1.0 - n.w) + n.xyz * s.w;
  }
  return s.xyz * q.w + q.xyz * q.w / uEyeW * s.w;
}
vec4 toClip(vec3 p) {
  float d = uEyeZ - p.z, persp = d / uEyeZ;
  const float n = 0.5, f = 14.0;
  float z = (f + n) / (f - n) - 2.0 * f * n / ((f - n) * d);
  return vec4(p.xy * uScale + uPan * persp, z * persp, persp);
}
`;

const SOLID_FRAGMENT = COMMON + `
in vec3 vPos, vNormal;
in float vK;
out vec4 outColor;
void main() {
  float near = nearness(vPos);
  if (near <= 0.0) discard;
  float t = depth4(vK);
  vec3 base = ramp(t);
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vec3(0.0, 0.0, uEyeZ) - vPos);
  vec3 key = normalize(vec3(-0.5, 0.8, 0.7));
  float diffuse = max(dot(n, key), 0.0);
  float shine = pow(max(dot(n, normalize(key + v)), 0.0), 60.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float power = mix(0.5, 1.0, t);
  vec3 c = base * (0.35 + 0.75 * diffuse + 0.6 * rim) * power + vec3(shine) * 0.6;
  c *= mix(0.45, 1.0, smoothstep(-1.6, 0.8, vPos.z));
  outColor = vec4(c * near, 1.0);
}`;

const TUBE_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec3 aShape;   // cos, sin, position along the edge
layout(location = 1) in vec4 aStart;
layout(location = 2) in vec4 aEnd;
uniform float uRadius;
out vec3 vPos, vNormal;
out float vK;
void main() {
  vec4 start = to3D(aStart), end = to3D(aEnd);
  vec3 axis = end.xyz - start.xyz;
  axis = length(axis) > 1e-6 ? normalize(axis) : vec3(0.0, 0.0, 1.0);
  vec3 across = abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
  if (uBubble) {   // point each end along the curve, so that the pieces join up
    vec3 along = aShape.z < 0.5 ? slopeTo3D(aEnd - aStart, aStart, start) : slopeTo3D(aEnd - aStart, aEnd, end);
    if (length(along) > 1e-9) axis = normalize(along);
  }
  vec3 side = normalize(cross(axis, across));
  vec3 up = cross(axis, side);
  vec4 p = mix(start, end, aShape.z);
  vNormal = side * aShape.x + up * aShape.y;
  vK = p.w;
  vPos = p.xyz + vNormal * uRadius * thickness(p.w);
  gl_Position = toClip(vPos);
}`;

const BALL_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec3 aShape;
layout(location = 1) in vec4 aCentre;
uniform float uRadius;
out vec3 vPos, vNormal;
out float vK;
void main() {
  vec4 centre = to3D(aCentre);
  vNormal = aShape;
  vK = centre.w;
  vPos = centre.xyz + aShape * uRadius * thickness(vK);
  gl_Position = toClip(vPos);
}`;

const FACE_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec4 aPoint;
layout(location = 1) in vec4 aSlopeU;   // directions along the surface, zero if unknown
layout(location = 2) in vec4 aSlopeV;
out vec3 vPos, vNormal;
out float vK;
void main() {
  vec4 p = to3D(aPoint);
  vPos = p.xyz;
  vK = p.w;
  vNormal = uSlice ? aSlopeU.xyz : cross(slopeTo3D(aSlopeU, aPoint, p), slopeTo3D(aSlopeV, aPoint, p));
  gl_Position = toClip(vPos);
}`;

// Faces overlap in any order, so instead of sorting them, this collects a
// weighted average of their colours in which nearer faces count far more, and
// separately how much light gets through all of them. Both sums are the same
// whatever the drawing order.
const FACE_FRAGMENT = COMMON + `
in vec3 vPos, vNormal;
in float vK;
uniform float uOpacity;
uniform bool uPlain;   // no room for large numbers in the picture: count all faces alike
layout(location = 0) out vec4 outColor;    // rgb: weighted colour, a: light let through
layout(location = 1) out vec4 outWeight;
void main() {
  float near = nearness(vPos);
  if (near <= 0.0) discard;
  vec3 n = vNormal;
  if (dot(n, n) < 1e-8) n = cross(dFdx(vPos), dFdy(vPos));
  n /= max(length(n), 1e-12);
  vec3 v = normalize(vec3(0.0, 0.0, uEyeZ) - vPos);
  if (dot(n, v) < 0.0) n = -n;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float t = depth4(vK);
  float rim = pow(1.0 - facing, 2.5);
  vec3 key = normalize(vec3(-0.5, 0.8, 0.7));
  float light = 0.28 + 0.5 * max(dot(n, key), 0.0) + 0.55 * rim;
  // Thin-film sheen: the hue shifts with the viewing angle, like a soap bubble.
  vec3 film = ramp(0.5 + 0.5 * cos(6.2832 * (facing * 1.3 + t * 0.5)));
  vec3 c = mix(ramp(t), film, 0.35) * light;
  c += ramp(t) * 0.5 * pow(max(dot(n, normalize(key + v)), 0.0), 40.0);
  c *= mix(0.55, 1.0, smoothstep(-1.6, 0.8, vPos.z));
  // A sheet seen edge-on is thicker along the line of sight.
  float opacity = near * (1.0 - pow(1.0 - uOpacity, 1.0 + 2.0 * rim));
  float weight = opacity * (uPlain ? 0.15 : exp(5.0 * clamp(vPos.z, -1.8, 1.8)));
  outColor = vec4(c * weight, opacity);
  outWeight = vec4(weight, 0.0, 0.0, opacity);
}`;

const SCREEN_VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMBINE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage, uFaceColor, uFaceWeight;
out vec4 outColor;
void main() {
  vec4 sum = texture(uFaceColor, vUv);
  vec3 faces = sum.rgb / max(texture(uFaceWeight, vUv).r, 1e-7);
  outColor = vec4(mix(faces, texture(uImage, vUv).rgb, sum.a), 1.0);
}`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec3 c = texture(uImage, vUv).rgb * 4.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    if (x == 0 && y == 0) continue;
    c += texture(uImage, vUv + vec2(x, y) * uStep).rgb * (x == 0 || y == 0 ? 2.0 : 1.0);
  }
  outColor = vec4(c / 16.0, 1.0);
}`;

const FINAL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage, uGlowImage;
uniform float uGlow, uAspect;
out vec4 outColor;
// Compress brightness mostly by the strongest channel, which keeps colours
// saturated; the small per-channel share lets the very brightest spots whiten.
vec3 tone(vec3 x) {
  float peak = max(max(x.r, x.g), max(x.b, 1e-5));
  return mix(x * (1.0 - exp(-1.6 * peak)) / peak, 1.0 - exp(-1.6 * x), 0.25);
}
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec3 back = mix(vec3(0.0045, 0.0075, 0.013), vec3(0.0008, 0.0014, 0.0026), smoothstep(0.0, 0.85, length(p)));
  vec3 c = back + texture(uImage, vUv).rgb + texture(uGlowImage, vUv).rgb * uGlow;
  c = pow(tone(c), vec3(1.0 / 2.2));
  // A little noise hides banding in the dark gradient.
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  outColor = vec4(c, 1.0);
}`;

// What each level draws. pixels: picture pixels for each CSS pixel, at most what
// the screen has. samples: edge smoothing. sides, rows, columns: roundness of
// lines and dots. glow: number of blur steps. bubbles: fineness of that view.
const QUALITY = [
  { name: "High", pixels: 2, samples: 4, sides: 14, rows: 14, columns: 22, glow: 6, bubbles: 1 },
  { name: "Medium", pixels: 1, samples: 4, sides: 8, rows: 8, columns: 12, glow: 6, bubbles: 1 },
  { name: "Low", pixels: 0.75, samples: 2, sides: 6, rows: 6, columns: 8, glow: 5, bubbles: 0.5 },
  { name: "Lowest", pixels: 0.5, samples: 0, sides: 4, rows: 4, columns: 6, glow: 4, bubbles: 0.5 },
];

function hexToLinear(hex) {
  return [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
}

// Returns null when the browser has no WebGL2.
function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const hdr = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
  const format = hdr ? gl.RGBA16F : gl.RGBA8;
  const pixelType = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const sampleCounts = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const mostSamples = sampleCounts && sampleCounts.length ? sampleCounts[0] : 0;
  let quality = QUALITY[0], samples = 0;

  // Without a real graphics card the browser draws with the processor.
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const software = /swiftshader|basic render|llvmpipe|software/i.test(card);

  function program(vertex, fragment) {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(s));
      }
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getProgramInfoLog(p));
    }
    const cache = {};
    return { p, at: (name) => (cache[name] ??= gl.getUniformLocation(p, name)) };
  }

  const tube = program(TUBE_VERTEX, SOLID_FRAGMENT);
  const ball = program(BALL_VERTEX, SOLID_FRAGMENT);
  const face = program(FACE_VERTEX, FACE_FRAGMENT);
  const combine = program(SCREEN_VERTEX, COMBINE_FRAGMENT);
  const blur = program(SCREEN_VERTEX, BLUR_FRAGMENT);
  const final = program(SCREEN_VERTEX, FINAL_FRAGMENT);

  // ---------- Geometry ----------

  function tubeShape(sides) {
    const out = [];
    for (let i = 0; i < sides; i++) {
      const [a, b] = [i, i + 1].map((n) => [Math.cos(n / sides * 2 * Math.PI), Math.sin(n / sides * 2 * Math.PI)]);
      out.push(...a, 0, ...b, 0, ...b, 1, ...a, 0, ...b, 1, ...a, 1);
    }
    return new Float32Array(out);
  }

  function ballShape(rows, columns) {
    const at = (r, c) => {
      const a = r / rows * Math.PI, b = c / columns * 2 * Math.PI;
      return [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    };
    const out = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        out.push(...at(r, c), ...at(r + 1, c), ...at(r + 1, c + 1), ...at(r, c), ...at(r + 1, c + 1), ...at(r, c + 1));
      }
    }
    return new Float32Array(out);
  }

  // One mesh drawn many times: once for each group of `attributes` vec4s.
  function instanced(attributes) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const mesh = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const places = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, places);
    for (let i = 0; i < attributes; i++) {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, attributes * 16, i * 16);
      gl.vertexAttribDivisor(i + 1, 1);
    }
    return { vao, mesh, places, vertices: 0, count: 0 };
  }

  // Everything that is sent once: tubes, balls and faces with shared points.
  function shapeBuffers() {
    const faces = { vao: gl.createVertexArray(), points: gl.createBuffer(), slopes: gl.createBuffer(), order: gl.createBuffer(), count: 0 };
    gl.bindVertexArray(faces.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, faces.points);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, faces.slopes);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces.order);
    return { tubes: instanced(2), balls: instanced(1), faces };
  }

  const whole = shapeBuffers(), round = shapeBuffers();
  const cut = { tubes: instanced(2), balls: instanced(1) };
  const empty = gl.createVertexArray();

  cut.faces = { vao: gl.createVertexArray(), points: gl.createBuffer(), slopes: gl.createBuffer(), count: 0 };
  gl.bindVertexArray(cut.faces.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, cut.faces.points);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, cut.faces.slopes);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // level: one of QUALITY. Call resize afterwards.
  function setQuality(level) {
    quality = level;
    samples = Math.min(level.samples, mostSamples);
    for (const [kind, shape] of [["tubes", tubeShape(level.sides)], ["balls", ballShape(level.rows, level.columns)]]) {
      for (const group of [whole, round, cut]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, group[kind].mesh);
        gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
        group[kind].vertices = shape.length / 3;
      }
    }
  }
  setQuality(quality);

  // What createSlicer's function returns. Sent again for every frame.
  function setSlice({ ends, dots, surface, normals }) {
    gl.bindVertexArray(cut.faces.vao);
    if (normals) gl.enableVertexAttribArray(1);
    else gl.disableVertexAttribArray(1);
    gl.bindVertexArray(null);
    for (const [buffer, data] of [[cut.tubes.places, ends], [cut.balls.places, dots], [cut.faces.points, surface], [cut.faces.slopes, normals]]) {
      if (!data) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    }
    cut.tubes.count = ends.length / 8;
    cut.balls.count = dots.length / 4;
    cut.faces.count = surface.length / 4;
  }

  // points: 4 numbers each. edges: 2 indices each. triangles: 3 indices each.
  // slopes: 8 numbers for each point, or null to shade every triangle flat.
  // corners: how many of the points get a ball, counted from the first.
  const setShape = (shape) => send(shape, whole);
  // The same for the bubble view, with what makeBubbles returns.
  const setBubbles = (shape) => send(shape, round);

  function send({ points, edges, triangles, slopes, corners }, { tubes, balls, faces }) {
    const ends = new Float32Array(edges.length * 4);
    edges.forEach((p, i) => ends.set(points.subarray(p * 4, p * 4 + 4), i * 4));
    gl.bindVertexArray(null);
    for (const [buffer, data] of [[tubes.places, ends], [balls.places, points], [faces.points, points], [faces.slopes, slopes || new Float32Array(0)]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(faces.vao);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    for (const slot of [1, 2]) {
      if (slopes) gl.enableVertexAttribArray(slot);
      else gl.disableVertexAttribArray(slot);
    }
    gl.bindVertexArray(null);
    tubes.count = edges.length / 2;
    balls.count = corners;
    faces.count = triangles.length;
  }

  // New places for the points of the current shape. The rest stays the same.
  function movePoints({ points, edges, slopes }) {
    const { tubes, balls, faces } = whole;
    const ends = new Float32Array(edges.length * 4);
    for (let i = 0, at = 0; i < edges.length; i++) {
      for (let k = 0, p = edges[i] * 4; k < 4; k++) ends[at++] = points[p++];
    }
    for (const [buffer, data] of [[tubes.places, ends], [balls.places, points], [faces.points, points], [faces.slopes, slopes]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    }
  }

  // ---------- Render targets ----------

  let targets = null;

  function textureTarget(w, h) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, pixelType, null);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer, w, h };
  }

  function resize(w, h) {
    if (targets) {
      for (const t of [targets.image, targets.faceColor, targets.faceWeight, targets.combined, ...targets.glow]) {
        gl.deleteTexture(t.texture);
        gl.deleteFramebuffer(t.buffer);
      }
      targets.parts.forEach((r) => gl.deleteRenderbuffer(r));
      gl.deleteFramebuffer(targets.scene);
      gl.deleteFramebuffer(targets.sheets);
    }
    const parts = [];
    const attach = (f, slot) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, r);
      parts.push(r);
      return r;
    };
    const scene = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    attach(format, gl.COLOR_ATTACHMENT0);
    const depth = attach(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    // The faces share the depth of the solid parts, so those can hide them.
    const sheets = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheets);
    attach(format, gl.COLOR_ATTACHMENT0);
    attach(format, gl.COLOR_ATTACHMENT1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const complete = [scene, sheets].every((buffer) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    });
    const glow = [];
    for (let i = 1; i <= quality.glow; i++) {
      glow.push(textureTarget(Math.max(1, w >> i), Math.max(1, h >> i)));
    }
    const full = () => textureTarget(w, h);
    targets = { scene, sheets, parts, image: full(), faceColor: full(), faceWeight: full(), combined: full(), glow, w, h };
    if (!complete && samples && !gl.isContextLost()) {   // too much for this card
      samples = 0;
      resize(w, h);
    }
  }

  // ---------- Frame ----------

  function drawBlur(source, target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    gl.viewport(0, 0, target.w, target.h);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform2f(blur.at("uStep"), 1 / source.w, 1 / source.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Average the samples of one multisampled attachment into a texture.
  function resolve(from, attachment, to) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.readBuffer(attachment);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.buffer);
    gl.blitFramebuffer(0, 0, to.w, to.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  function bindTextures(prog, textures) {
    Object.entries(textures).forEach(([name, t], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
      gl.uniform1i(prog.at(name), i);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  // view: { turn: 16 numbers by column, scale: [x, y], pan: [x, y], eyeW, eyeZ }
  // look: { ramp: 12 numbers, glow, faces: 0 to 1, lines, smooth,
  // slice, bubbles: draw what setSlice or setBubbles was given instead }
  function draw(view, look) {
    if (!targets || gl.isContextLost()) return;
    const { tubes, balls, faces } = look.slice ? cut : look.bubbles ? round : whole;
    const { w, h, scene, sheets, image, faceColor, faceWeight, combined, glow } = targets;

    const use = (prog, radius) => {
      gl.useProgram(prog.p);
      gl.uniform3fv(prog.at("uRamp"), look.ramp);
      gl.uniform1f(prog.at("uEyeW"), view.eyeW);
      gl.uniform1f(prog.at("uEyeZ"), view.eyeZ);
      gl.uniform1i(prog.at("uSlice"), look.slice ? 1 : 0);
      gl.uniform1i(prog.at("uBubble"), look.bubbles && !look.slice ? 1 : 0);
      gl.uniformMatrix4fv(prog.at("uTurn"), false, view.turn);
      gl.uniform2fv(prog.at("uScale"), view.scale);
      gl.uniform2fv(prog.at("uPan"), view.pan);
      if (radius) gl.uniform1f(prog.at("uRadius"), radius);
    };

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Slimmer lines for busy shapes.
    const lineCount = whole.tubes.count;
    const usual = look.slice ? 0.009 : look.smooth ? 0.005 : lineCount > 500 ? 0.0045 : lineCount > 60 ? 0.0085 : 0.013;
    // Lines can be turned off, but not when there would be nothing left to see:
    // thin ones stay, and only fade away as the faces become clear.
    const facesSeen = faces.count ? Math.min(1, Math.max(0, (look.faces - 0.1) / 0.25)) : 0;
    let radius = usual * Math.max(look.lines, 0.2 * (1 - facesSeen));
    // Without edge smoothing, lines thinner than a pixel break up into dashes.
    if (!samples) radius = Math.max(radius, 1.1 / (view.scale[1] * h) * Math.min(1, radius / (usual * 0.2)));
    if (radius) {
      gl.bindVertexArray(tubes.vao);
      use(tube, radius);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, tubes.vertices, tubes.count);
    }
    if (radius && (look.slice || !look.smooth)) {
      gl.bindVertexArray(balls.vao);
      use(ball, radius * 2.5);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, balls.vertices, balls.count);
    }
    resolve(scene, gl.COLOR_ATTACHMENT0, image);

    let picture = image;
    // Slices of curved solids have no lines to fall back on, so their faces stay.
    const s = look.slice && look.smooth ? Math.max(look.faces, 0.25) : look.faces;
    if (s > 0 && faces.count) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheets);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      use(face);
      // Never fully solid. Shapes with many separate faces have more of them in
      // front of each other, so each is fainter, less so towards the solid end.
      const share = look.slice || look.smooth ? 1 : Math.min(1.5, Math.sqrt(72 / whole.faces.count));
      gl.uniform1i(face.at("uPlain"), hdr ? 0 : 1);
      gl.uniform1f(face.at("uOpacity"), 1 - (1 - 0.95 * s * s) ** (share + (1 - share) * s));
      gl.bindVertexArray(faces.vao);
      gl.vertexAttrib4f(1, 0, 0, 0, 0);
      gl.vertexAttrib4f(2, 0, 0, 0, 0);
      if (faces.order) gl.drawElements(gl.TRIANGLES, faces.count, gl.UNSIGNED_INT, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, faces.count);
      gl.disable(gl.BLEND);
      resolve(sheets, gl.COLOR_ATTACHMENT0, faceColor);
      resolve(sheets, gl.COLOR_ATTACHMENT1, faceWeight);

      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(empty);
      gl.bindFramebuffer(gl.FRAMEBUFFER, combined.buffer);
      gl.useProgram(combine.p);
      bindTextures(combine, { uImage: image, uFaceColor: faceColor, uFaceWeight: faceWeight });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      picture = combined;
    }

    // Glow: shrink step by step, then add the blurred levels back together.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(empty);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(blur.p);
    gl.uniform1i(blur.at("uImage"), 0);
    glow.forEach((t, i) => drawBlur(i ? glow[i - 1] : picture, t));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = glow.length - 1; i > 0; i--) drawBlur(glow[i], glow[i - 1]);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(final.p);
    bindTextures(final, { uImage: picture, uGlowImage: glow[0] });
    gl.uniform1f(final.at("uGlow"), look.glow / glow.length * 1.6);
    gl.uniform1f(final.at("uAspect"), w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Unbind so the next frame never reads a texture it is drawing into.
    for (const unit of [gl.TEXTURE2, gl.TEXTURE1, gl.TEXTURE0]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  return { software, setQuality, setShape, movePoints, setBubbles, setSlice, resize, draw };
}
