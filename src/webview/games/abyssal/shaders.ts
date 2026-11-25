/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * shaders.ts: port of source/src/shaders.js from WGSL to GLSL ES 3.00. The look (water and fog colours,
 * lighting, kelp, rocks, the water surface, light rays, post) is the original's line for line. What changed:
 *  - the seabed density compute shader is a fragment shader that writes 4 voxels per RGBA32F texel;
 *  - WebGL's clip space is z in [-1, 1] with y up in render targets, so the projection is a standard infinite
 *    one (no reversed Z), depth is linearised as NEAR / (1 - d), and shadow-map v is not flipped;
 *  - pipeline-overridable constants (ROWS, FAR) and quality constants become #defines;
 *  - the treasure meshes and their glow are new (TREASURE_*).
 * Attribute locations are fixed with layout qualifiers so every program shares the engine's vertex arrays.
 */
import type { Quality } from './quality';

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DShadow;
`;

/** Fullscreen triangle. */
const VS_TRI = `${HEADER}
void main() { gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1) * 4 - 1), 0., 1.); }
`;

/** Depth-only fragment stage for the shadow bake. */
const FS_DEPTH = `${HEADER}
void main() {}
`;

// uZ is a uniform that is always 0: loops bounded by it stay loops (D3D's compiler unrolls constant ones,
// which took the density shader ~6 s to compile)
const NOISE = `
uniform int uZ;
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float h31(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h33(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
float vn(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1., 0., 0.)), u.x), mix(h31(i + vec3(0., 1., 0.)), h31(i + vec3(1., 1., 0.)), u.x), u.y),
             mix(mix(h31(i + vec3(0., 0., 1.)), h31(i + vec3(1., 0., 1.)), u.x), mix(h31(i + vec3(0., 1., 1.)), h31(i + vec3(1., 1., 1.)), u.x), u.y), u.z);
}
float fbm(vec3 p, int n) {
  float a = .5; float s = 0.; vec3 q = p;
  for (int i = 0; i < n + uZ; i++) { s += a * vn(q); q = q * 2.03 + vec3(17.1, 31.7, 5.3); a *= .5; }
  return s / (1. - 2. * a);
}
float wor(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); float d = 9.;
  for (int x = -1; x <= 1 + uZ; x++) { for (int y = -1; y <= 1 + uZ; y++) { for (int z = -1; z <= 1 + uZ; z++) {
    vec3 of = vec3(float(x), float(y), float(z)); vec3 r = of + h33(i + of) - f; d = min(d, dot(r, r));
  } } }
  return sqrt(d);
}
`;

// ---------------------------------------------------------------- terrain density (was a compute shader)
const FS_DENS = `${HEADER}${NOISE}
uniform vec4 P[64];
uniform ivec4 uC;  // counts: mesas, arches, holes, clears
uniform vec4 uO;   // grid origin xyz, voxel size
uniform ivec4 uN;  // NX, NY, NZ, first z slice of this band
out vec4 o;
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }
float smin(float a, float b, float k) { return -smax(-a, -b, k); }
float seg2(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a; vec2 ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
float seg3(vec3 p, vec3 a, vec3 b) { vec3 pa = p - a; vec3 ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
float dens(vec3 p) {
  vec3 w = vec3(fbm(p * .04 + 11., 3), fbm(p * .04 + 47., 3), fbm(p * .04 + 83., 3)) - .5;
  vec3 q = p + w * vec3(15., 6., 15.);
  float g0 = -45.5 + 7. * (fbm(vec3(q.xz * .011, 3.), 4) - .5) + 1.6 * (fbm(vec3(q.xz * .07, 9.), 3) - .5);
  float tn = 3. * (fbm(vec3(q.xz * .09, 2.), 3) - .5);
  float dm = -1e3; float de = 1e3;
  int k = 0;
  for (int i = 0; i < uC.x; i++) {
    vec4 a = P[k]; vec4 b = P[k + 1]; k += 2;
    float yr = clamp((p.y - g0) / (b.y - g0), 0., 1.3);
    float e = seg2(q.xz, a.xy, a.zw) - b.x;
    e -= b.z * ss(.3, .92, yr) + 3. * (1. - yr) * (1. - yr) - b.w * ss(.0, .5, yr) * (1. - ss(.5, 1., yr));
    dm = smax(dm, smin(-e, b.y + tn - p.y, 3.), 2.5);
    de = min(de, e);
  }
  float clr = 0.;
  int kc = (uC.x + uC.y + uC.z) * 2;
  for (int i = 0; i < uC.w; i++) {
    vec4 a = P[kc + i * 2]; vec4 b = P[kc + i * 2 + 1];
    clr = max(clr, 1. - ss(0., b.y, seg2(q.xz, a.xy, a.zw) - b.x));
  }
  float rad = length(p.xz) + w.x * 14.;
  float n = fbm(vec3(q.xz * .0125, 1.7), 4);
  float ring = ss(156., 172., rad);
  float plat = max(ss(.5, .565, n) * (1. - clr), ring);
  float th = g0 + plat * mix(26. + 17. * fbm(vec3(q.xz * .03, 5.), 2), 60., ring);
  float d = smax(g0 + 4.5 * ss(10., 0., de) - p.y, dm, 3.);
  d = smax(d, (th - p.y) * .7, 3.);
  k = uC.x * 2;
  for (int i = 0; i < uC.y; i++) {
    vec4 a = P[k]; vec4 b = P[k + 1]; k += 2;
    vec3 r = p + w * 3. - a.xyz;
    float cs = cos(a.w); float sn = sin(a.w);
    r = vec3(cs * r.x + sn * r.z, r.y / b.z, -sn * r.x + cs * r.z);
    d = smax(d, b.y - length(vec2(length(r.xy) - b.x, r.z)), 1.5);
  }
  float hg = p.y - g0;
  float rk = mix(.25, 1., ss(.5, 5., hg));
  d += rk * ((.5 - wor(p * .17 + w * 2.)) * 3.4 + (.5 - wor(p * .41 + 7.)) * 1.3 + (fbm(p * .3, 3) - .5) * 2.2);
  d += rk * 2.2 * (abs(fract(p.y * .21 + w.y * 2.2) - .5) - .25);
  for (int i = 0; i < uC.z; i++) {
    vec4 a = P[k]; vec4 b = P[k + 1]; k += 2;
    d = smin(d, seg3(p + w * 2., a.xyz, b.xyz) - a.w, 2.);
  }
  return min(d, 3. - p.y);
}
float at(int x, int y, int z) {
  float d = dens(uO.xyz + vec3(float(x), float(y), float(z)) * uO.w);
  if (x == 0 || z == 0 || x == uN.x - 1 || z == uN.z - 1 || y == uN.y - 1) { d = -1.; }
  return d;
}
void main() {
  ivec2 fc = ivec2(gl_FragCoord.xy);
  int y = fc.y % uN.y; int z = uN.w + fc.y / uN.y; int x = fc.x * 4;
  // a loop, not four inlined copies of dens(): a quarter of the compile time
  vec4 r = vec4(0.);
  for (int k = 0; k < 4 + uZ; k++) {
    float d = at(x + k, y, z);
    if (k == 0) { r.x = d; } else if (k == 1) { r.y = d; } else if (k == 2) { r.z = d; } else { r.w = d; }
  }
  o = r;
}
`;

// rock detail texture (tileable): rg = slope, b = height, a = mottling
const FS_DETAIL = `${HEADER}${NOISE}
out vec4 o;
float hp(vec2 p, float per) { return h31(vec3(p - per * floor(p / per), per)); }
float tn(vec2 p, float per) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hp(i, per), hp(i + vec2(1., 0.), per), u.x), mix(hp(i + vec2(0., 1.), per), hp(i + vec2(1., 1.), per), u.x), u.y);
}
float tf(vec2 uv, float per, int n) { float a = .5; float s = 0.; float pr = per; for (int i = 0; i < n + uZ; i++) { s += a * tn(uv * pr + float(i) * 7.3, pr); pr *= 2.; a *= .5; } return s / (1. - 2. * a); }
vec3 tw(vec2 p, float per) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 d = vec2(9.); float id = 0.;
  for (int x = -1; x <= 1 + uZ; x++) { for (int y = -1; y <= 1 + uZ; y++) {
    vec2 o2 = vec2(float(x), float(y)); vec2 c = i + o2; vec2 cw = c - per * floor(c / per);
    vec3 hh = h33(vec3(cw, per)); vec2 r = o2 + hh.xy - f; float l = dot(r, r);
    if (l < d.x) { d.y = d.x; d.x = l; id = hh.z; } else if (l < d.y) { d.y = l; }
  } }
  return vec3(sqrt(d), id);
}
float H(vec2 uv) {
  vec2 wq = uv + .11 * (vec2(tf(uv, 3., 4), tf(uv + .5, 3., 4)) - .5);
  float f = tf(wq, 3., 8);
  float r1 = 1. - abs(tf(wq + 1.7, 5., 6) * 2. - 1.);
  float cr = min(abs(tf(wq + 4.1, 4., 5) * 2. - 1.) * 7., 1.);
  float cr2 = min(abs(tf(wq.yx + 2.3, 9., 4) * 2. - 1.) * 9., 1.);
  vec3 pt = tw(wq * 29., 29.);
  float pit = (1. - ss(.0, .34, pt.x)) * step(.62, pt.z);
  return f * .50 + r1 * r1 * .24 + cr * cr2 * .26 - pit * .07;
}
void main() {
  vec2 uv = gl_FragCoord.xy / 1024.; float e = 1. / 1024.;
  // the height and its four neighbours in one loop (five inlined copies of H() compile slowly)
  float hv[5];
  for (int k = 0; k < 5 + uZ; k++) {
    vec2 of = k == 1 ? vec2(e, 0.) : k == 2 ? vec2(-e, 0.) : k == 3 ? vec2(0., e) : k == 4 ? vec2(0., -e) : vec2(0.);
    hv[k] = H(uv + of);
  }
  float h = hv[0];
  float gx = hv[1] - hv[2]; float gy = hv[3] - hv[4];
  vec2 s = clamp(vec2(gx, gy) * 1024. * .5 * .075, vec2(-1.), vec2(1.));
  o = vec4(-s * .5 + .5, h, tf(uv + 3.7, 3., 5));
}
`;

// blit / bloom chain
const BLIT = `${HEADER}
uniform sampler2D t;
out vec4 o;
vec2 uvOf(float k) { return gl_FragCoord.xy * k / vec2(textureSize(t, 0)); }
vec4 kar(vec3 c) { float w = 1. / (1. + max(c.r, max(c.g, c.b))); return vec4(c * w, w); }
`;
const FS_DOWN0 = `${BLIT}
void main() {
  vec2 uv = uvOf(2.); vec2 e = 1. / vec2(textureSize(t, 0));
  vec4 a = kar(min(textureLod(t, uv + e * vec2(-1., -1.), 0.).rgb, vec3(24.)));
  vec4 b = kar(min(textureLod(t, uv + e * vec2(1., -1.), 0.).rgb, vec3(24.)));
  vec4 c = kar(min(textureLod(t, uv + e * vec2(-1., 1.), 0.).rgb, vec3(24.)));
  vec4 d = kar(min(textureLod(t, uv + e * vec2(1., 1.), 0.).rgb, vec3(24.)));
  vec4 m = a + b + c + d;
  o = vec4(m.rgb / m.a, 1.);
}
`;
const FS_DOWN = `${BLIT}
void main() {
  vec2 uv = uvOf(2.); vec2 e = 1. / vec2(textureSize(t, 0));
  o = (textureLod(t, uv + e * vec2(-1., -1.), 0.) + textureLod(t, uv + e * vec2(1., -1.), 0.)
     + textureLod(t, uv + e * vec2(-1., 1.), 0.) + textureLod(t, uv + e * vec2(1., 1.), 0.)) * .25;
}
`;
const FS_UP = `${BLIT}
void main() {
  vec2 uv = uvOf(.5); vec2 e = .75 / vec2(textureSize(t, 0));
  o = (textureLod(t, uv + e * vec2(-1., -1.), 0.) + textureLod(t, uv + e * vec2(1., -1.), 0.)
     + textureLod(t, uv + e * vec2(-1., 1.), 0.) + textureLod(t, uv + e * vec2(1., 1.), 0.)) * .25;
}
`;

// animated water texture: r = caustic, ba = surface slope
const fsWater = (WATER: number): string => `${HEADER}
uniform vec4 tm;
out vec4 o;
float caus(vec2 uv, float t) {
  vec2 p = uv * 6.2831853;
  vec2 i = p; float c = 0.;
  for (int n = 1; n <= 5; n++) {
    float tt = t * (1. - 3.5 / float(n));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    float s = sin(i.x + tt); float k = cos(i.y + tt);
    c += abs(s * k) / (1.25 * sqrt(s * s + k * k) + 1e-4);
  }
  c = 1.17 - pow(c / 5., 1.4);
  return pow(abs(c), 8.);
}
const vec3 WK[10] = vec3[10](vec3(1., 2., 1.), vec3(-2., 1., .9), vec3(3., 1., .6), vec3(1., -4., .5), vec3(4., 3., .4),
  vec3(-3., 5., .32), vec3(6., -2., .28), vec3(5., 7., .2), vec3(-8., 3., .18), vec3(2., 11., .14));
void main() {
  vec2 uv = gl_FragCoord.xy / ${WATER}.; float t = tm.x;
  float c = caus(uv, t * .45 + 23.);
  vec2 wu = uv + .02 * vec2(sin(6.2831853 * (uv.y * 2. + .1 * t)), cos(6.2831853 * (uv.x * 3. - .07 * t)));
  vec2 s = vec2(0.);
  for (int i = 0; i < 10; i++) {
    vec3 k = WK[i];
    s += k.xy * k.z * cos(dot(k.xy, wu) * 6.2831853 + t * (.5 + .35 * sqrt(length(k.xy))) * ((i & 1) == 0 ? 1. : -1.) + float(i) * 1.7);
  }
  o = vec4(c, c, s * .06);
}
`;

// ---------------------------------------------------------------- shared scene code
const sceneG = (Q: Quality): string => `
layout(std140) uniform G { mat4 vp; mat4 sm; vec4 cam; vec4 right; vec4 up; vec4 fwd; vec4 sun; vec4 res; vec4 mis; } g;
const vec3 SIG = vec3(.058, .0235, .0195);
const vec3 KD = vec3(.056, .0245, .0170);
const vec3 WCOL = vec3(.16, .58, .90);
const vec3 KDZ = vec3(.034, .023, .018);
const vec3 PCOL = vec3(.58, .66, .98);
const vec3 SUNC = vec3(1.7, 1.6, 1.45);
const float TAU = 6.2831853;
#define LOW ${Q.lv > 1 ? 'true' : 'false'}
#define SHADOW ${Q.shadow}.
float sat(float x) { return clamp(x, 0., 1.); }
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float hs(float x) { return fract(sin(x * 127.1) * 43758.5453); }
vec3 kd(float z) { return mix(KD, KDZ, z); }
vec3 sg(float z) { return mix(SIG, vec3(.034, .026, .022), z); }
vec4 fin(vec3 c) { return vec4(min(max(c, vec3(0.)), vec3(40.)), 1.); }
const vec3 KDF = vec3(.043, .045, .042);
vec3 fogIn(vec3 ro, vec3 rd, float d, float z, vec3 sun) {
  vec3 k = mix(KD, KDF, z);
  vec3 a = sg(z) - k * rd.y;
  vec3 I = (1. - exp(-a * d)) / a;
  float mu = max(dot(rd, sun), 0.);
  float m2 = mu * mu;
  return mix(WCOL, PCOL, z) * sg(z) * exp(k * ro.y) * I * (1.22 + .3 * m2 * m2);
}
`;

const sceneB = (Q: Quality): string => `${sceneG(Q)}
uniform sampler2DShadow tSh;
uniform sampler2D tShV;
uniform sampler2D tW;
uniform sampler2D tD;
uniform sampler3D tV;
uniform sampler2D tM;
vec3 shUV(vec3 p) { vec4 s = g.sm * vec4(p, 1.); return vec3(s.x * .5 + .5, s.y * .5 + .5, s.z - .0007); }
float shadow1(vec3 p) { return textureLod(tSh, shUV(p), 0.); }
// the same 2x2 filtered comparison for vertex shaders, done by hand on a non-comparison view of the map
float shadow1v(vec3 p) {
  vec3 s = shUV(p);
  ivec2 sz = textureSize(tShV, 0); vec2 st = s.xy * vec2(sz) - .5; vec2 f = fract(st); ivec2 i = ivec2(floor(st)); ivec2 mx = sz - 1;
  float a = step(s.z, texelFetch(tShV, clamp(i, ivec2(0), mx), 0).r);
  float b = step(s.z, texelFetch(tShV, clamp(i + ivec2(1, 0), ivec2(0), mx), 0).r);
  float c = step(s.z, texelFetch(tShV, clamp(i + ivec2(0, 1), ivec2(0), mx), 0).r);
  float d = step(s.z, texelFetch(tShV, clamp(i + ivec2(1, 1), ivec2(0), mx), 0).r);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float shadow4(vec3 p) {
  vec3 s = shUV(p); float e = 1.8 / SHADOW;
  return (textureLod(tSh, vec3(s.xy + vec2(-e, -e), s.z), 0.) + textureLod(tSh, vec3(s.xy + vec2(e, -e), s.z), 0.)
        + textureLod(tSh, vec3(s.xy + vec2(-e, e), s.z), 0.) + textureLod(tSh, vec3(s.xy + vec2(e, e), s.z), 0.)) * .25;
}
float shadow9(vec3 p) {
  if (LOW) { return shadow1(p); }
  vec3 s = shUV(p); float e = 2.1 / SHADOW; float a = 0.;
  for (int x = -1; x <= 1; x++) { for (int y = -1; y <= 1; y++) { a += textureLod(tSh, vec3(s.xy + vec2(float(x), float(y)) * e, s.z), 0.); } }
  return a / 9.;
}
vec2 cuv(vec3 p) { return p.xz - g.sun.xz * (p.y / g.sun.y); }
vec3 caus(vec3 p, float d) {
  vec2 q = cuv(p);
  vec2 oo = vec2(.004, .0025);
  vec3 a = vec3(texture(tW, q / 3.3 + oo).r, texture(tW, q / 3.3).r, texture(tW, q / 3.3 - oo).r);
  float b = texture(tW, q.yx / 6.9 + .37).r;
  vec3 c = min(pow(a, vec3(2.3)) * 5. * (.45 + b * 1.3), vec3(4.));
  return mix(c, vec3(.33), ss(35., 100., d));
}
float caus2(vec3 p, float d) {
  vec2 q = cuv(p);
  float c = min(pow(texture(tW, q / 4.1).r, 1.4) * 2.6 * (.45 + texture(tW, q.yx / 6.9 + .37).r * 1.3), 2.6);
  return mix(c, .33, ss(35., 100., d));
}
vec3 sunE(float y, float z) { return SUNC * exp(kd(z) * (min(y, 0.) / g.sun.y)) * (.5 + .5 * sat(-y / 30.)); }
vec4 vol(vec3 p) { return textureLod(tV, (p - vec3(-192., -56., -192.)) / vec3(384., 60., 384.), 0.); }
vec3 amb(vec3 p, vec3 n, float sky, float z) {
  float up = n.y * .5 + .5;
  return mix(vec3(.22, .60, .80), vec3(.34, .56, .82), z) * exp(kd(z) * min(p.y, 0.) * 1.2) * (.3 + .7 * sky) * (.24 + .76 * up * up) * 1.3 * (.55 + .45 * sat(-p.y / 30.)) + vec3(.003, .010, .016);
}
float zone(vec3 p) { return mix(g.sun.w, textureLod(tM, p.xz / 384. + .5, 0.).b, .2); }
vec3 side(vec3 p, vec3 n, float open, float z) { return mix(WCOL, PCOL, z) * exp(kd(z) * min(p.y, 0.)) * open * (1. - abs(n.y)) * .7; }
// skylight at most 150 m along the ray: past that, terrain and the background behind it get the same haze
vec3 fog(vec3 c, vec3 wp, float z) {
  vec3 v = wp - g.cam.xyz; float d = length(v); vec3 rd = v / d;
  return c * exp(-sg(z) * d) * ss(230., 185., d) + fogIn(g.cam.xyz, rd, d, z, g.sun.xyz) * (.58 + .42 * vol(g.cam.xyz + rd * min(d, 150.)).g);
}
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

// ---------------------------------------------------------------- solid meshes (terrain, rocks, set pieces, sponges, coral)
const vsSolid = (Q: Quality): string => `${HEADER}${sceneB(Q)}
layout(location = 0) in vec3 aP;
layout(location = 1) in vec4 aN;
layout(location = 2) in vec4 iA;
layout(location = 3) in vec4 iB;
layout(location = 4) in vec4 iC;
out vec3 vWp; out vec3 vN; out vec3 vOp; out vec3 vOn; flat out vec4 vM; flat out vec4 vQ; out float vAo;
void main() {
  float sc = iA.w;
  if (iC.x < 1.5 && iC.z > 1.5 && g.res.x > 0.) { sc *= 1. - ss(iC.z * .7, iC.z, distance(iA.xyz, g.cam.xyz) / g.mis.z); }
  vec3 w = iA.xyz + qrot(iB, aP * sc);
  w.y += sin(g.cam.w * .3 + iC.y * 40.) * iC.w;
  gl_Position = g.vp * vec4(w, 1.); vWp = w; vN = qrot(iB, aN.xyz); vOp = aP * iA.w + iC.y * 37.; vOn = aN.xyz;
  vM = iC; vQ = iB; vAo = aN.w;
}
`;
const fsSolid = (Q: Quality): string => `${HEADER}${sceneB(Q)}
in vec3 vWp; in vec3 vN; in vec3 vOp; in vec3 vOn; flat in vec4 vM; flat in vec4 vQ; in float vAo;
out vec4 o;
struct TP { float h; float c; vec3 n; };
TP tri(vec3 p, vec3 n, float s) {
  vec3 w = pow(abs(n), vec3(4.)); w /= (w.x + w.y + w.z);
  vec4 x = texture(tD, p.zy * s); vec4 y = texture(tD, p.xz * s); vec4 z = texture(tD, p.xy * s);
  TP r;
  r.h = x.b * w.x + y.b * w.y + z.b * w.z;
  r.c = x.a * w.x + y.a * w.y + z.a * w.z;
  vec2 a = x.rg * 2. - 1.; vec2 b = y.rg * 2. - 1.; vec2 c = z.rg * 2. - 1.;
  r.n = vec3(0., a.y, a.x) * w.x + vec3(b.x, 0., b.y) * w.y + vec3(c.x, c.y, 0.) * w.z;
  return r;
}
void main() {
  int mt = int(vM.x + .5); float sd = vM.y; float fl_ = gl_FrontFacing ? 1. : -1.;
  vec3 on = normalize(vOn) * fl_; vec3 n0 = normalize(vN) * fl_;
  float dist = length(vWp - g.cam.xyz);
  float ts = mt >= 2 ? vM.z : 1.;
  TP A = tri(vOp, on, .1 * ts); TP B = tri(vOp, on, .43 * ts); TP C = tri(vOp, on, 1.9 * ts); TP F = tri(vOp, on, 6.7 * ts);
  float fk = ss(10., 1.5, dist) * (mt <= 1 ? 1. : 0.);
  vec4 Wd = texture(tD, vec2(vOp.x * .06, (vOp.y + vOp.z) * .7));
  float big = texture(tD, vOp.xz * .013 + vOp.y * .021).a;
  float big2 = texture(tD, vOp.zx * .031 + vOp.y * .043 + .37).a;
  float sgro = 0.;
  vec4 sk = texture(tD, vec2((vOp.x + vOp.z) * .33, vOp.y * .035));
  vec4 sk2 = texture(tD, vec2((vOp.x - vOp.z) * 1.1, vOp.y * .11));
  vec4 gm = texture(tM, vWp.xz / 384. + .5);
  vec3 ca = caus(vWp, dist);
  float hgt = A.h * .5 + B.h * .35 + C.h * .15;
  float bump = 1.7; float gloss = .1; vec3 alb = vec3(0.); vec3 emi = vec3(0.); float vao = 1.; float flu = 0.;
  float flt = ss(.72, .93, n0.y);
  if (mt <= 1) {
    // layered rock: grey / olive / brown beds, warm encrustation patches, algae on up-facing parts
    float st = vOp.y * .55 + A.h * 1.6 + big * 5. + big2 * 3.;
    float bed = hs(floor(st)); float sf = fract(st);
    alb = mix(vec3(.11, .12, .13), vec3(.33, .30, .25), sat(A.c * 1.5 - .25));
    alb = mix(alb, mix(vec3(.26, .19, .10), vec3(.20, .22, .14), bed), ss(.42, .66, big) * .7);
    alb *= mix(.72, 1.15, bed) * (1. - .45 * ss(.12, .0, sf) * (1. - abs(on.y)));
    float enc = ss(.46, .6, big2 * .6 + B.c * .5) * ss(.3, .6, hgt);
    alb = mix(alb, mix(vec3(.34, .07, .10), vec3(.40, .25, .07), ss(.45, .6, A.c)) * (.5 + .8 * B.h), enc * .75);
    alb = mix(alb, vec3(.50, .50, .46) * (.5 + .7 * C.h), ss(.60, .70, B.c * .6 + C.c * .5) * .5);
    float alg = ss(-.1, .6, n0.y) * ss(.3, .52, B.c * .55 + big * .5);
    alb = mix(alb, vec3(.035, .14, .07), alg * .8);
    alb *= (.22 + 1.3 * hgt) * mix(1., .62 + .76 * F.h, fk);
    sgro = -ss(.14, .0, sf) * (1. - abs(on.y)) * 1.2;
    if (mt == 0) {
      alb = mix(alb, vec3(.13, .15, .14) * (.55 + .6 * B.h), flt * gm.a * .7);
      float mg = flt * sat(gm.r * 1.5 - .45 + (B.c - .5) * 1.6) * ss(.35, .6, A.h) * ss(-34., -40., vWp.y);
      alb = mix(alb, vec3(.20, .02, .12) * (.4 + .9 * B.h), mg * .8);
      flu = mg * .35;
      alb = mix(alb, alb * vec3(.85, .8, 1.4) + vec3(.015, .0, .05), gm.b * .8);
    }
  } else if (mt == 2) {
    // whale fluke: smooth pale stone with dark streaks running along its length
    alb = mix(vec3(.42, .47, .48), vec3(.10, .13, .15), ss(.40, .62, sk.a * .6 + sk2.b * .5)) * (.75 + .3 * B.h);
    alb = mix(alb, vec3(.60, .64, .62), ss(.62, .75, sk2.a) * .5);
    gloss = .9; bump = .3;
  } else if (mt == 3) {
    alb = mix(vec3(.13, .085, .05), vec3(.36, .25, .14), Wd.b) * (.6 + .5 * B.h);
    float pk = fract(atan(vOp.z, 2. - vOp.y) * 7.);
    alb *= .35 + .65 * ss(0., .12, min(pk, 1. - pk));
    alb = mix(alb, vec3(.08, .22, .16), ss(.5, .7, A.c) * .6);
    gloss = .2; bump = .7;
  } else if (mt == 4) {
    float hue = fract(sd * 7.31);
    alb = mix(vec3(.60, .17, .08), vec3(.64, .35, .10), fract(hue * 3.));
    if (hue > .75) { alb = vec3(.44, .18, .42); }
    alb *= (.45 + .75 * B.h) * (.7 + .3 * C.h);
    vao = vAo * vAo; gloss = .2; bump = 1.4; flu = .55;
  } else {
    float hue = fract(sd * 5.73);
    alb = mix(vec3(.80, .08, .10), vec3(.90, .22, .40), fract(hue * 4.));
    if (hue > .7) { alb = vec3(.88, .42, .10); }
    if (hue > .9) { alb = vec3(.55, .22, .75); }
    alb *= (.4 + .8 * B.h) * (.5 + .9 * vAo * vAo);
    alb = mix(alb, vec3(1., .75, .6), ss(.8, 1., vAo) * .35);
    emi = alb * .01; flu = .75; gloss = .25; bump = 1.5;
  }
  float rip = mt == 0 ? flt * gm.a * cos((vWp.x * .8 + vWp.z * .35) * 5. + A.c * 9.) * .65 : 0.;
  vec3 N = normalize(qrot(vQ, normalize(on + (A.n * .85 + B.n * .65 + C.n * .45 * ss(60., 12., dist) + F.n * .5 * fk) * bump + vec3(.8, sgro, .35) * vec3(rip, 1., rip))));
  vec3 L = g.sun.xyz; vec3 V = normalize(g.cam.xyz - vWp);
  vec4 v1 = vol(vWp + n0 * 1.5); vec4 v2 = vol(vWp + n0 * 4.5);
  float ao = (sat((v1.r - .5) * 8.) * .55 + sat((v2.r - .5) * 2.7) * .45) * vao * ss(.12, .6, hgt);
  float z = zone(vWp);
  vec3 E = sunE(vWp.y, z) * shadow9(vWp + n0 * .35);
  float ndl = sat(dot(N, L));
  vec3 am = (amb(vWp, N, v1.g, z) + side(vWp, N, sat((v2.r - .5) * 2.7), z)) * ao;
  vec3 dl = E * ndl * (.10 + mix(vec3(.33), ca, ss(.1, .45, dot(n0, L))) * 2.5);
  vec3 c = alb * (dl + am) + emi + alb * flu * dot(dl + am, vec3(.1, .5, .5));
  vec3 Hh = normalize(V + L);
  c += E * (.25 + ca) * pow(sat(dot(N, Hh)), mix(10., 70., gloss)) * gloss * ndl * 1.8;
  vec3 R = reflect(-V, N);
  c += (amb(vWp, R, v1.g, z) + side(vWp, R, sat((v2.r - .5) * 2.7), z)) * ao * (.08 + gloss) * .6 * pow(1. - sat(dot(N, V)), 2.5);
  o = fin(fog(c, vWp, z));
}
`;

// ---------------------------------------------------------------- leaves (kelp, grasses, ground cover)
const LEAF_COMMON = `
vec2 sway(vec2 p, float h, float t) {
  float ph = dot(p, vec2(.031, .017));
  float a = .024 * pow(max(h, 0.), 1.25);
  return a * (vec2(sin(t * .5 + ph + h * .09), cos(t * .37 + ph * 1.3 + h * .07)) + .35 * vec2(sin(t * 1.3 + ph * 3. + h * .3), cos(t * 1.1 + ph * 2. + h * .23)));
}
float shape2(float v) { return sin(3.14159 * sat(v)); }
vec3 pal(float h) {
  if (h < .3) { return vec3(1., .62, .08); }
  if (h < .6) { return vec3(.12, 1., .22); }
  if (h < .8) { return vec3(.2, .85, 1.); }
  return vec3(1., .3, .8);
}
`;
const vsLeaf = (Q: Quality, rows: number, far: number): string => `${HEADER}${sceneB(Q)}${LEAF_COMMON}
#define ROWS ${rows}.
#define FAR ${far}.
layout(location = 0) in vec4 iA;
layout(location = 1) in vec4 iB;
layout(location = 2) in vec4 iC;
out vec3 vWp; out vec3 vN; out vec2 vUv;
flat out vec3 vCol; flat out vec4 vPr; flat out vec2 vSd; flat out vec3 vSpc;
void main() {
  float u = float(gl_VertexID & 1) * 2. - 1.; float v = sin(float(gl_VertexID >> 1) / (ROWS - 1.) * 1.5708);
  int ty = int(iC.x * 255. + .5); float s1 = iC.y; float s2 = iC.z;
  float t = g.cam.w;
  float len = iA.w; float hA = iB.w;
  float cy = cos(iB.x); float sy = sin(iB.x); float ct = cos(iB.y); float st = sin(iB.y);
  vec3 d = vec3(st * cy, ct, st * sy); vec3 pe = vec3(ct * cy, -st, ct * sy); vec3 sd = vec3(-sy, 0., cy);
  // per type: x sparkle prob, y translucency, z iridescence, w emissive
  vec3 col = vec3(0.); vec4 pr = vec4(0.); vec3 spc = vec3(0.); vec2 shp = vec2(.75, .7); float wav = 1.; float fls = 1.;
  float hsel = hs(s1 * 13.7 + s2 * 71.3);
  switch (ty) {
    case 0: col = mix(vec3(.11, .125, .022), vec3(.04, .10, .04), s1); col = mix(col, vec3(.25, .17, .025), step(.72, s2)); pr = vec4(.24, .9, 0., 0.); spc = pal(hsel * .72); shp = vec2(.5, .32); wav = 1.9; break;
    case 1: col = vec3(.10, .11, .035); pr = vec4(0., .2, 0., 0.); shp = vec2(.05, .1); wav = .3; fls = .3; break;
    case 2: col = mix(vec3(.05, .20, .16), vec3(.12, .26, .22), s1); col = mix(col, vec3(.30, .14, .24), step(.85, s2)); pr = vec4(.05, 1.0, .25, 0.); spc = vec3(.6, 1., .9); shp = vec2(.45, .35); wav = 2.2; break;
    case 3: col = mix(vec3(.02, .05, .065), vec3(.05, .03, .08), s1); col = mix(col, vec3(.09, .03, .09), step(.8, s2)); pr = vec4(.2, .85, .55, .02); spc = mix(vec3(.5, .35, 1.), vec3(.2, 1., .7), step(.6, hsel)); shp = vec2(.7, .6); wav = 2.4; break;
    case 4: col = mix(vec3(.30, .15, .02), vec3(.42, .25, .04), s1); pr = vec4(.2, 1., .1, 0.); spc = vec3(1., .85, .5); shp = vec2(.5, .4); wav = 1.8; break;
    case 5: col = mix(vec3(.85, .05, .40), vec3(.60, .10, .80), step(.7, s1)); col = mix(col, vec3(.95, .25, .55), step(.75, s2)); pr = vec4(.22, .8, 0., .30); spc = vec3(1., .35, .8); shp = vec2(.6, .6); fls = 2.; break;
    case 6: col = mix(vec3(.80, .16, .16), vec3(.92, .36, .42), s1); pr = vec4(.06, 1., 0., .10); spc = vec3(1., .5, .5); shp = vec2(.4, .3); wav = 2.; break;
    default: col = mix(vec3(.05, .40, .36), vec3(.10, .52, .58), s1); pr = vec4(.1, .9, .2, .04); spc = vec3(.3, 1., .9); shp = vec2(.6, .5); break;
  }
  pr.x = step(hs(s1 * 91.7 + s2 * 37.1 + iB.x), pr.x);
  float k = (iC.w - .3) * 2.0 + sin(t * (.8 + s1) * fls + s2 * 40. + hA * .25) * .10 * fls;
  float wph = v * (3. + 5. * s2) + s1 * 30. + t * 1.1;
  float wv = sin(wph) * .12 * wav;
  float kq = k * 1.7; float ka = abs(kq) < .06 ? .06 : kq;
  float sK = sin(ka * v); float cK = cos(ka * v);
  vec3 c = iA.xyz + len * (d * (sK / ka) + pe * ((1. - cK) / ka + wv * v));
  float sl = sK + wv + cos(wph) * .10 * wav * v * (3. + 5. * s2);
  vec3 N = normalize(pe * cK - d * sl); vec3 T0 = normalize(d * cK + pe * sl);
  float tw = (s1 - .5) * 2.4 * v + sin(t * .9 + s2 * 20.) * .25 * v;
  vec3 S = sd * cos(tw) + N * sin(tw); vec3 N2 = N * cos(tw) - sd * sin(tw);
  float shape = pow(max(sin(3.14159 * pow(v, shp.x)), 0.), shp.y);
  bool shp_ = g.res.x == 0.;
  float cd = distance(iA.xyz, g.cam.xyz); float far = FAR * g.mis.z;
  float nearK = shp_ ? 0. : 1. - ss(26., 40., cd);
  float farK = shp_ ? 1. : (1. - ss(far * .8, far, cd)) * ss(.6, 2.2, distance(c, g.cam.xyz)) * ss(len * 1.1 + .5, len * 2.2 + 1.2, distance(iA.xyz + d * (len * .5), g.cam.xyz));
  float ruf = sin(v * 10. + s2 * 30. + t * .6) * iB.z * .36 * u * shape2(v) * nearK;
  vec3 p = c + S * (u * farK * (shp_ ? (ty == 1 ? 0. : max(iB.z * .5, .09) * shape) : iB.z * .5 * shape));
  p += N2 * ruf;
  vec2 sw = sway(iA.xz, hA + (p.y - iA.y), t);
  p.x += sw.x; p.z += sw.y;
  gl_Position = g.vp * vec4(p, 1.); vWp = p;
  vN = normalize(N2 + S * u * .55 - T0 * cos(v * 10. + s2 * 30. + t * .6) * u * .7 * nearK); vUv = vec2(u, v);
  vCol = col; vPr = pr; vSd = vec2(s1, s2); vSpc = spc;
}
`;
const fsLeaf = (Q: Quality): string => `${HEADER}${sceneB(Q)}
in vec3 vWp; in vec3 vN; in vec2 vUv;
flat in vec3 vCol; flat in vec4 vPr; flat in vec2 vSd; flat in vec3 vSpc;
out vec4 o;
void main() {
  float dist = length(vWp - g.cam.xyz);
  float ca = caus2(vWp, dist);
  vec3 n = normalize(vN); if (!gl_FrontFacing) { n = -n; }
  vec3 V = normalize(g.cam.xyz - vWp); vec3 L = g.sun.xyz;
  float z = zone(vWp);
  vec4 lt = texture(tD, vec2(vUv.x * .13 + vSd.x * 3.7, vUv.y * .8 + vSd.y * 5.3));
  vec4 vv = vol(vWp + vec3(0., .8, 0.));
  vec3 E = sunE(vWp.y, z) * shadow1(vWp + L * .3);
  float ndl = dot(n, L);
  vec3 alb = vCol * (.72 + .28 * ss(0., .25, abs(vUv.x))) * mix(.5, 1.12, vUv.y) * (1. - .45 * ss(30., 8., dist) * ss(.6, 1., sin(vUv.y * 40. - abs(vUv.x) * 7. + vSd.x * 40.))) * (.58 + .42 * ss(0., .13, abs(vUv.x))) * (.5 + 1.0 * lt.b) * (.65 + .7 * lt.a);
  float ndv = sat(dot(n, V));
  vec3 ir = .5 + .5 * cos(TAU * (vec3(0., .33, .67) + ndv * 1.1 + vSd.x * .22 + vUv.y * .5 + .55));
  alb = mix(alb, alb * .5 + ir * vec3(.15, .13, .30), vPr.z * (1. - ndv) * .8);
  float tr = (max(-ndl, 0.) * .85 + .15) * vPr.y;
  vec3 trc = alb * mix(vec3(1.), vec3(1.5, 1.4, .75), sat(vPr.y) * (1. - vPr.z));
  float aov = sat((vv.r - .5) * 6.) * mix(.4, 1., vUv.y);
  vec3 am = (amb(vWp, n, vv.g, z) + amb(vWp, -n, vv.g, z) * vPr.y * .55 * vec3(1.1, 1.15, .7) + side(vWp, n, sat((vv.r - .5) * 4.), z) * .6) * (.3 + .7 * aov);
  vec3 c = E * (.06 + ca * 1.5) * (alb * max(ndl, 0.) + trc * tr) + alb * am;
  vec3 Hh = normalize(V + L);
  c += E * (pow(sat(dot(n, Hh)), 40.) * (.45 + ir * vPr.z * 2.) + pow(sat(dot(n, Hh)), 9.) * .07) + am * ir * vPr.z * pow(1. - ndv, 3.) * 1.5;
  c += E * trc * vPr.y * pow(sat(dot(-V, L)), 3.) * 1.2;
  c += alb * vPr.w * (.5 + 3. * dot(am + E * .3, vec3(.1, .5, .5)));
  // sparkle: whole-leaf glints that twinkle slowly
  float tw = pow(.5 + .5 * sin(g.cam.w * (.5 + vSd.y * 1.4) + vSd.x * 90.), 5.);
  float m = ss(.2, .0, abs(vUv.y - (.35 + .45 * vSd.y))) * (1. - vUv.x * vUv.x);
  float lit = .35 + E.g * 1.2;
  c += vSpc * vPr.x * (.1 + tw) * m * lit * .6;
  o = fin(fog(c, vWp, z));
}
`;
// glints: tiny twinkling specks around the kelp (additive)
const vsGlint = (Q: Quality): string => `${HEADER}${sceneB(Q)}${LEAF_COMMON}
layout(location = 0) in vec4 iA;
layout(location = 1) in vec4 iB;
out vec2 vUv; flat out vec3 vCol;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.; float t = g.cam.w;
  vec3 p = iA.xyz; vec2 sw = sway(iA.xz, iA.w, t); p.x += sw.x; p.z += sw.y;
  p += .1 * vec3(sin(t * .7 + iB.x * 50.), sin(t * .9 + iB.x * 70.), cos(t * .8 + iB.x * 90.));
  float d = length(p - g.cam.xyz);
  vUv = q; vCol = vec3(0.);
  if (d > 120. || dot(p - g.cam.xyz, g.fwd.xyz) < -1.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  float tw = pow(.5 + .5 * sin(t * (.35 + .9 * hs(iB.x)) + iB.x * 100.), 4.);
  float sz = min(max(iB.z, d * .0026), d * .0045);
  vec3 w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * sz;
  gl_Position = g.vp * vec4(w, 1.);
  float z = zone(p);
  float lit = .3 + 1.8 * shadow1v(p) * sunE(p.y, z).g;
  float e = iB.z / sz;
  vCol = pal(iB.y) * (.12 + tw * 1.7) * lit * e * e * exp(-SIG.g * d) * ss(.4, 1.5, d) * 17.;
}
`;
const FS_GLINT = `${HEADER}
in vec2 vUv; flat in vec3 vCol;
out vec4 o;
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
void main() {
  float r = dot(vUv, vUv);
  o = vec4(min(vCol * exp(-r * 7.) * (1. - ss(.7, 1., r)), vec3(10.)), 0.);
}
`;

// ---------------------------------------------------------------- fish + mantas
const ANIM_IO_VS = `
layout(location = 0) in vec3 aP;
layout(location = 1) in vec4 aN;
layout(location = 2) in vec4 iA;
layout(location = 3) in vec4 iB;
out vec3 vWp; out vec3 vN; out vec3 vOp; flat out float vSd; out float vLt;
`;
const ANIM_IO_FS = `
in vec3 vWp; in vec3 vN; in vec3 vOp; flat in float vSd; in float vLt;
out vec4 o;
`;
const vsFish = (Q: Quality): string => `${HEADER}${sceneB(Q)}${ANIM_IO_VS}
void main() {
  float s = iB.x; vec3 h = vec3(hs(s), hs(s + .37), hs(s + .71));
  float R = iA.w; float t = g.cam.w;
  float ta = t * iB.y + iB.w * 6.3 + (h.x - .5) * (26. / R);
  float ph = iB.w * 17.;
  vec3 P = iA.xyz + vec3(R * cos(ta), 2.2 * sin(3. * ta + ph), R * .6 * sin(ta));
  vec3 T = normalize(vec3(-R * sin(ta), 6.6 * cos(3. * ta + ph), R * .6 * cos(ta))) * sign(iB.y);
  vec3 S = normalize(cross(vec3(0., 1., 0.), T)); vec3 Up = cross(T, S);
  vec3 off = S * ((h.y - .5) * 5. + sin(t * .6 + s * 40.) * .5) + Up * ((h.z - .5) * 3.2 + cos(t * .5 + s * 31.) * .4);
  vec3 l = aP * iB.z * (.75 + .5 * h.z);
  l.z += sin(t * 9. + s * 50. + l.x * 5.) * .22 * (.25 * iB.z - l.x);
  vec3 w = P + off + T * l.x + Up * l.y + S * l.z;
  gl_Position = g.vp * vec4(w, 1.); vWp = w; vN = T * aN.x + Up * aN.y + S * aN.z; vOp = aP; vSd = s;
  vLt = shadow1v(w);
}
`;
const fsFish = (Q: Quality): string => `${HEADER}${sceneB(Q)}${ANIM_IO_FS}
void main() {
  vec3 n = normalize(vN); vec3 L = g.sun.xyz; vec3 V = normalize(g.cam.xyz - vWp);
  float z = zone(vWp); vec4 vv = vol(vWp);
  vec3 alb = mix(vec3(.50, .68, .80), vec3(.10, .22, .40), ss(-.05, .2, vOp.y));
  alb = mix(alb, vec3(.95, .8, .3), step(.86, fract(vSd * 7.7)) * .6);
  vec3 E = sunE(vWp.y, z) * vLt;
  vec3 c = alb * (E * (.25 + .75 * sat(dot(n, L))) + amb(vWp, n, vv.g, z) * 1.3);
  c += E * pow(sat(dot(n, normalize(V + L))), 24.) * 1.6 + vec3(.3, .6, .7) * pow(1. - sat(dot(n, V)), 3.) * .25 * vv.g;
  o = fin(fog(c, vWp, z));
}
`;
const vsManta = (Q: Quality): string => `${HEADER}${sceneB(Q)}${ANIM_IO_VS}
void main() {
  float t = g.cam.w; float R = iA.w; float sz = iB.z;
  float ta = t * iB.y + iB.x;
  vec3 P = iA.xyz + vec3(R * cos(ta), 2.5 * sin(2. * ta + iB.w), R * .75 * sin(ta));
  vec3 T = normalize(vec3(-R * sin(ta), 5. * cos(2. * ta + iB.w) * 1., R * .75 * cos(ta))) * sign(iB.y);
  vec3 S = normalize(cross(vec3(0., 1., 0.), T)); vec3 Up = cross(T, S);
  float bank = -.28 * sign(iB.y);
  vec3 S2 = S * cos(bank) + Up * sin(bank); Up = Up * cos(bank) - S * sin(bank); S = S2;
  float u = aN.w; float au = abs(u);
  float fp = t * 1.25 + iB.w * 5. - au * 1.2;
  float amp = .36 * pow(au, 1.6);
  vec3 l = aP;
  l.y += amp * sin(fp) - .1 * sin(t * 1.25 + iB.w * 5.);
  float tail = ss(-.5, -1.9, l.z) * step(au, .001);
  l.x += tail * sin(t * .8 + l.z * 2.) * .12;
  float sl = (.576 * pow(au, .6) * sin(fp) - .43 * pow(au, 1.6) * cos(fp)) * sign(u);
  vec3 ln = normalize(vec3(aN.x - sl * aN.y, aN.y + sl * aN.x, aN.z));
  vec3 w = P + (S * l.x + Up * l.y + T * l.z) * sz;
  gl_Position = g.vp * vec4(w, 1.); vWp = w; vN = S * ln.x + Up * ln.y + T * ln.z; vOp = aP; vSd = iB.w;
  vLt = 1.;
}
`;
const fsManta = (Q: Quality): string => `${HEADER}${sceneB(Q)}${ANIM_IO_FS}
void main() {
  float dist = length(vWp - g.cam.xyz);
  vec3 ca = caus(vWp, dist);
  vec4 tx = texture(tD, vOp.xz * .9 + vSd);
  vec3 n = normalize(vN + (vec3(tx.r, 0., tx.g) - vec3(.5, 0., .5)) * .5); vec3 L = g.sun.xyz; vec3 V = normalize(g.cam.xyz - vWp);
  float z = zone(vWp); vec4 vv = vol(vWp);
  float top = ss(-.2, .25, normalize(vN).y);
  float au = abs(vOp.x);
  float gill = ss(.25, .0, abs(au - .13) * 8.) * ss(.04, .12, vOp.z) * ss(.34, .26, vOp.z) * ss(.2, .8, sin(vOp.z * 110.));
  vec3 belly = vec3(.13, .17, .21) * (.6 + .6 * tx.b) * (1. - .7 * gill);
  belly = mix(belly, vec3(.05, .08, .11), sat(ss(.45, .9, au + tx.a * .35) + ss(-.1, -.4, vOp.z + tx.b * .2) * .7));
  vec3 back = vec3(.04, .065, .10) + vec3(.10, .16, .2) * ss(.5, .75, tx.a);
  back = mix(back, vec3(.36, .46, .52), ss(.25, .0, abs(au - .26) * 3.5 + abs(vOp.z - .12) * 5.) * .8);
  vec3 alb = mix(belly, back, top);
  vec3 E = sunE(vWp.y, z) * shadow4(vWp + n * .3);
  float ndv = sat(dot(n, V));
  vec3 ir = .5 + .5 * cos(TAU * (vec3(0., .33, .67) + ndv * 1.1 + tx.a * 1.5 + .55));
  vec3 fillN = vec3(n.x, abs(n.y) * .55 + .25, n.z);
  vec3 c = alb * (E * sat(dot(n, L)) * (.3 + ca) + amb(vWp, fillN, vv.g, z) * 1.1 + side(vWp, n, 1., z) * .8);
  c += ir * vec3(.35, .16, .6) * (.07 + .22 * tx.b) * (.4 + E.g * .2 * ca.g) * (1. - top * .3);
  c += E * pow(sat(dot(n, normalize(V + L))), 30.) * .5 * (.3 + ca);
  vec3 sky = amb(vWp, vec3(0., 1., 0.), vv.g, z);
  c += alb * sky * ca * .45 * (1. - top) + sky * pow(1. - ndv, 3.) * .35;
  o = fin(fog(c, vWp, z));
}
`;

// ---------------------------------------------------------------- water surface seen from below
const vsSurf = (Q: Quality): string => `${HEADER}${sceneB(Q)}
out vec3 vWp;
void main() {
  vec2 p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
  vWp = vec3(g.cam.x + p.x * 900., 0., g.cam.z + p.y * 900.);
  gl_Position = g.vp * vec4(vWp, 1.);
}
`;
const fsSurf = (Q: Quality): string => `${HEADER}${sceneB(Q)}
in vec3 vWp;
out vec4 o;
void main() {
  vec3 v = vWp - g.cam.xyz; float d = length(v); vec3 V = v / d;
  float fl = ss(260., 60., d);
  vec2 s = (texture(tW, vWp.xz / 13.).ba + texture(tW, vWp.zx / 4.7 + .2).ba * .7 + texture(tW, vWp.xz / 37. + .6).ba * .8) * fl;
  vec3 n = normalize(vec3(-s.x * .8, -1., -s.y * .8));
  float ci = sat(dot(V, -n));
  float k = 1. - 1.769 * (1. - ci * ci);
  float win = ss(0., .22, k);
  vec3 rr = refract(V, n, 1.33);
  float sd = max(dot(rr, g.sun.xyz), 0.);
  float fr = pow(1. - sqrt(max(k, 0.)), 5.);
  vec3 sky = (vec3(.30, .78, 1.) * 1.3 * clamp(1. + 3.8 * (s.x * .6 - s.y * .8), .25, 3.) + vec3(1., .95, .85) * (pow(sd, 60.) * 1.3 + pow(sd, 500.) * 12.)) * (1. - fr);
  float z = zone(vWp);
  vec3 R = reflect(V, n);
  vec3 refl = fogIn(vWp, R, 300., z, g.sun.xyz) * 1.15;
  vec3 c = mix(refl, sky, win);
  o = fin(fog(c, vWp, z));
}
`;
// behind everything: where no terrain is drawn (it stops at ~240 m) the water looks as it does at that distance
const vsBack = (Q: Quality): string => `${HEADER}${sceneB(Q)}
out vec3 vWp;
void main() {
  vec2 p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
  vWp = g.cam.xyz + g.fwd.xyz + g.right.xyz * (p.x * g.right.w) + g.up.xyz * (p.y * g.up.w);
  gl_Position = vec4(p, 1., 1.);
}
`;
const fsBack = (Q: Quality): string => `${HEADER}${sceneB(Q)}
in vec3 vWp;
out vec4 o;
void main() {
  vec3 p = g.cam.xyz + normalize(vWp - g.cam.xyz) * 240.;
  o = fin(fog(vec3(0.), p, zone(p)));
}
`;

// ---------------------------------------------------------------- sprites: bubbles (alpha) and drifting particles (additive)
const SPR_VS_IO = `
out vec2 vUv; flat out vec4 vPr; out vec3 vWp;
vec2 quad(int i) { return vec2(float(i & 1), float(i >> 1)) * 2. - 1.; }
`;
const SPR_FS_IO = `
in vec2 vUv; flat in vec4 vPr; in vec3 vWp;
out vec4 o;
`;
const vsBub = (Q: Quality): string => `${HEADER}${sceneB(Q)}${SPR_VS_IO}
layout(location = 0) in vec4 iA;
layout(location = 1) in vec4 iB;
void main() {
  vec2 q = quad(gl_VertexID); float t = g.cam.w;
  float life = fract(t * iB.y / iB.z + iB.x);
  float h = life * iB.z;
  vec3 p = iA.xyz + vec3(0., h, 0.);
  float wob = iB.w * (.3 + h * .035);
  p.x += sin(t * 1.7 + iB.x * 50. + h * .6) * wob + sin(h * .13 + iB.x * 9.) * iB.w * 2.;
  p.z += cos(t * 1.3 + iB.x * 33. + h * .5) * wob + cos(h * .11 + iB.x * 7.) * iB.w * 2.;
  float sz = iA.w * (.55 + .7 * life) * ss(0., .03, life) * ss(0., -1.2, p.y);
  vec3 w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * sz;
  gl_Position = g.vp * vec4(w, 1.); vUv = q; vWp = p;
  vPr = vec4(iB.x, sz, shadow1v(p), 0.);
}
`;
const fsBub = (Q: Quality): string => `${HEADER}${sceneB(Q)}${SPR_FS_IO}
void main() {
  float t = g.cam.w;
  float an = atan(vUv.y, vUv.x + 1e-4);
  float big = ss(.04, .22, vPr.y);
  float r = length(vUv) / (.9 + big * .05 * sin(an * 3. + t * 5. + vPr.x * 40.) + big * .02 * sin(an * 5. - t * 7.));
  float aa = fwidth(r) * 1.5;
  float disc = 1. - ss(1. - aa, 1., r);
  float rim = ss(.55, .98, r);
  float hl = ss(.34, .0, length(vUv - vec2(-.36, .42))) + .5 * ss(.2, .0, length(vUv - vec2(.4, -.42)));
  float z = zone(vWp);
  vec3 E = sunE(vWp.y, z) * (.25 + .75 * vPr.z);
  vec3 hi = fogIn(vWp, vec3(0., 1., 0.), 80., z, g.sun.xyz) * 1.5;
  vec3 lo = fogIn(vWp, vec3(0., -1., 0.), 80., z, g.sun.xyz);
  vec3 c = mix(lo, hi, ss(-.5, .8, vUv.y + rim * .4)) * (.5 + 1.2 * rim) + E * hl * 1.6;
  float al = disc * sat(.03 + rim * rim * rim * .9 + hl);
  vec3 v = vWp - g.cam.xyz; float d = length(v);
  float T = exp(-SIG.g * d) * ss(1.2, 3., d);
  c = c * T + fogIn(g.cam.xyz, v / d, d, z, g.sun.xyz) * (1. - T);
  al *= mix(.35, 1., T);
  o = vec4(min(max(c * al, vec3(0.)), vec3(20.)), al);
}
`;
const vsSnow = (Q: Quality): string => `${HEADER}${sceneB(Q)}${SPR_VS_IO}
layout(location = 0) in vec4 iA;
void main() {
  vec2 q = quad(gl_VertexID); float t = g.cam.w;
  float B = 44.;
  vec3 p = iA.xyz * B + vec3(t * .22, t * .05, t * .13) + .5 * vec3(sin(t * .3 + iA.x * 60.), sin(t * .23 + iA.y * 50.), cos(t * .27 + iA.z * 70.));
  p = g.cam.xyz + (fract((p - g.cam.xyz) / B + .5) - .5) * B;
  float d = length(p - g.cam.xyz);
  float sz = (.012 + .045 * iA.w * iA.w * iA.w);
  vec3 w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * max(sz, d * .0011);
  gl_Position = g.vp * vec4(w, 1.); vUv = q; vWp = p;
  float fade = ss(B * .5, B * .32, d) * ss(.6, 2.5, d) * min(1., sz / (d * .0011)) * ss(-.3, -1.5, p.y);
  float tw = .6 + .4 * sin(t * (1. + iA.w * 2.) + iA.x * 100.);
  vPr = vec4(fade * tw, shadow1v(p), iA.w, d);
}
`;
const fsSnow = (Q: Quality): string => `${HEADER}${sceneB(Q)}${SPR_FS_IO}
void main() {
  float r = length(vUv);
  float m = ss(1., .2, r);
  float z = zone(vWp);
  vec3 c = (sunE(vWp.y, z) * vPr.y * .8 + amb(vWp, vec3(0., 1., 0.), 1., z) * .3) * mix(vec3(1.), vec3(.7, 1., .9), vPr.z);
  o = vec4(min(max(c * m * m * vPr.x * exp(-SIG.g * vPr.w), vec3(0.)), vec3(8.)), 0.);
}
`;

// ---------------------------------------------------------------- treasures (new in the port)
const TREASURE_COMMON = `
vec4 qy(float a) { return vec4(0., sin(a * .5), 0., cos(a * .5)); }
// resting spot + the bob of the boulder it may rest on + its own gentle float (all off under reduced motion)
vec3 trPos(vec4 a, vec4 c, float t, float mo) {
  vec3 p = a.xyz;
  p.y += sin(t * .3 + c.w * 40.) * c.z;
  p.y += (sin(t * 1.1 + c.y * 20.) * .5 + .5) * .035 * mo;
  return p;
}
vec3 kindCol(int k) {
  if (k == 0) { return vec3(.78, .86, 1.); }   // moon pearl: moonlight
  if (k == 1) { return vec3(.45, 1., .72); }   // sea-glass lantern
  if (k == 2) { return vec3(1., .74, .36); }   // brass key
  if (k == 3) { return vec3(.72, .64, 1.); }   // ghost shell: spectral
  return vec3(1., .68, .3);                    // sigil coin
}
float pulseOf(float t, float seed, float mo) { return mix(.8, .55 + .45 * sin(t * 1.6 + seed * 6.2831853), mo); }
`;
const vsTreasure = (Q: Quality): string => `${HEADER}${sceneB(Q)}${TREASURE_COMMON}
layout(location = 0) in vec3 aP;
layout(location = 1) in vec4 aN;
layout(location = 2) in vec4 iA;
layout(location = 3) in vec4 iB;
layout(location = 4) in vec4 iC;
out vec3 vWp; out vec3 vN; out vec3 vOp; out float vAux; flat out vec4 vC;
void main() {
  float t = g.cam.w; float mo = g.mis.w;
  vec3 c0 = trPos(iA, iC, t, mo);
  float d = distance(c0, g.cam.xyz);
  float sc = 1. - ss(26., 34., d);
  vec4 q = qy(iC.y * 6.2831853 + t * .4 * mo);
  vec3 w = c0 + qrot(q, qrot(iB, aP * iA.w * sc));
  gl_Position = g.vp * vec4(w, 1.); vWp = w; vN = qrot(q, qrot(iB, aN.xyz)); vOp = aP; vAux = aN.w; vC = iC;
}
`;
const fsTreasure = (Q: Quality): string => `${HEADER}${sceneB(Q)}${TREASURE_COMMON}
in vec3 vWp; in vec3 vN; in vec3 vOp; in float vAux; flat in vec4 vC;
out vec4 o;
void main() {
  int kind = int(vC.x + .5);
  float t = g.cam.w; float mo = g.mis.w;
  float pulse = pulseOf(t, vC.y, mo);
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  vec3 V = normalize(g.cam.xyz - vWp); vec3 L = g.sun.xyz; vec3 Hh = normalize(V + L);
  float dist = length(vWp - g.cam.xyz);
  float z = zone(vWp); vec4 vv = vol(vWp);
  vec3 E = sunE(vWp.y, z) * (.35 + .65 * shadow1(vWp + n * .12));
  float ndl = sat(dot(n, L)); float ndv = sat(dot(n, V)); float ndh = sat(dot(n, Hh));
  vec3 ca = caus(vWp, dist);
  vec3 ir = .5 + .5 * cos(TAU * (vec3(0., .33, .67) + ndv * 1.2 + vC.y));
  vec3 alb; vec3 emi = vec3(0.); float gloss = .3; float spec = .5;
  if (kind == 0) { // moon pearl resting in an open clam
    if (vAux > .6) {
      alb = mix(vec3(.9, .9, .95), ir, .3 * (1. - ndv)); gloss = 1.; spec = 1.6;
      emi = vec3(.75, .82, 1.) * .6 * pulse * (.45 + .55 * pow(1. - ndv, 2.));
    } else {
      float rib = .5 + .5 * cos(atan(vOp.z, vOp.x) * 16.);
      alb = mix(vec3(.5, .38, .37), vec3(.86, .72, .68), rib) * (vAux < .25 ? .55 : 1.);
      gloss = .35; emi = vec3(.35, .3, .4) * .06 * pulse;
    }
  } else if (kind == 1) { // sea-glass lantern with a candle glow inside
    if (vAux > .6) {
      alb = vec3(.22, .58, .48);
      float core = ss(.11, .0, length(vec2(length(vOp.xz), (vOp.y - .1) * .8)));
      emi = mix(vec3(.35, .95, .72) * .55, vec3(1., .78, .42) * 1.6, core) * pulse;
      gloss = .9; spec = 1.2;
    } else { alb = vec3(.07, .06, .05); gloss = .5; spec = .7; }
  } else if (kind == 2) { // brass key
    alb = vec3(.78, .56, .24) * (.86 + .14 * sin(vOp.x * 90. + vOp.z * 40.)); gloss = .85; spec = 2.4;
    emi = vec3(1., .72, .35) * .2 * pulse;
  } else if (kind == 3) { // ghost shell
    alb = mix(vec3(.66, .64, .86), vec3(.96, .93, 1.), vAux); alb = mix(alb, ir, .22);
    emi = vec3(.72, .66, 1.) * (.35 + .45 * pow(1. - ndv, 2.)) * pulse; gloss = .6; spec = 1.;
  } else { // sigil coin: an engraved ring with six spokes and a dot
    float r = length(vOp.xz); float an = atan(vOp.z, vOp.x);
    float spoke = abs(fract(an * 6. / TAU + .5) - .5) * TAU / 6. * r;
    float groove = max(max(ss(.004, .0, abs(r - .05)), ss(.0035, .0, abs(r - .031))), max(ss(.0045, .0, r), ss(.003, .0, spoke) * step(r, .031) * step(.008, r)));
    float face = step(.6, vAux);
    alb = vec3(.86, .63, .25) * (1. - .55 * groove * face); gloss = .8; spec = 2.;
    emi = vec3(1., .7, .35) * (.18 + .25 * groove * face) * pulse;
  }
  vec3 am = amb(vWp, n, vv.g, z);
  vec3 c = alb * (E * ndl * (.25 + ca) + am * 1.2);
  c += E * (.25 + ca) * pow(ndh, mix(12., 90., gloss)) * spec * ndl;
  c += am * pow(1. - ndv, 3.) * .5 * gloss;
  c += emi;
  o = fin(fog(c, vWp, z));
}
`;
const vsTreasureGlow = (Q: Quality): string => `${HEADER}${sceneB(Q)}${TREASURE_COMMON}
layout(location = 2) in vec4 iA;
layout(location = 3) in vec4 iB;
layout(location = 4) in vec4 iC;
out vec2 vUv; flat out vec3 vCol;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
  float t = g.cam.w; float mo = g.mis.w;
  vec3 p = trPos(iA, iC, t, mo) + vec3(0., .1, 0.);
  float d = length(p - g.cam.xyz);
  float pulse = pulseOf(t, iC.y, mo);
  // only from fairly close: full within ~9 m, gone by ~22 m
  float fade = ss(22., 9., d) * ss(.2, .9, d);
  float sz = .62 + .14 * pulse;
  vec3 w = p + (g.right.xyz * q.x + g.up.xyz * q.y) * sz;
  gl_Position = fade > 0. ? g.vp * vec4(w, 1.) : vec4(0., 0., 2., 1.);
  vUv = q;
  // brighter in the sunlit shallows, where the water itself is bright, so it reads the same everywhere
  float lum = sunE(p.y, zone(p)).g;
  vCol = kindCol(int(iC.x + .5)) * (.3 + .7 * pulse) * fade * exp(-SIG.g * d) * 1.1 * (1. + 1.4 * ss(.5, 1.6, lum));
}
`;
const FS_TREASURE_GLOW = `${HEADER}
in vec2 vUv; flat in vec3 vCol;
out vec4 o;
void main() {
  float r = dot(vUv, vUv);
  o = vec4(vCol * (exp(-r * 4.5) * .55 + exp(-r * 24.) * 1.4) * clamp(1. - r, 0., 1.), 0.);
}
`;

// ---------------------------------------------------------------- volumetric light shafts (half res)
const fsRays = (Q: Quality): string => `${HEADER}${sceneG(Q)}
uniform sampler2DShadow tSh;
uniform sampler2D tW;
uniform sampler2D tDp;
uniform sampler3D tV;
out vec4 o;
void main() {
  float dp = texelFetch(tDp, ivec2(gl_FragCoord.xy) * 2, 0).r;
  vec2 uv = gl_FragCoord.xy * 2. * g.res.zw;
  vec2 nd = uv * 2. - 1.;
  vec3 rv = g.fwd.xyz + g.right.xyz * (nd.x * g.right.w) + g.up.xyz * (nd.y * g.up.w);
  float rl = length(rv); vec3 rd = rv / rl;
  float zl = min(g.fwd.w / max(1. - dp, 1e-6), 6e4);
  float tm = min(zl * rl, 120.);
  if (rd.y > 1e-4) { tm = min(tm, -g.cam.y / rd.y); }
  vec3 ro = g.cam.xyz; vec3 sx = g.sun.xyz; vec3 k = kd(g.sun.w); vec3 sgz = sg(g.sun.w);
  float dt = tm / ${Q.rayn}.;
  float j = ign(gl_FragCoord.xy);
  vec3 acc = vec3(0.);
  for (int n = 0; n < ${Q.rayn}; n++) {
    float t = (float(n) + j) * dt;
    vec3 p = ro + rd * t;
    vec4 s = g.sm * vec4(p, 1.);
    float vis = textureLod(tSh, vec3(s.x * .5 + .5, s.y * .5 + .5, s.z - .0006), 0.);
    vec2 q = p.xz - sx.xz * (p.y / sx.y);
    float pat = ss(.3, .7, textureLod(tW, q / 27., 2.5).r) * ss(.15, .6, textureLod(tW, q.yx / 11. + .3, 2.).r);
    float ov = textureLod(tV, (p - vec3(-192., -56., -192.)) / vec3(384., 60., 384.), 0.).r;
    float mist = sat(1. - (ov - .5) * 3.4);
    acc += exp(-sgz * t + k * (p.y / sx.y)) * (vis * (.012 + pat * 6.) * (1. + 1.2 * mist * mist));
  }
  float mu = max(dot(rd, sx), 0.);
  float ph = mix(.2 + 2.0 * mu * mu * mu, .8, g.sun.w);
  vec3 wc = mix(WCOL + vec3(.04, .07, .05), PCOL + vec3(.28, .16, .12), g.sun.w);
  o = vec4(min(acc * dt * sgz * wc * SUNC * ph * g.mis.y * (1. - .55 * g.sun.w), vec3(20.)), zl);
}
`;
// depth-aware 3x3 blur of the half-res shafts (hides the sampling dither)
const FS_RBLUR = `${HEADER}
uniform sampler2D tR;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); ivec2 mx = textureSize(tR, 0) - 1;
  vec4 c = texelFetch(tR, p, 0);
  vec3 acc = vec3(0.); float ws = 0.;
  for (int y = -1; y <= 1; y++) { for (int x = -1; x <= 1; x++) {
    vec4 r = texelFetch(tR, clamp(p + ivec2(x, y), ivec2(0), mx), 0);
    float w = 1. / (.03 + abs(r.a - c.a) / c.a);
    acc += r.rgb * w; ws += w;
  } }
  o = vec4(acc / ws, c.a);
}
`;

// ---------------------------------------------------------------- final composite
const fsPost = (Q: Quality): string => `${HEADER}${sceneG(Q)}
uniform sampler2D tS;
uniform sampler2D tR;
uniform sampler2D tB;
uniform sampler2D tDp;
out vec4 o;
vec3 sat3(vec3 x) { return clamp(x, vec3(0.), vec3(1.)); }
vec3 tmap(vec3 x) { return sat3((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)); }
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy * g.res.zw;
  float zf = min(g.fwd.w / max(1. - texelFetch(tDp, px, 0).r, 1e-6), 6e4);
  // depth-aware upsample of the half-res shafts
  vec2 h = gl_FragCoord.xy * .5 - .5; vec2 b = floor(h); vec2 f = h - b; ivec2 bi = ivec2(b);
  ivec2 mx = textureSize(tR, 0) - 1;
  vec3 acc = vec3(0.); float ws = 0.;
  for (int k = 0; k < 4; k++) {
    ivec2 of = ivec2(k & 1, k >> 1);
    vec4 r = texelFetch(tR, clamp(bi + of, ivec2(0), mx), 0);
    float bw = mix(1. - f.x, f.x, float(of.x)) * mix(1. - f.y, f.y, float(of.y));
    float w = (bw + .02) / (.02 + abs(r.a - zf) / zf);
    acc += r.rgb * w; ws += w;
  }
  vec3 c = texelFetch(tS, px, 0).rgb + acc / ws;
  vec3 bl = textureLod(tB, uv, 0.).rgb;
  c = mix(c, bl, .06) + bl * .03;
  c *= g.mis.x;
  vec2 q = uv - .5;
  c *= 1. - dot(q, q) * .55;
  c = tmap(c);
  float l0 = dot(c, vec3(.2126, .7152, .0722));
  float l = mix(l0, l0 * l0 * (3. - 2. * l0), .55);
  c *= l / max(l0, 1e-4);
  c = mix(c, vec3(l), ss(.55, 1., l) * .1);
  c = mix(vec3(l), c, .93) + vec3(.008, .002, 0.);
  c = pow(max(c, vec3(0.)), vec3(1. / 2.2));
  float nn = ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + 37.) - 1.;
  o = vec4(c + nn / 255., 1.);
}
`;

export type ProgramName =
  | 'dens' | 'detail' | 'water' | 'down0' | 'down' | 'up'
  | 'solid' | 'solidSh' | 'leaf9' | 'leaf5' | 'leaf3' | 'leafS' | 'leafSh' | 'glint'
  | 'fish' | 'manta' | 'surf' | 'back' | 'bub' | 'snow'
  | 'treasure' | 'treasureGlow' | 'rays' | 'rblur' | 'post';

/** Every program's sources for one quality level. */
export function shaderSources(Q: Quality): Record<ProgramName, { vs: string; fs: string }> {
  return {
    dens: { vs: VS_TRI, fs: FS_DENS },
    detail: { vs: VS_TRI, fs: FS_DETAIL },
    water: { vs: VS_TRI, fs: fsWater(Q.water) },
    down0: { vs: VS_TRI, fs: FS_DOWN0 },
    down: { vs: VS_TRI, fs: FS_DOWN },
    up: { vs: VS_TRI, fs: FS_UP },
    solid: { vs: vsSolid(Q), fs: fsSolid(Q) },
    solidSh: { vs: vsSolid(Q), fs: FS_DEPTH },
    leaf9: { vs: vsLeaf(Q, 9, 150), fs: fsLeaf(Q) },
    leaf5: { vs: vsLeaf(Q, 5, 150), fs: fsLeaf(Q) },
    leaf3: { vs: vsLeaf(Q, 3, 150), fs: fsLeaf(Q) },
    leafS: { vs: vsLeaf(Q, 3, 70), fs: fsLeaf(Q) },
    leafSh: { vs: vsLeaf(Q, 3, 150), fs: FS_DEPTH },
    glint: { vs: vsGlint(Q), fs: FS_GLINT },
    fish: { vs: vsFish(Q), fs: fsFish(Q) },
    manta: { vs: vsManta(Q), fs: fsManta(Q) },
    surf: { vs: vsSurf(Q), fs: fsSurf(Q) },
    back: { vs: vsBack(Q), fs: fsBack(Q) },
    bub: { vs: vsBub(Q), fs: fsBub(Q) },
    snow: { vs: vsSnow(Q), fs: fsSnow(Q) },
    treasure: { vs: vsTreasure(Q), fs: fsTreasure(Q) },
    treasureGlow: { vs: vsTreasureGlow(Q), fs: FS_TREASURE_GLOW },
    rays: { vs: VS_TRI, fs: fsRays(Q) },
    rblur: { vs: VS_TRI, fs: FS_RBLUR },
    post: { vs: VS_TRI, fs: fsPost(Q) },
  };
}

/** Texture unit of each sampler name (the same in every program). */
export const SAMPLER_UNITS: Record<string, number> = {
  tSh: 0, tW: 1, tD: 2, tV: 3, tM: 4, tS: 5, tR: 6, tB: 7, tDp: 8, t: 9, tShV: 11,
};
