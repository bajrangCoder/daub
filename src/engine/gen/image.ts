/** Small numeric image helpers shared by the generators. All run in the worker. */

import type { GenParams } from '../types';

export interface Rgb {
  w: number;
  h: number;
  /** Interleaved RGB, 0..1. */
  d: Float32Array;
}

export function rng(seed: number) {
  let a = (seed * 0x9e3779b1) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number, s: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, 0..1. */
export function noise(x: number, y: number, s: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Area-average resize from RGBA8. Never upscales. */
export function resize(src: Uint8ClampedArray, sw: number, sh: number, maxSide: number): Rgb {
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k));
  const h = Math.max(1, Math.round(sh * k));
  const d = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * sh) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * sw) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * sw + xx) * 4;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
        }
      }
      const n = 1 / ((y1 - y0) * (x1 - x0) * 255);
      const o = (y * w + x) * 3;
      d[o] = r * n;
      d[o + 1] = g * n;
      d[o + 2] = b * n;
    }
  }
  return { w, h, d };
}

function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, ch: number, vertical: boolean) {
  const lines = vertical ? w : h;
  const len = vertical ? h : w;
  const step = (vertical ? w : 1) * ch;
  const lineStep = (vertical ? 1 : w) * ch;
  const inv = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    for (let c = 0; c < ch; c++) {
      const base = l * lineStep + c;
      const first = src[base];
      const last = src[base + (len - 1) * step];
      let sum = first * (r + 1);
      for (let i = 0; i < r; i++) sum += src[base + Math.min(i, len - 1) * step];
      for (let i = 0; i < len; i++) {
        sum += i + r < len ? src[base + (i + r) * step] : last;
        sum -= i - r - 1 >= 0 ? src[base + (i - r - 1) * step] : first;
        dst[base + i * step] = sum * inv;
      }
    }
  }
}

/** Near-gaussian blur: two box passes per axis. Returns the input untouched for tiny radii. */
export function blur(src: Float32Array, w: number, h: number, sigma: number, ch: number): Float32Array {
  const r = Math.round(sigma * 1.2);
  if (r < 1) return src;
  const a = new Float32Array(src.length);
  const b = new Float32Array(src.length);
  boxPass(src, a, w, h, r, ch, false);
  boxPass(a, b, w, h, r, ch, false);
  boxPass(b, a, w, h, r, ch, true);
  boxPass(a, b, w, h, r, ch, true);
  return b;
}

/** Structure tensor (xx, yy, xy) of luminance: tells strokes which way edges run. */
export function tensor(img: Rgb): Float32Array {
  const { w, h, d } = img;
  const l = new Float32Array(w * h);
  for (let i = 0; i < l.length; i++) l[i] = d[i * 3] * 0.3 + d[i * 3 + 1] * 0.59 + d[i * 3 + 2] * 0.11;
  const t = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const yu = Math.max(0, y - 1) * w;
    const yd = Math.min(h - 1, y + 1) * w;
    const yc = y * w;
    for (let x = 0; x < w; x++) {
      const xl = Math.max(0, x - 1);
      const xr = Math.min(w - 1, x + 1);
      const gx = l[yu + xr] + 2 * l[yc + xr] + l[yd + xr] - l[yu + xl] - 2 * l[yc + xl] - l[yd + xl];
      const gy = l[yd + xl] + 2 * l[yd + x] + l[yd + xr] - l[yu + xl] - 2 * l[yu + x] - l[yu + xr];
      const o = (yc + x) * 3;
      t[o] = gx * gx;
      t[o + 1] = gy * gy;
      t[o + 2] = gx * gy;
    }
  }
  return t;
}

/** Edge direction (along the edge) as a double-angle vector, plus how confident it is. */
export function edgeDir(t: Float32Array, i: number): [number, number, number] {
  const xx = t[i * 3];
  const yy = t[i * 3 + 1];
  const xy = t[i * 3 + 2];
  const dx = xx - yy;
  const m = Math.hypot(dx, 2 * xy);
  const energy = xx + yy;
  if (m < 1e-7) return [0, 0, 0];
  const coherence = (m / (energy + 1e-6)) * Math.min(1, energy * 14);
  // The gradient direction rotated by 90 degrees flips the sign in double-angle space.
  return [-dx / m, (-2 * xy) / m, coherence];
}

export interface Photo {
  w: number;
  h: number;
  px: Uint8ClampedArray;
  /** RGBA, same size as `px`; red is how much of the pixel belongs to the person. */
  mask: Uint8ClampedArray | null;
}

/** Mask lookup by photo fraction, 0..1. No mask means everything is subject. */
export function maskReader(p: Photo, on: boolean): (u: number, v: number) => number {
  const { mask, w, h } = p;
  if (!mask || !on) return () => 1;
  return (u, v) => {
    if (u < 0 || v < 0 || u > 1 || v > 1) return 0;
    const x = Math.min(w - 1, (u * w) | 0);
    const y = Math.min(h - 1, (v * h) | 0);
    return mask[(y * w + x) * 4] / 255;
  };
}

/** Drops islands: bright clutter behind someone is not a second person. */
function keepMainFigure(p: Float32Array, w: number) {
  const label = new Int32Array(p.length);
  const sizes = [0];
  const stack: number[] = [];
  for (let s = 0; s < p.length; s++) {
    if (label[s] || p[s] < 0.4) continue;
    const id = sizes.length;
    let size = 0;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < p.length && !label[j] && p[j] >= 0.4) {
          label[j] = id;
          stack.push(j);
        }
    }
    sizes.push(size);
  }
  const big = Math.max(...sizes);
  for (let i = 0; i < p.length; i++) if (label[i] && sizes[label[i]] < big * 0.25) p[i] = 0;
}

/** Spreads the person's own colours outward, so edge strokes never pick up the background. */
export function bleed(img: Rgb, inside: (u: number, v: number) => number): Rgb {
  const { w, h, d } = img;
  const pre = new Float32Array(w * h * 4);
  const m = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = (m[i] = Math.max(0, Math.min(1, (inside((x + 0.5) / w, (y + 0.5) / h) - 0.55) / 0.4)));
      for (let c = 0; c < 3; c++) pre[i * 4 + c] = d[i * 3 + c] * a;
      pre[i * 4 + 3] = a;
    }
  const near = blur(pre, w, h, 3, 4);
  const far = blur(pre, w, h, Math.max(w, h) * 0.04, 4);
  const out = new Float32Array(d.length);
  for (let i = 0; i < w * h; i++) {
    const src = near[i * 4 + 3] > 0.02 ? near : far;
    const n = 1 / Math.max(1e-4, src[i * 4 + 3]);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = d[i * 3 + c] * m[i] + Math.min(1, src[i * 4 + c] * n) * (1 - m[i]);
  }
  return { w, h, d: out };
}

/** Guided filter: the soft mask takes on the photo's own edges, down to loose hair. */
export function refineMask(px: Uint8ClampedArray, mask: Uint8ClampedArray, w: number, h: number): ArrayBuffer {
  const n = w * h;
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.012));
  const g = new Float32Array(n);
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    g[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
    p[i] = mask[i * 4] / 255;
  }
  keepMainFigure(p, w);
  const box = (a: Float32Array) => blur(a, w, h, r / 1.2, 1);
  const mg = box(g);
  const mp = box(p);
  const gg = box(g.map((v) => v * v));
  const gp = box(g.map((v, i) => v * p[i]));
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = (gp[i] - mg[i] * mp[i]) / (gg[i] - mg[i] * mg[i] + 0.0012);
    b[i] = mp[i] - a[i] * mg[i];
  }
  const ma = box(a);
  const mb = box(b);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const v = ma[i] * g[i] + mb[i];
    const t = Math.max(0, Math.min(1, (v - 0.22) / 0.56));
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = t * t * (3 - 2 * t) * 255;
    out[i * 4 + 3] = 255;
  }
  return out.buffer;
}

/**
 * How close a place is to a face, 0 to 1. Places are in art space (height 1). The fine area
 * grows and shrinks with each face. Without faces it is a circle around the focus point.
 */
export function nearFace(p: GenParams, spread = 1): (x: number, y: number) => number {
  const base = Math.max(1, p.aspect) * 0.1414;
  const spots = p.faces.length
    ? p.faces.map(([x, y, r]) => ({ x: x * p.aspect, y, s: Math.min(1.7 * r, Math.max(base, 1.1 * r)) * spread }))
    : [{ x: p.focus[0] * p.aspect, y: p.focus[1], s: base * spread }];
  return (x, y) => {
    let d = Infinity;
    for (const f of spots) d = Math.min(d, ((x - f.x) ** 2 + (y - f.y) ** 2) / (f.s * f.s));
    return Math.exp(-d);
  };
}
