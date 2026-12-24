"use strict";

// WebGL2 renderer. The shape's 4D points are sent to the graphics card once;
// its shaders do the turning and the projection to 3D for every frame.
//
// A projected point is [x, y, z, k], where k = eyeW / (eyeW - w) is the 4D
// perspective scale. k varies linearly along projected edges and faces, so
// shaders can recover the exact w at every pixel from it.
//
// Each frame: what the light sees, for shadows -> lit tubes and balls -> see-through faces -> the two combined ->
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

// The light. It stays in place, up and to the left in front of the object.
const LIGHT = `
const vec3 KEY = vec3(-0.4767, 0.6674, 0.5721);
const vec3 KEY_X = vec3(0.7682, 0.0, 0.6402);
const vec3 KEY_Y = vec3(0.4273, 0.7446, -0.5128);
const float FLOOR = -1.5;
const float REACH = 2.7;   // how far from the centre shadows are drawn
vec3 toLight(vec3 p) { return vec3(dot(p, KEY_X), dot(p, KEY_Y), -dot(p, KEY)) / REACH; }
`;

// How much light arrives, and what a shiny surface reflects.
const SHADING = LIGHT + `
uniform highp sampler2DShadow uLineShadow, uFaceShadow;
uniform float uShadows, uFaceShade;   // 0 or 1; how dark the shadow of a face is
float open(highp sampler2DShadow map, vec3 p) {
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.4, r = sqrt((float(i) + 0.5) / 8.0) * 0.0045;
    sum += texture(map, vec3(p.xy + vec2(cos(a), sin(a)) * r, p.z));
  }
  return sum / 8.0;
}
float lightAt(vec3 p, vec3 n, float away) {
  if (uShadows < 0.5) return 1.0;
  float side = dot(n, KEY) < 0.0 ? -1.0 : 1.0;
  vec3 q = toLight(p + n * side * away + KEY * away) * 0.5 + 0.5;
  return (0.25 + 0.75 * open(uLineShadow, q)) * (1.0 - uFaceShade * (1.0 - open(uFaceShadow, q)));
}
// A photo studio: a large bright panel at the light, a dim one opposite, a dark floor.
vec3 studio(vec3 r) {
  vec2 panel = vec2(dot(r, KEY_X), dot(r, KEY_Y));
  float main = smoothstep(0.62, 0.42, max(abs(panel.x), abs(panel.y))) * step(0.0, dot(r, KEY));
  float back = smoothstep(0.55, 0.9, dot(r, normalize(vec3(0.85, 0.15, -0.5))));
  return vec3(1.5, 1.45, 1.35) * main + vec3(0.35, 0.5, 0.75) * back + vec3(0.05, 0.07, 0.1) * smoothstep(-0.4, 0.9, r.y);
}
float far(vec3 p) { return mix(0.2, 1.0, smoothstep(-1.5, 0.9, p.z)); }
`;

const SHADOW_FRAGMENT = COMMON + `
in vec3 vPos;
void main() { if (nearness(vPos) < 0.5) discard; }`;

const PROJECT = LIGHT + `
uniform bool uFromLight;   // drawing what the light sees, for the shadows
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
  if (uFromLight) return vec4(toLight(p), 1.0);
  float d = uEyeZ - p.z, persp = d / uEyeZ;
  const float n = 0.5, f = 14.0;
  float z = (f + n) / (f - n) - 2.0 * f * n / ((f - n) * d);
  return vec4(p.xy * uScale + uPan * persp, z * persp, persp);
}
`;

const SOLID_FRAGMENT = COMMON + SHADING + `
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
  float lit = lightAt(vPos, n, 0.022);
  float diffuse = max(dot(n, KEY), 0.0) * lit;
  float around = 0.5 + 0.5 * n.y;   // a little light from above, less from below
  float edge = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float shine = pow(max(dot(n, normalize(KEY + v)), 0.0), 70.0) * lit;
  float power = mix(0.55, 1.0, t);
  vec3 c = base * (0.07 + 0.16 * around + 1.3 * diffuse) * power + vec3(shine) * 0.7;
  c += studio(reflect(-v, n)) * (0.05 + 0.5 * edge) * mix(vec3(1.0), base, 0.5);
  c *= far(vPos);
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
const FACE_FRAGMENT = COMMON + SHADING + `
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
  float toKey = dot(n, KEY), lit = lightAt(vPos, n, 0.03);
  // Some of the light on the far side shines through.
  float light = 0.03 + 0.08 * (0.5 + 0.5 * n.y) + (max(toKey, 0.0) + 0.22 * max(-toKey, 0.0)) * lit * 1.25 + 0.16 * rim;
  // Thin-film sheen: the hue shifts with the viewing angle, like a soap bubble.
  vec3 film = ramp(0.5 + 0.5 * cos(6.2832 * (facing * 1.3 + t * 0.5)));
  vec3 c = mix(ramp(t), film, 0.25) * light;
  c += studio(reflect(-v, n)) * (0.04 + 0.6 * pow(1.0 - facing, 5.0));
  c += vec3(0.5) * pow(max(dot(n, normalize(KEY + v)), 0.0), 50.0) * lit;
  c *= far(vPos);
  // A sheet seen edge-on is thicker along the line of sight.
  float opacity = near * (1.0 - pow(1.0 - uOpacity, 1.0 + 2.0 * rim));
  float weight = opacity * (uPlain ? 0.15 : exp(5.0 * clamp(vPos.z, -1.8, 1.8)));
  outColor = vec4(c * weight, opacity);
  outWeight = vec4(weight, 0.0, 0.0, opacity);
}`;

// A dim floor that catches the shadow.
const FLOOR_VERTEX = COMMON + PROJECT + `
out vec3 vPos;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vPos = vec3(p.x * 6.0, FLOOR, p.y * 4.2 - 1.6);
  gl_Position = toClip(vPos);
}`;

const FLOOR_FRAGMENT = COMMON + SHADING + `
in vec3 vPos;
out vec4 outColor;
void main() {
  vec3 q = toLight(vPos) * 0.5 + 0.5;
  float inside = step(max(abs(q.x - 0.5), abs(q.y - 0.5)), 0.49);
  float lit = uShadows < 0.5 ? 1.0 : mix(1.0, lightAt(vPos, vec3(0.0, 1.0, 0.0), 0.01), inside);
  float pool = exp(-dot(vPos.xz - vec2(0.5, -0.6), vPos.xz - vec2(0.5, -0.6)) * 0.28);
  outColor = vec4(vec3(0.02, 0.026, 0.036) * pool * lit * (1.0 - smoothstep(0.8, 2.4, vPos.z)), 1.0);
}`;

const SCREEN_VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

// The views from inside, see walk.js. Each line of sight is followed until it meets
// something. The only light is a lamp the visitor carries at the eyes. Its light
// goes out and comes back along the line of sight, so the brightness of what is
// seen follows exactly from the length and the end of that line.
const INSIDE = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform vec4 uAt, uRight, uUp, uTop, uGaze, uAhead;   // uTop: upwards on the screen
uniform int uRays, uSteps;
uniform float uPixel;
uniform vec2 uLens;
out vec4 outColor;

const float LAMP = 5.5;
const float HAZE = 0.05;   // how much the air swallows on the way, there and back

// The visitor, made of rounded limbs from a to b (right, up, ahead of the eyes).
const int LIMBS = 8;
float limb(int i, out vec3 a, out vec3 b, out vec3 c) {
  vec3 skin = vec3(0.55, 0.36, 0.26), shirt = vec3(0.2, 0.28, 0.38), cloth = vec3(0.16, 0.15, 0.15);
  float s = (i & 1) == 0 ? 1.0 : -1.0;
  if (i == 0) { a = vec3(0.0, 0.015, -0.015); b = vec3(0.0, -0.015, -0.005); c = vec3(0.12, 0.08, 0.06); return 0.042; }
  if (i == 1) { a = vec3(0.0, -0.05, -0.01); b = vec3(0.0, -0.09, -0.015); c = skin; return 0.022; }
  if (i < 4) { a = vec3(s * 0.045, -0.12, -0.015); b = vec3(s * 0.025, -0.27, -0.01); c = shirt; return 0.045; }
  if (i < 6) { a = vec3(s * 0.095, -0.115, -0.015); b = vec3(s * 0.12, -0.32, 0.02); c = shirt; return 0.022; }
  a = vec3(s * 0.035, -0.3, -0.01); b = vec3(s * 0.045, -0.64, -0.01); c = cloth;
  return 0.034;
}

vec3 trace(vec4 p, vec4 d);
void main() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < uRays; i++) {
    vec2 shift = uRays == 1 ? vec2(0.0) : vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * 0.5 + vec2(0.12, -0.12) * float((i ^ (i >> 1)) & 1);
    vec2 s = ((vUv * 2.0 - 1.0) + shift * uPixel / uLens * 2.0) * uLens;
    // Tone each ray by itself, so that bright parts have smooth edges.
    vec3 c = trace(uAt, normalize(uGaze + uRight * s.x + uTop * s.y));
    sum += c / (1.0 + max(c.r, max(c.g, c.b)));
  }
  sum /= float(uRays);
  outColor = vec4(sum / max(1.0 - max(sum.r, max(sum.g, sum.b)), 0.05), 1.0);
}
`;

const ROOMS_FRAGMENT = INSIDE + `
uniform highp sampler2D uPlan;   // from packRooms in walk.js
uniform int uRoom;
uniform float uReach;            // beyond this it is too dark to see anything
const float BEAM = 0.028, KNOB = 0.06;   // radius of the edges and corners
vec4 plan(int entry, int k) { return texelFetch(uPlan, ivec2((entry & 1) * 4 + k, entry >> 1), 0); }

// A matte surface sends back light by the cosine of the angle, and lamp light
// thins out with the square of the way.
vec3 lit(vec3 paint, vec4 n, vec4 d, float far) {
  return paint * max(-dot(n, d), 0.0) * LAMP / (far * far) * exp(-2.0 * HAZE * far);
}

// Distance to a rounded limb, and the direction out of it.
float capsule(vec4 p, vec4 d, vec4 a, vec4 b, float r, out vec4 n) {
  vec4 ba = b - a, oa = p - a;
  float baba = dot(ba, ba), bard = dot(ba, d), baoa = dot(ba, oa), rdoa = dot(d, oa), oaoa = dot(oa, oa);
  float A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba;
  float h = B * B - A * C, t = 1e9;
  if (h >= 0.0 && A > 1e-9) {
    float own = (-B - sqrt(h)) / A, y = baoa + own * bard;
    if (y <= 0.0 || y >= baba) {
      vec4 oc = y <= 0.0 ? oa : p - b;
      float q = dot(d, oc), k = q * q - dot(oc, oc) + r * r;
      own = k > 0.0 ? -q - sqrt(k) : 1e9;
    }
    if (own > 0.0) t = own;
  }
  vec4 q = oa + d * t;
  n = (q - ba * clamp(dot(q, ba) / baba, 0.0, 1.0)) / r;
  return t;
}

vec3 trace(vec4 p, vec4 d) {
  int room = uRoom;
  float far = 0.0;
  for (int i = 0; i < uSteps; i++) {
    vec4 head = plan(room, 0), centre = plan(room, 2);
    int first = int(head.x), count = int(head.y), wall = first;
    float t = 1e9;
    vec4 from = p - centre;
    for (int k = first; k < first + count; k++) {
      vec4 other = plan(k, 0);   // divided by the distance of the face
      float towards = dot(d, other);
      if (towards < 1e-6) continue;
      float own = (1.0 - dot(from, other)) / towards;
      if (own < t) { t = own; wall = k; }
    }
    t = max(t, 0.0);
    vec4 more = plan(wall, 2), across = plan(wall, 0) * more.x, n = vec4(0.0);
    bool knobs = false;
    float hit = 1e9;
    vec3 paint = vec3(0.0);

    // Edges: a line of sight that touches one within this cell leaves the cell
    // through a face next to it. x and y are the distances to the two faces.
    float x0 = more.x - dot(from, across), x1 = -dot(d, across);
    for (int k = first; k < first + count; k++) {
      if (k == wall) continue;
      vec4 other = plan(k, 0);
      float away = inversesqrt(dot(other, other)), y0 = away - dot(from, other) * away, y1 = -dot(d, other) * away;
      // Quickly skip faces that stay far away on both ends of the line.
      float between = dot(across, other) * away, square1 = 1.0 - between * between;
      if (square1 < 1e-4 || min(y0, y0 + y1 * t) > KNOB) continue;
      other *= away;
      float A = x1 * x1 + y1 * y1 - 2.0 * between * x1 * y1;
      float B = x0 * x1 + y0 * y1 - between * (x0 * y1 + x1 * y0);
      float C = x0 * x0 + y0 * y0 - 2.0 * between * x0 * y0 - KNOB * KNOB * square1;
      float h = B * B - A * C;
      if (h < 0.0 || A < 1e-9) continue;
      knobs = true;
      h -= A * (KNOB * KNOB - BEAM * BEAM) * square1;
      if (h < 0.0) continue;
      float own = (-B - sqrt(h)) / A;
      if (own < 0.0 || own > t + 1e-4 || own > hit) continue;
      hit = own;
      float x = x0 + x1 * own, y = y0 + y1 * own;
      n = -normalize(across * (x - between * y) + other * (y - between * x));
      paint = vec3(0.6, 0.58, 0.54);
    }
    // Round knobs where the edges meet.
    int corner = int(head.w), corners = int(plan(room, 1).w);
    if (knobs) for (int k = corner; k < corner + corners; k++) {
      vec4 o = p - plan(k, 0);
      float along = dot(o, d), h = along * along - dot(o, o) + KNOB * KNOB;
      if (h <= 0.0) continue;
      float own = -along - sqrt(h);
      if (own < 0.0 || own > hit) continue;
      hit = own;
      n = (o + d * own) / KNOB;
      paint = vec3(0.6, 0.58, 0.54);
    }
    if (head.z > 0.0) {
      vec4 o = p - plan(room, 3);
      float along = dot(o, d), h = along * along - dot(o, o) + head.z * head.z, own = -along - sqrt(max(h, 0.0));
      if (h > 0.0 && own > 0.0 && own < hit) {
        hit = own;
        n = (o + d * own) / head.z;
        paint = plan(room, 1).rgb;
      }
    }
    // Your own body is only seen after the light has been round.
    if (i > 0 && room == uRoom) for (int k = 0; k < LIMBS; k++) {
      vec3 a, b, c;
      float r = limb(k, a, b, c);
      vec4 out1;
      float own = capsule(p, d, uAt + uRight * a.x + uUp * a.y + uAhead * a.z, uAt + uRight * b.x + uUp * b.y + uAhead * b.z, r, out1);
      if (own < hit) { hit = own; n = out1; paint = c; }
    }
    if (hit < t + 1e-3) return lit(paint, n, d, far + hit);

    p += d * t;
    far += t;
    d = normalize(d - x1 * (plan(wall, 1) - across));
    room = int(more.y);
    if (far > uReach) break;
  }
  return vec3(0.0);
}`;

const SPHERE_FRAGMENT = INSIDE + `
uniform vec4 uBalls[24];   // from sphereBalls in walk.js
const float SIZE = 0.35;   // of the visitor
const float ROUND = 6.2831853;

// The first angle after \`least\` at which a cos + b sin = c, or a large number.
float meet(float a, float b, float c, float least) {
  float r = length(vec2(a, b));
  if (abs(c) >= r) return 1e9;
  return mod(atan(b, a) - acos(c / r) - least, ROUND) + least;
}

vec4 inSpace(vec3 b) {
  b *= SIZE;
  float away = max(length(b), 1e-5);
  return uAt * cos(away) + (uRight * b.x + uUp * b.y + uAhead * b.z) / away * sin(away);
}

vec3 trace(vec4 p, vec4 d) {
  float best = 1e9, size = 0.0;
  vec4 middle = vec4(0.0);
  vec3 paint = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    float r = i < 8 ? 0.13 : 0.09;
    float t = meet(dot(p, uBalls[i]), dot(d, uBalls[i]), cos(r), 0.0);
    if (t < best) {
      best = t;
      middle = uBalls[i];
      paint = i % 4 == 0 ? vec3(0.55, 0.2, 0.15) : i % 4 == 1 ? vec3(0.2, 0.32, 0.5) : i % 4 == 2 ? vec3(0.6, 0.48, 0.22) : vec3(0.62, 0.6, 0.55);
    }
  }
  // Your own body is only seen after the light has been round. Limbs as rows of balls.
  if (best > 5.5) for (int k = 0; k < LIMBS; k++) for (int j = 0; j < 4; j++) {
    vec3 a, b, c;
    float r = limb(k, a, b, c) * SIZE;
    vec4 m = inSpace(mix(a, b, float(j) / 3.0));
    float t = meet(dot(p, m), dot(d, m), cos(r), 3.0);
    if (t < best) { best = t; middle = m; paint = c; }
  }
  if (best > 100.0) return vec3(0.0);
  vec4 q = p * cos(best) + d * sin(best), ahead = d * cos(best) - p * sin(best);
  vec4 n = normalize(q - middle * dot(q, middle));
  // Here light thins out with the square of the sine: it spreads up to a quarter of
  // the way round, and comes together again by half way.
  float spread = max(abs(sin(best)), 0.02);
  return paint * max(-dot(n, ahead), 0.0) * LAMP * 0.16 / (spread * spread) * exp(-2.0 * HAZE * 14.0 * best);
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
// lines and dots. glow: number of blur steps. bubbles: fineness of that view. shadows:
// size of the shadow pictures, 0 for none. rays, reach: for the view from inside,
// lines of sight for each pixel and how far they go.
const QUALITY = [
  { name: "High", pixels: 2, samples: 4, sides: 14, rows: 14, columns: 22, glow: 6, bubbles: 1, shadows: 2048, rays: 3, reach: 13 },
  { name: "Medium", pixels: 1, samples: 4, sides: 8, rows: 8, columns: 12, glow: 6, bubbles: 1, shadows: 1024, rays: 2, reach: 11 },
  { name: "Low", pixels: 0.75, samples: 2, sides: 6, rows: 6, columns: 8, glow: 5, bubbles: 0.5, shadows: 0, rays: 1, reach: 9 },
  { name: "Lowest", pixels: 0.5, samples: 0, sides: 4, rows: 4, columns: 6, glow: 4, bubbles: 0.5, shadows: 0, rays: 1, reach: 7 },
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
  const casting = {
    tube: program(TUBE_VERTEX, SHADOW_FRAGMENT),
    ball: program(BALL_VERTEX, SHADOW_FRAGMENT),
    face: program(FACE_VERTEX, SHADOW_FRAGMENT),
  };
  const floor = program(FLOOR_VERTEX, FLOOR_FRAGMENT);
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

  // One shadow picture for the lines and one for the faces, which cast fainter ones.
  let shadows = [];
  function makeShadows(size) {
    for (const s of shadows) {
      gl.deleteTexture(s.texture);
      gl.deleteFramebuffer(s.buffer);
    }
    shadows = [0, 1].map(() => {
      const texture = gl.createTexture(), buffer = gl.createFramebuffer(), n = Math.max(1, size);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, n, n, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
      ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      gl.drawBuffers([gl.NONE]);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return { texture, buffer };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // level: one of QUALITY. Call resize afterwards.
  function setQuality(level) {
    quality = level;
    samples = Math.min(level.samples, mostSamples);
    makeShadows(level.shadows);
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
  // look: { ramp: 12 numbers, glow, faces: 0 to 1, lines, smooth, floor,
  // slice, bubbles: draw what setSlice or setBubbles was given instead }
  function draw(view, look) {
    if (!targets || gl.isContextLost()) return;
    const { tubes, balls, faces } = look.slice ? cut : look.bubbles ? round : whole;
    const { w, h, scene, sheets, image, faceColor, faceWeight, combined } = targets;

    let fromLight = false, faceShade = 0;
    const use = (prog, radius) => {
      gl.useProgram(prog.p);
      gl.uniform1i(prog.at("uFromLight"), fromLight ? 1 : 0);
      gl.uniform1i(prog.at("uLineShadow"), 3);
      gl.uniform1i(prog.at("uFaceShadow"), 4);
      gl.uniform1f(prog.at("uShadows"), quality.shadows ? 1 : 0);
      gl.uniform1f(prog.at("uFaceShade"), faceShade);
      if (!fromLight) shadows.forEach((map, i) => {
        gl.activeTexture(gl.TEXTURE3 + i);
        gl.bindTexture(gl.TEXTURE_2D, map.texture);
      });
      gl.activeTexture(gl.TEXTURE0);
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

    // Slimmer lines for busy shapes.
    const lineCount = whole.tubes.count;
    const usual = look.slice ? 0.009 : look.smooth ? 0.005 : lineCount > 500 ? 0.0045 : lineCount > 60 ? 0.0085 : 0.013;
    // Lines can be turned off, but not when there would be nothing left to see:
    // thin ones stay, and only fade away as the faces become clear.
    const facesSeen = faces.count ? Math.min(1, Math.max(0, (look.faces - 0.1) / 0.25)) : 0;
    let radius = usual * Math.max(look.lines, 0.2 * (1 - facesSeen));
    // Without edge smoothing, lines thinner than a pixel break up into dashes.
    if (!samples) radius = Math.max(radius, 1.1 / (view.scale[1] * h) * Math.min(1, radius / (usual * 0.2)));
    // Slices of curved solids have no lines to fall back on, so their faces stay.
    const s = look.slice && look.smooth ? Math.max(look.faces, 0.25) : look.faces;
    // Never fully solid. Shapes with many separate faces have more of them in
    // front of each other, so each is fainter, less so towards the solid end.
    const share = look.slice || look.smooth ? 1 : Math.min(1.5, Math.sqrt(72 / whole.faces.count));
    const opacity = 1 - (1 - 0.95 * s * s) ** (share + (1 - share) * s);

    const drawLines = (tubeProgram, ballProgram) => {
      if (!radius) return;
      gl.bindVertexArray(tubes.vao);
      use(tubeProgram, radius);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, tubes.vertices, tubes.count);
      if (!look.slice && look.smooth) return;
      gl.bindVertexArray(balls.vao);
      use(ballProgram, radius * 2.5);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, balls.vertices, balls.count);
    };
    const drawFaces = () => {
      gl.bindVertexArray(faces.vao);
      gl.vertexAttrib4f(1, 0, 0, 0, 0);
      gl.vertexAttrib4f(2, 0, 0, 0, 0);
      if (faces.order) gl.drawElements(gl.TRIANGLES, faces.count, gl.UNSIGNED_INT, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, faces.count);
    };

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    if (quality.shadows) {
      gl.viewport(0, 0, quality.shadows, quality.shadows);
      fromLight = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadows[0].buffer);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      drawLines(casting.tube, casting.ball);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadows[1].buffer);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (s > 0 && faces.count) {
        use(casting.face);
        drawFaces();
      }
      fromLight = false;
    }
    faceShade = Math.min(0.85, opacity * 1.1);

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (look.floor && (!look.bubbles || look.slice)) {   // bubbles reach through it
      gl.bindVertexArray(empty);
      use(floor);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    drawLines(tube, ball);
    resolve(scene, gl.COLOR_ATTACHMENT0, image);

    let picture = image;
    if (s > 0 && faces.count) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheets);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      use(face);
      gl.uniform1i(face.at("uPlain"), hdr ? 0 : 1);
      gl.uniform1f(face.at("uOpacity"), opacity);
      drawFaces();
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
    finish(picture, look);
  }

  // plan: what packRooms returns, or null for the hypersphere with these balls.
  let inside = null;
  function setInside(plan, balls) {
    inside ||= { rooms: program(SCREEN_VERTEX, ROOMS_FRAGMENT), sphere: program(SCREEN_VERTEX, SPHERE_FRAGMENT), plan: gl.createTexture() };
    if (!plan) {
      gl.useProgram(inside.sphere.p);
      gl.uniform4fv(inside.sphere.at("uBalls"), balls);
      return;
    }
    const rows = Math.ceil(plan.length / 32), padded = new Float32Array(rows * 32);
    padded.set(plan);
    gl.bindTexture(gl.TEXTURE_2D, inside.plan);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 8, rows, 0, gl.RGBA, gl.FLOAT, padded);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  // The view from inside. me: see walk.js; without a room it is in the hypersphere.
  // lens: half the width and height of the view, at distance 1.
  function drawInside(me, gaze, top, lens, look) {
    if (!targets || gl.isContextLost()) return;
    const prog = me.room === undefined ? inside.sphere : inside.rooms;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(empty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.image.buffer);
    gl.viewport(0, 0, targets.w, targets.h);
    gl.useProgram(prog.p);
    for (const [name, value] of [["uAt", me.at], ["uRight", me.right], ["uUp", me.up], ["uTop", top], ["uGaze", gaze], ["uAhead", me.ahead]]) {
      gl.uniform4fv(prog.at(name), value);
    }
    gl.uniform2fv(prog.at("uLens"), lens);
    gl.uniform1f(prog.at("uPixel"), 2 * lens[1] / targets.h);
    gl.uniform1i(prog.at("uRays"), quality.rays);
    if (me.room !== undefined) {
      bindTextures(prog, { uPlan: { texture: inside.plan } });
      gl.uniform1i(prog.at("uSteps"), 40);
      gl.uniform1f(prog.at("uReach"), quality.reach);
      gl.uniform1i(prog.at("uRoom"), me.room);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    finish(targets.image, { glow: look.glow * 0.2 });
  }

  function finish(picture, look) {
    const { w, h, glow } = targets;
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
    for (const unit of [gl.TEXTURE4, gl.TEXTURE3, gl.TEXTURE2, gl.TEXTURE1, gl.TEXTURE0]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  return { software, setQuality, setShape, movePoints, setBubbles, setSlice, resize, draw, setInside, drawInside };
}
