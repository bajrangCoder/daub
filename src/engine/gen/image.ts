/** Small numeric image helpers shared by the generators. All run in the worker. */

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
