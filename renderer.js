"use strict";

// WebGL2 renderer. It receives points already projected from 4D to 3D as
// [x, y, z, k] in one flat Float32Array, plus flat arrays of vertex indices for
// the edges (pairs) and triangles (triples). Here k is the 4D perspective scale eyeW / (eyeW - w).
// k varies linearly along projected edges and faces, so shaders can recover
// the exact w at every pixel from it.
//
// Each frame: lit tubes and spheres -> additive glass faces -> blur chain for
// the glow -> tone mapping to the screen.

const COMMON = `#version 300 es
precision highp float;
uniform vec3 uRamp[4];
uniform float uEyeW, uEyeZ;

// Points reach w = 1 only when facing us exactly, so the full colour range ends at 0.8.
float depth4(float k) { return clamp((uEyeW - uEyeW / k) * 0.625 + 0.5, 0.0, 1.0); }

vec3 ramp(float t) {
  float s = t * 3.0;
  vec3 c = mix(uRamp[0], uRamp[1], smoothstep(0.0, 1.0, s));
  c = mix(c, uRamp[2], smoothstep(1.0, 2.0, s));
  return mix(c, uRamp[3], smoothstep(2.0, 3.0, s));
}
`;

const PROJECT = `
uniform vec2 uScale, uPan;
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
  outColor = vec4(c, 1.0);
}`;

const TUBE_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec3 aShape;   // cos, sin, position along the edge
layout(location = 1) in vec4 aStart;
layout(location = 2) in vec4 aEnd;
uniform float uRadius;
out vec3 vPos, vNormal;
out float vK;
void main() {
  vec3 axis = aEnd.xyz - aStart.xyz;
  axis = length(axis) > 1e-6 ? normalize(axis) : vec3(0.0, 0.0, 1.0);
  vec3 side = normalize(cross(axis, abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
  vec3 up = cross(axis, side);
  vec4 p = mix(aStart, aEnd, aShape.z);
  vNormal = side * aShape.x + up * aShape.y;
  vK = p.w;
  vPos = p.xyz + vNormal * uRadius * p.w;
  gl_Position = toClip(vPos);
}`;

const BALL_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec3 aShape;
layout(location = 1) in vec4 aCentre;
uniform float uRadius;
out vec3 vPos, vNormal;
out float vK;
void main() {
  vNormal = aShape;
  vK = aCentre.w;
  vPos = aCentre.xyz + aShape * uRadius * vK;
  gl_Position = toClip(vPos);
}`;

const FACE_VERTEX = COMMON + PROJECT + `
layout(location = 0) in vec4 aPoint;
out vec3 vPos;
out float vK;
void main() {
  vPos = aPoint.xyz;
  vK = aPoint.w;
  gl_Position = toClip(vPos);
}`;

const FACE_FRAGMENT = COMMON + `
in vec3 vPos;
in float vK;
uniform float uStrength;
out vec4 outColor;
void main() {
  vec3 n = cross(dFdx(vPos), dFdy(vPos));
  n /= max(length(n), 1e-12);
  vec3 v = normalize(vec3(0.0, 0.0, uEyeZ) - vPos);
  if (dot(n, v) < 0.0) n = -n;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float t = depth4(vK);
  float rim = pow(1.0 - facing, 2.5);
  // Thin-film sheen: the hue shifts with the viewing angle, like a soap bubble.
  vec3 film = ramp(0.5 + 0.5 * cos(6.2832 * (facing * 1.3 + t * 0.5)));
  vec3 c = mix(ramp(t), film, 0.45) * (0.035 + 0.22 * rim);
  vec3 key = normalize(vec3(-0.5, 0.8, 0.7));
  c += ramp(t) * 0.12 * pow(max(dot(n, normalize(key + v)), 0.0), 40.0);
  outColor = vec4(c * uStrength, 0.0);
}`;

const SCREEN_VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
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

function hexToLinear(hex) {
  return [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
}

// Returns null when the browser has no WebGL2.
function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return null;

  const hdr = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
  const format = hdr ? gl.RGBA16F : gl.RGBA8;
  const pixelType = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const sampleCounts = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const samples = Math.min(4, sampleCounts && sampleCounts.length ? sampleCounts[0] : 0);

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
  const blur = program(SCREEN_VERTEX, BLUR_FRAGMENT);
  const final = program(SCREEN_VERTEX, FINAL_FRAGMENT);

  // ---------- Geometry ----------

  function tubeShape(sides = 14) {
    const out = [];
    for (let i = 0; i < sides; i++) {
      const [a, b] = [i, i + 1].map((n) => [Math.cos(n / sides * 2 * Math.PI), Math.sin(n / sides * 2 * Math.PI)]);
      out.push(...a, 0, ...b, 0, ...b, 1, ...a, 0, ...b, 1, ...a, 1);
    }
    return new Float32Array(out);
  }

  function ballShape(rows = 14, columns = 22) {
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

  // `shape` is a fixed mesh; `live` is rewritten every frame, as vec4 attributes.
  function mesh(shape, liveAttributes) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    if (shape) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    }
    const live = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, live);
    for (let i = 0; i < liveAttributes; i++) {
      const slot = i + (shape ? 1 : 0);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, liveAttributes * 16, i * 16);
      if (shape) gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
    return { vao, live, vertices: shape ? shape.length / 3 : 0, data: new Float32Array(0) };
  }

  const tubes = mesh(tubeShape(), 2);
  const balls = mesh(ballShape(), 1);
  const faces = mesh(null, 1);
  const empty = gl.createVertexArray();

  // Send the points in the order given by `indices`, or as they are without it.
  function upload(m, points, indices) {
    let data = points;
    if (indices) {
      if (m.data.length !== indices.length * 4) m.data = new Float32Array(indices.length * 4);
      data = m.data;
      for (let i = 0, o = 0; i < indices.length; i++) {
        const p = indices[i] * 4;
        data[o++] = points[p];
        data[o++] = points[p + 1];
        data[o++] = points[p + 2];
        data[o++] = points[p + 3];
      }
    }
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.live);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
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
      for (const t of [targets.image, ...targets.glow]) {
        gl.deleteTexture(t.texture);
        gl.deleteFramebuffer(t.buffer);
      }
      targets.parts.forEach((r) => gl.deleteRenderbuffer(r));
      gl.deleteFramebuffer(targets.scene);
    }
    const scene = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    const parts = [[format, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([f, slot]) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, r);
      return r;
    });
    const glow = [];
    for (let i = 1; i <= 6; i++) {
      glow.push(textureTarget(Math.max(1, w >> i), Math.max(1, h >> i)));
    }
    targets = { scene, parts, image: textureTarget(w, h), glow, w, h };
  }

  // ---------- Frame ----------

  function drawBlur(source, target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    gl.viewport(0, 0, target.w, target.h);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform2f(blur.at("uStep"), 1 / source.w, 1 / source.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // view: { scale: [x, y], pan: [x, y] } in clip units
  // look: { ramp: 12 numbers, glow, faces, smooth }
  function draw(points, edges, triangles, view, look, eyeW, eyeZ) {
    if (!targets || gl.isContextLost()) return;
    const { w, h, scene, image, glow } = targets;

    const use = (prog, radius) => {
      gl.useProgram(prog.p);
      gl.uniform3fv(prog.at("uRamp"), look.ramp);
      gl.uniform1f(prog.at("uEyeW"), eyeW);
      gl.uniform1f(prog.at("uEyeZ"), eyeZ);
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
    const radius = look.smooth ? 0.005 : edges.length > 1000 ? 0.0045 : edges.length > 120 ? 0.0085 : 0.013;
    upload(tubes, points, edges);
    use(tube, radius);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, tubes.vertices, edges.length / 2);
    if (!look.smooth) {
      upload(balls, points);
      use(ball, radius * 2.5);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, balls.vertices, points.length / 4);
    }

    // Adding light needs no sorting, so faces can pass through each other.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (look.faces > 0 && triangles.length) {
      gl.depthMask(false);
      upload(faces, points, triangles);
      use(face);
      // Many separate faces overlap more, so each is fainter. The small pieces of
      // a curved surface lie side by side instead.
      const strength = look.smooth ? 1 : Math.min(1.5, Math.sqrt(72 / triangles.length));
      gl.uniform1f(face.at("uStrength"), look.faces * strength);
      gl.drawArrays(gl.TRIANGLES, 0, triangles.length);
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, image.buffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    // Glow: shrink step by step, then add the blurred levels back together.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(empty);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(blur.p);
    gl.uniform1i(blur.at("uImage"), 0);
    glow.forEach((t, i) => drawBlur(i ? glow[i - 1] : image, t));
    gl.enable(gl.BLEND);
    for (let i = glow.length - 1; i > 0; i--) drawBlur(glow[i], glow[i - 1]);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(final.p);
    gl.bindTexture(gl.TEXTURE_2D, image.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glow[0].texture);
    gl.uniform1i(final.at("uImage"), 0);
    gl.uniform1i(final.at("uGlowImage"), 1);
    gl.uniform1f(final.at("uGlow"), look.glow / glow.length * 1.6);
    gl.uniform1f(final.at("uAspect"), w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Unbind so the next frame never reads a texture it is drawing into.
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  return { resize, draw };
}
