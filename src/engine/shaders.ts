/**
 * The same look written twice. Both read one 18 x vec4 uniform block (filled in compositor.ts), so
 * change them together.
 */

export const WGSL = /* wgsl */ `
struct U {
  view: vec4f,   // art -> ndc: scale.xy, offset.xy
  time: vec4f,   // now, grow time, kind (0 paint, 1 words), move (0 draws, 1 pops, 2 drifts in)
  px: vec4f,     // target width, height, art aspect, pixels per art unit
  look: vec4f,   // relief, word boldness, live, light background
  tone: vec4f,   // exposure, contrast, saturation, ink mode
  a: vec4f, b: vec4f, c: vec4f,
  bg: vec4f,     // rgb, alpha
  spot: vec4f,   // x, y, radius, amount
  under: vec4f,  // photo amount, paper grain, stroke opacity (words: faintest ink), cut background
  blit: vec4f,   // scale, offset.xy in pixels, photo inside letters
  poke: array<vec4f, 4>, // x, y, radius, strength
  film: vec4f,   // flight 0..1 (below 0: none), scale from the last picture, cut of the photo underneath, grain fixed to the canvas
  shift: vec4f,  // offset.xy from the last picture
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var atlas: texture_2d_array<f32>;
@group(0) @binding(3) var photo: texture_2d<f32>;
@group(0) @binding(4) var mask: texture_2d<f32>;
@group(1) @binding(0) var layerTex: texture_2d<f32>;

const PI = 3.14159265;

fn hue(h: f32) -> vec3f {
  let k = abs(fract(vec3f(h) + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0;
  return mix(vec3f(1.0), clamp(k, vec3f(0.0), vec3f(1.0)), 0.72);
}

fn grade(src: vec3f, p: vec2f, seed: f32) -> vec4f {
  var c = max((src * u.tone.x - 0.5) * u.tone.y + 0.5, vec3f(0.0));
  c /= max(1.0, max(c.r, max(c.g, c.b))); // brighten without shifting the hue
  let l = clamp(dot(c, vec3f(0.3, 0.59, 0.11)), 0.0, 1.0);
  c = clamp(mix(vec3f(l), c, u.tone.z), vec3f(0.0), vec3f(1.0));
  let mode = u.tone.w;
  if (mode < 0.5) { return vec4f(c, 1.0); }
  if (mode < 1.5) {
    if (l < 0.5) { return vec4f(mix(u.a.rgb, u.b.rgb, l * 2.0), 1.0); }
    return vec4f(mix(u.b.rgb, u.c.rgb, l * 2.0 - 1.0), 1.0);
  }
  var ink = mix(u.a.rgb, u.b.rgb, smoothstep(0.1, 0.9, p.y * 0.7 + p.x / u.px.z * 0.3));
  if (mode > 3.5) {
    if (seed < 0.34) { ink = u.a.rgb; } else if (seed < 0.67) { ink = u.b.rgb; } else { ink = u.c.rgb; }
  } else if (mode > 2.5) {
    ink = hue(p.y * 0.75 + p.x * 0.35);
  }
  if (u.look.w > 0.5) { return vec4f(ink, 1.0 - l); }
  return vec4f(mix(ink, vec3f(1.0), smoothstep(0.72, 1.0, l) * 0.4), pow(l, 0.75));
}

fn spotlight(p: vec2f) -> f32 {
  let d = distance(p, u.spot.xy) / u.spot.z;
  return 1.0 - u.spot.w * smoothstep(0.55, 1.15, d);
}

/** How much of the person is at this point; 1 everywhere when the background stays. */
fn subject(p: vec2f) -> f32 {
  let m = textureSampleLevel(mask, samp, p / vec2f(u.px.z, 1.0), 0.0).r;
  return mix(1.0, m, u.under.w);
}

struct VOut {
  @builtin(position) pos: vec4f,
  @location(4) at: vec2f, // the spot in the photo this fragment belongs to
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) col: vec4f,
  @location(2) @interpolate(flat) rot: vec2f,
  @location(3) @interpolate(flat) misc: vec4f, // grow, bend, layer, pixel height
}

@vertex
fn vsInstance(
  @builtin(vertex_index) vi: u32,
  @location(0) centre: vec2f, @location(1) size: vec2f, @location(2) birth: f32,
  @location(3) ab: vec2f, @location(4) col: vec4f, @location(5) extraTo: vec4f,
  // The same stroke in the picture it is leaving.
  @location(6) centre0: vec2f, @location(7) size0: vec2f, @location(8) ab0: vec2f, @location(9) col0: vec4f, @location(10) extra0: vec4f,
) -> VOut {
  var o: VOut;
  let words = u.time.z > 0.5;
  let g = clamp((u.time.x - birth) / u.time.y, 0.0, 1.0);
  if (g <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); return o; }
  let e = 1.0 - pow(1.0 - g, 3.0);
  var extra = extraTo;
  var seed = extra.y;
  var p = centre;
  var home = centre;
  var hs = size;
  var ang = ab.x * PI;
  var bend = ab.y;
  var src = col.rgb;
  var shown = 1.0;
  if (u.film.x >= 0.0) {
    // A gust crosses the picture: strokes lift off from the left, tumble, and settle into the next one.
    let start = centre0 * u.film.y + u.shift.xy;
    let late = clamp(start.x / u.px.z, 0.0, 1.0) * 0.65 + fract(extra.y * 5.3) * 0.35;
    let t = clamp(u.film.x * 2.0 - late, 0.0, 1.0);
    let m = t * t * (3.0 - 2.0 * t);
    let air = sin(m * PI);
    let r = fract(extra.y * 9.7 + extra0.y * 3.1);
    home = mix(start, centre, m);
    p = home + vec2f(0.1 + 0.3 * r + 0.07 * sin(m * 7.0 + r * 21.0), -0.06 - 0.24 * extra.y + 0.07 * cos(m * 6.0 + r * 17.0)) * air;
    let was = ab0.x * PI;
    let turn = ang - was;
    ang = was + (turn - round(turn / (2.0 * PI)) * 2.0 * PI) * m + (r - 0.4) * 6.0 * air;
    hs = mix(size0 * u.film.y, size, m) * (1.0 - 0.42 * air);
    bend = mix(ab0.y, ab.y, m);
    src = mix(col0.rgb, col.rgb, m);
    shown = mix(col0.a, col.a, m);
    if (m < 0.5) { extra = extra0; }
    seed = mix(extra0.y, extraTo.y, m);
  }
  if (u.look.z > 0.5) {
    let uv = p / vec2f(u.px.z, 1.0);
    src = textureSampleLevel(photo, samp, uv, 0.0).rgb;
    if (!words) {
      let k = vec2f(0.3, 0.59);
      let d = hs.x * 0.6;
      let gx = dot(textureSampleLevel(photo, samp, uv + vec2f(d / u.px.z, 0.0), 0.0).rg - textureSampleLevel(photo, samp, uv - vec2f(d / u.px.z, 0.0), 0.0).rg, k);
      let gy = dot(textureSampleLevel(photo, samp, uv + vec2f(0.0, d), 0.0).rg - textureSampleLevel(photo, samp, uv - vec2f(0.0, d), 0.0).rg, k);
      if (gx * gx + gy * gy > 0.004) { ang = atan2(gy, gx) + PI * 0.5; }
    }
  }
  var alpha = spotlight(home) * shown;
  if (u.look.z > 0.5 && !words) { alpha *= smoothstep(0.3, 0.6, subject(p)); }
  if (words) {
    // Tiles a few pixels tall close their gaps, or the pixel grid would show as banding.
    hs *= mix(1.054, 1.0, smoothstep(2.0, 7.0, hs.y * 2.0 * u.px.w));
  }
  if (u.time.w > 1.5) {
    // Drift: carried in on a breeze, turning, and slowing down to land.
    let away = pow(1.0 - g, 2.4);
    let wave = sin(away * 5.0 + seed * 12.0 + p.y * 6.0);
    p += vec2f(-0.42 - 0.3 * seed, -0.16 + 0.12 * wave) * away;
    ang += away * (seed - 0.35) * 7.0;
    hs *= mix(1.5, 1.0, e);
    alpha *= smoothstep(0.0, 0.12, g);
  } else if (u.time.w > 0.5) {
    hs *= e * (1.0 + 0.22 * sin(g * PI));
    alpha *= smoothstep(0.0, 0.25, g);
  }
  for (var i = 0; i < 4; i++) {
    let k = u.poke[i];
    if (k.w == 0.0) { continue; }
    let d = p - k.xy;
    let f = exp(-dot(d, d) / (k.z * k.z)) * k.w;
    p += d / (length(d) + 0.02) * f * (0.6 + seed * 0.8);
    ang += f * 9.0 * (seed - 0.5);
  }
  let gr = grade(src, home, seed);
  var rgb = gr.rgb;
  if (words) { alpha *= mix(gr.a, 1.0, u.blit.w); } else { rgb = mix(u.bg.rgb, rgb, gr.a); }
  rgb *= 0.93 + 0.14 * fract(seed * 7.31);
  let corner = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  let grow = vec2f(1.0, 1.0 + select(abs(bend) * 0.67, 0.0, words));
  let c = cos(ang);
  let s = sin(ang);
  let q = corner * grow * hs;
  let turned = vec2f(q.x * c - q.y * s, q.x * s + q.y * c);
  o.at = home + turned;
  p += turned;
  o.pos = vec4f(p * u.view.xy + u.view.zw, 0.0, 1.0);
  o.uv = corner * grow;
  o.col = vec4f(rgb, alpha);
  o.rot = vec2f(c, s);
  o.misc = vec4f(e, select(bend, extra.z, words), round(extra.x * 255.0) + round(extra.w * 255.0) / 256.0, hs.y * 2.0 * u.px.w);
  return o;
}

@fragment
fn fsInstance(v: VOut) -> @location(0) vec4f {
  let words = u.time.z > 0.5;
  let y = v.uv.y + select(v.misc.y * (v.uv.x * v.uv.x - 0.33), 0.0, words);
  // misc.z is the page number, with the place where the word starts on it as its fraction.
  let across = fract(v.misc.z) * 256.0 / 255.0 + (v.uv.x * 0.5 + 0.5) * select(1.0, v.misc.y, words);
  let t = textureSample(atlas, samp, vec2f(across, y * 0.5 + 0.5), i32(floor(v.misc.z)));
  let w = max(fwidth(t.r), 0.0001);
  if (words) {
    // The photo shows through the letters, and the letters grow bolder where it needs ink.
    let g = grade(textureSampleLevel(photo, samp, v.at / vec2f(u.px.z, 1.0), 0.0).rgb, v.at, 0.5);
    let l = select(dot(g.rgb, vec3f(0.3, 0.59, 0.11)), g.a, u.tone.w > 1.5);
    let bold = u.look.y + (l - 0.45) * 0.2 * u.blit.w;
    let sharp = clamp((t.r - 0.5 + bold) / w + 0.5, 0.0, 1.0);
    // Words too small to read turn into tone, so give them more ink.
    let ink = mix(2.1, 1.0, smoothstep(3.0, 16.0, v.misc.w));
    let soft = clamp(t.g * (1.0 + bold * 3.0) * ink, 0.0, 1.0);
    var a = mix(soft, sharp, smoothstep(40.0, 90.0, v.misc.w)) * v.col.a;
    a *= mix(1.0, max(g.a, u.under.z), u.blit.w) * smoothstep(0.4, 0.8, subject(v.at));
    if (u.time.w < 0.5) { a *= smoothstep(0.0, 0.2, v.misc.x * 1.2 - (v.uv.x * 0.5 + 0.5)); }
    let rgb = mix(v.col.rgb, g.rgb, u.blit.w) * mix(t.b, 1.0, 0.25);
    return vec4f(rgb * a, a);
  }
  var a = t.r * v.col.a * u.under.z;
  if (u.time.w < 0.5) { a *= smoothstep(0.0, 0.25, v.misc.x * 1.3 - (v.uv.x * 0.5 + 0.5)); }
  let n = t.ba * 2.0 - 1.0;
  let lit = -(n.x * v.rot.x - n.y * v.rot.y) * 0.6 - (n.x * v.rot.y + n.y * v.rot.x) * 0.8;
  let relief = u.look.x;
  var c = v.col.rgb * (1.0 + (t.g - 0.5) * 0.4 * (0.35 + relief) + lit * relief * 0.55);
  c += vec3f(pow(max(lit, 0.0), 3.0) * relief * 0.5);
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * a, a);
}

fn hash(p: vec2f) -> f32 {
  let q = fract(p * vec2f(0.1031, 0.1130));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x * 7.0);
}
fn value(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + 1.0), s.x), s.y);
}

struct FOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f }

@vertex
fn vsFull(@builtin(vertex_index) vi: u32) -> FOut {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  return FOut(vec4f(p, 0.0, 1.0), p);
}

@fragment
fn fsBackdrop(v: FOut) -> @location(0) vec4f {
  let p = (v.ndc - u.view.zw) / u.view.xy;
  let g = grade(textureSampleLevel(photo, samp, p / vec2f(u.px.z, 1.0), 0.0).rgb, p, 0.1);
  let amount = u.under.x * spotlight(p) * mix(1.0, textureSampleLevel(mask, samp, p / vec2f(u.px.z, 1.0), 0.0).r, u.film.z) * f32(all(p >= vec2f(0.0)) && p.x <= u.px.z && p.y <= 1.0);
  let a = mix(u.bg.a, 1.0, amount);
  // Paper: long soft fibres plus fine tooth.
  let q = select(p, v.pos.xy / u.px.y, u.film.w > 0.5);
  let tooth = value(q * 420.0) * 0.6 + value(q * vec2f(38.0, 210.0)) * 0.4 - 0.5;
  // The page around has no grain, so it fades out before the edge of the canvas.
  let rim = (1.0 - smoothstep(0.8, 1.0, abs(v.ndc.x))) * (1.0 - smoothstep(0.8, 1.0, abs(v.ndc.y)));
  let paper = clamp(u.bg.rgb + tooth * rim * u.under.y, vec3f(0.0), vec3f(1.0));
  return vec4f(mix(paper * u.bg.a, mix(paper, g.rgb, g.a), amount), a);
}

@fragment
fn fsBlit(v: FOut) -> @location(0) vec4f {
  let uv = (v.pos.xy * u.blit.x + u.blit.yz) / u.px.xy;
  let c = textureSampleLevel(layerTex, samp, uv, 0.0);
  let inside = step(0.0, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
  return c * inside;
}
`;

const GLSL_COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision mediump sampler2DArray;
layout(std140) uniform U {
  vec4 view; vec4 time; vec4 px; vec4 look; vec4 tone;
  vec4 a; vec4 b; vec4 c; vec4 bg; vec4 spot; vec4 under; vec4 blit; vec4 poke[4];
  vec4 film; vec4 shift;
} u;
uniform sampler2D photo;
uniform sampler2D mask;
const float PI = 3.14159265;

vec3 hue(float h) {
  vec3 k = abs(fract(vec3(h) + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0;
  return mix(vec3(1.0), clamp(k, 0.0, 1.0), 0.72);
}
vec4 grade(vec3 src, vec2 p, float seed) {
  vec3 c = max((src * u.tone.x - 0.5) * u.tone.y + 0.5, vec3(0.0));
  c /= max(1.0, max(c.r, max(c.g, c.b)));
  float l = clamp(dot(c, vec3(0.3, 0.59, 0.11)), 0.0, 1.0);
  c = clamp(mix(vec3(l), c, u.tone.z), 0.0, 1.0);
  float mode = u.tone.w;
  if (mode < 0.5) return vec4(c, 1.0);
  if (mode < 1.5) return vec4(l < 0.5 ? mix(u.a.rgb, u.b.rgb, l * 2.0) : mix(u.b.rgb, u.c.rgb, l * 2.0 - 1.0), 1.0);
  vec3 ink = mix(u.a.rgb, u.b.rgb, smoothstep(0.1, 0.9, p.y * 0.7 + p.x / u.px.z * 0.3));
  if (mode > 3.5) ink = seed < 0.34 ? u.a.rgb : seed < 0.67 ? u.b.rgb : u.c.rgb;
  else if (mode > 2.5) ink = hue(p.y * 0.75 + p.x * 0.35);
  if (u.look.w > 0.5) return vec4(ink, 1.0 - l);
  return vec4(mix(ink, vec3(1.0), smoothstep(0.72, 1.0, l) * 0.4), pow(l, 0.75));
}
float spotlight(vec2 p) {
  return 1.0 - u.spot.w * smoothstep(0.55, 1.15, distance(p, u.spot.xy) / u.spot.z);
}
float subject(vec2 p) {
  return mix(1.0, textureLod(mask, p / vec2(u.px.z, 1.0), 0.0).r, u.under.w);
}
`;

export const GLSL_INSTANCE_VS = GLSL_COMMON + /* glsl */ `
layout(location=0) in vec2 centre;
layout(location=1) in vec2 size;
layout(location=2) in float birth;
layout(location=3) in vec2 ab;
layout(location=4) in vec4 col;
layout(location=5) in vec4 extraTo;
layout(location=6) in vec2 centre0;
layout(location=7) in vec2 size0;
layout(location=8) in vec2 ab0;
layout(location=9) in vec4 col0;
layout(location=10) in vec4 extra0;
out vec2 vUv;
flat out vec4 vCol;
flat out vec2 vRot;
flat out vec4 vMisc;
out vec2 vAt;
void main() {
  bool words = u.time.z > 0.5;
  float g = clamp((u.time.x - birth) / u.time.y, 0.0, 1.0);
  vUv = vec2(0.0); vCol = vec4(0.0); vRot = vec2(1.0, 0.0); vMisc = vec4(0.0); vAt = vec2(0.0);
  if (g <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float e = 1.0 - pow(1.0 - g, 3.0);
  vec4 extra = extraTo;
  float seed = extra.y;
  vec2 p = centre;
  vec2 home = centre;
  vec2 hs = size;
  float ang = ab.x * PI;
  float bend = ab.y;
  vec3 src = col.rgb;
  float shown = 1.0;
  if (u.film.x >= 0.0) {
    vec2 start = centre0 * u.film.y + u.shift.xy;
    float late = clamp(start.x / u.px.z, 0.0, 1.0) * 0.65 + fract(extra.y * 5.3) * 0.35;
    float t = clamp(u.film.x * 2.0 - late, 0.0, 1.0);
    float m = t * t * (3.0 - 2.0 * t);
    float air = sin(m * PI);
    float r = fract(extra.y * 9.7 + extra0.y * 3.1);
    home = mix(start, centre, m);
    p = home + vec2(0.1 + 0.3 * r + 0.07 * sin(m * 7.0 + r * 21.0), -0.06 - 0.24 * extra.y + 0.07 * cos(m * 6.0 + r * 17.0)) * air;
    float was = ab0.x * PI;
    float turn = ang - was;
    ang = was + (turn - floor(turn / (2.0 * PI) + 0.5) * 2.0 * PI) * m + (r - 0.4) * 6.0 * air;
    hs = mix(size0 * u.film.y, size, m) * (1.0 - 0.42 * air);
    bend = mix(ab0.y, ab.y, m);
    src = mix(col0.rgb, col.rgb, m);
    shown = mix(col0.a, col.a, m);
    if (m < 0.5) extra = extra0;
    seed = mix(extra0.y, extraTo.y, m);
  }
  if (u.look.z > 0.5) {
    vec2 uv = p / vec2(u.px.z, 1.0);
    src = textureLod(photo, uv, 0.0).rgb;
    if (!words) {
      vec2 k = vec2(0.3, 0.59);
      float d = hs.x * 0.6;
      float gx = dot(textureLod(photo, uv + vec2(d / u.px.z, 0.0), 0.0).rg - textureLod(photo, uv - vec2(d / u.px.z, 0.0), 0.0).rg, k);
      float gy = dot(textureLod(photo, uv + vec2(0.0, d), 0.0).rg - textureLod(photo, uv - vec2(0.0, d), 0.0).rg, k);
      if (gx * gx + gy * gy > 0.004) ang = atan(gy, gx) + PI * 0.5;
    }
  }
  float alpha = spotlight(home) * shown;
  if (u.look.z > 0.5 && !words) alpha *= smoothstep(0.3, 0.6, subject(p));
  if (words) {
    hs *= mix(1.054, 1.0, smoothstep(2.0, 7.0, hs.y * 2.0 * u.px.w));
  }
  if (u.time.w > 1.5) {
    float away = pow(1.0 - g, 2.4);
    float wave = sin(away * 5.0 + seed * 12.0 + p.y * 6.0);
    p += vec2(-0.42 - 0.3 * seed, -0.16 + 0.12 * wave) * away;
    ang += away * (seed - 0.35) * 7.0;
    hs *= mix(1.5, 1.0, e);
    alpha *= smoothstep(0.0, 0.12, g);
  } else if (u.time.w > 0.5) {
    hs *= e * (1.0 + 0.22 * sin(g * PI));
    alpha *= smoothstep(0.0, 0.25, g);
  }
  for (int i = 0; i < 4; i++) {
    vec4 k = u.poke[i];
    if (k.w == 0.0) continue;
    vec2 d = p - k.xy;
    float f = exp(-dot(d, d) / (k.z * k.z)) * k.w;
    p += d / (length(d) + 0.02) * f * (0.6 + seed * 0.8);
    ang += f * 9.0 * (seed - 0.5);
  }
  vec4 gr = grade(src, home, seed);
  vec3 rgb = gr.rgb;
  if (words) alpha *= mix(gr.a, 1.0, u.blit.w); else rgb = mix(u.bg.rgb, rgb, gr.a);
  rgb *= 0.93 + 0.14 * fract(seed * 7.31);
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 grow = vec2(1.0, 1.0 + (words ? 0.0 : abs(bend) * 0.67));
  float c = cos(ang);
  float s = sin(ang);
  vec2 q = corner * grow * hs;
  vec2 turned = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  vAt = home + turned;
  p += turned;
  gl_Position = vec4(p * u.view.xy + u.view.zw, 0.0, 1.0);
  vUv = corner * grow;
  vCol = vec4(rgb, alpha);
  vRot = vec2(c, s);
  vMisc = vec4(e, words ? extra.z : bend, floor(extra.x * 255.0 + 0.5) + floor(extra.w * 255.0 + 0.5) / 256.0, hs.y * 2.0 * u.px.w);
}
`;

export const GLSL_INSTANCE_FS = GLSL_COMMON + /* glsl */ `
uniform sampler2DArray atlas;
in vec2 vUv;
flat in vec4 vCol;
flat in vec2 vRot;
flat in vec4 vMisc;
in vec2 vAt;
out vec4 frag;
void main() {
  bool words = u.time.z > 0.5;
  float y = vUv.y + (words ? 0.0 : vMisc.y * (vUv.x * vUv.x - 0.33));
  float across = fract(vMisc.z) * 256.0 / 255.0 + (vUv.x * 0.5 + 0.5) * (words ? vMisc.y : 1.0);
  vec4 t = texture(atlas, vec3(across, y * 0.5 + 0.5, floor(vMisc.z)));
  float w = max(fwidth(t.r), 0.0001);
  if (words) {
    vec4 g = grade(textureLod(photo, vAt / vec2(u.px.z, 1.0), 0.0).rgb, vAt, 0.5);
    float l = u.tone.w > 1.5 ? g.a : dot(g.rgb, vec3(0.3, 0.59, 0.11));
    float bold = u.look.y + (l - 0.45) * 0.2 * u.blit.w;
    float sharp = clamp((t.r - 0.5 + bold) / w + 0.5, 0.0, 1.0);
    float ink = mix(2.1, 1.0, smoothstep(3.0, 16.0, vMisc.w));
    float soft = clamp(t.g * (1.0 + bold * 3.0) * ink, 0.0, 1.0);
    float a = mix(soft, sharp, smoothstep(40.0, 90.0, vMisc.w)) * vCol.a;
    a *= mix(1.0, max(g.a, u.under.z), u.blit.w) * smoothstep(0.4, 0.8, subject(vAt));
    if (u.time.w < 0.5) a *= smoothstep(0.0, 0.2, vMisc.x * 1.2 - (vUv.x * 0.5 + 0.5));
    frag = vec4(mix(vCol.rgb, g.rgb, u.blit.w) * mix(t.b, 1.0, 0.25) * a, a);
    return;
  }
  float a = t.r * vCol.a * u.under.z;
  if (u.time.w < 0.5) a *= smoothstep(0.0, 0.25, vMisc.x * 1.3 - (vUv.x * 0.5 + 0.5));
  vec2 n = t.ba * 2.0 - 1.0;
  float lit = -(n.x * vRot.x - n.y * vRot.y) * 0.6 - (n.x * vRot.y + n.y * vRot.x) * 0.8;
  float relief = u.look.x;
  vec3 c = vCol.rgb * (1.0 + (t.g - 0.5) * 0.4 * (0.35 + relief) + lit * relief * 0.55);
  c += vec3(pow(max(lit, 0.0), 3.0) * relief * 0.5);
  frag = vec4(clamp(c, 0.0, 1.0) * a, a);
}
`;

export const GLSL_FULL_VS = /* glsl */ `#version 300 es
out vec2 ndc;
void main() {
  ndc = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

export const GLSL_BACKDROP_FS = GLSL_COMMON + /* glsl */ `
in vec2 ndc;
out vec4 frag;
float hash(vec2 p) {
  vec2 q = fract(p * vec2(0.1031, 0.1130));
  vec2 r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x * 7.0);
}
float value(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), s.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), s.x), s.y);
}
void main() {
  vec2 p = (ndc - u.view.zw) / u.view.xy;
  vec4 g = grade(textureLod(photo, p / vec2(u.px.z, 1.0), 0.0).rgb, p, 0.1);
  float amount = u.under.x * spotlight(p) * mix(1.0, textureLod(mask, p / vec2(u.px.z, 1.0), 0.0).r, u.film.z) * float(p.x >= 0.0 && p.y >= 0.0 && p.x <= u.px.z && p.y <= 1.0);
  vec2 q = u.film.w > 0.5 ? vec2(gl_FragCoord.x, u.px.y - gl_FragCoord.y) / u.px.y : p;
  float tooth = value(q * 420.0) * 0.6 + value(q * vec2(38.0, 210.0)) * 0.4 - 0.5;
  float rim = (1.0 - smoothstep(0.8, 1.0, abs(ndc.x))) * (1.0 - smoothstep(0.8, 1.0, abs(ndc.y)));
  vec3 paper = clamp(u.bg.rgb + tooth * rim * u.under.y, 0.0, 1.0);
  frag = vec4(mix(paper * u.bg.a, mix(paper, g.rgb, g.a), amount), mix(u.bg.a, 1.0, amount));
}
`;

export const GLSL_BLIT_FS = GLSL_COMMON + /* glsl */ `
uniform sampler2D layerTex;
out vec4 frag;
void main() {
  vec2 at = vec2(gl_FragCoord.x, u.px.y - gl_FragCoord.y);
  vec2 uv = (at * u.blit.x + u.blit.yz) / u.px.xy;
  float inside = step(0.0, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
  frag = textureLod(layerTex, vec2(uv.x, 1.0 - uv.y), 0.0) * inside;
}
`;
