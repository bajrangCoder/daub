import type { Atlas, BrushId } from '../types';
import { noise, rng } from './image';
import { BRUSH_LAYERS } from './paint';

/** Box-filtered mip chain for a stack of RGBA8 layers. */
function buildMips(base: Uint8Array<ArrayBuffer>, width: number, height: number, layers: number) {
  const mips = [base];
  let w = width;
  let h = height;
  let src = base;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1);
    const nh = Math.max(1, h >> 1);
    const dst = new Uint8Array(nw * nh * 4 * layers);
    const dx = w > 1 ? 4 : 0;
    const dy = h > 1 ? w * 4 : 0;
    for (let l = 0; l < layers; l++) {
      const so = l * w * h * 4;
      let o = l * nw * nh * 4;
      for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
          const i = so + (y * (h > 1 ? 2 : 1) * w + x * (w > 1 ? 2 : 1)) * 4;
          for (let c = 0; c < 4; c++)
            dst[o++] = (src[i + c] + src[i + dx + c] + src[i + dy + c] + src[i + dx + dy + c] + 2) >> 2;
        }
      }
    }
    mips.push(dst);
    src = dst;
    w = nw;
    h = nh;
  }
  return mips;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** [coverage, height] at u, v in -1..1. */
type Shape = (u: number, v: number, s: number) => [number, number];

const BRUSHES: Record<BrushId, Shape> = {
  dab: (u, v, s) => {
    const wob = (noise(u * 2.2 + 9, v * 1.5, s) - 0.5) * 0.3;
    const d = Math.pow(Math.abs(u), 4) + Math.pow(Math.abs(v), 2.3) + wob;
    const streak = noise(u * 1.5, v * 7 + 20, s + 5);
    return [smooth(0.86, 0.76, d), 0.45 + streak * 0.3 + smooth(0.35, 0.72, d) * 0.25];
  },
  oil: (u, v, s) => {
    const hair = noise(u * 1.3 + 4, v * 17 + 50, s);
    const fine = noise(u * 3, v * 42 + 90, s + 1);
    const end = 0.95 - noise(3.7, v * 11 + 30, s + 2) * 0.32;
    const start = 0.95 - noise(8.1, v * 9 + 30, s + 3) * 0.16;
    const body = smooth(end, end - 0.05, u) * smooth(start, start - 0.05, -u);
    const side = smooth(0.95, 0.84, Math.abs(v) + (noise(u * 3, 0.5, s + 4) - 0.5) * 0.2);
    const dry = smooth(0.1, 1, u) * 0.6;
    return [body * side * smooth(dry - 0.12, dry + 0.05, hair * 0.75 + fine * 0.25), 0.25 + hair * 0.5 + fine * 0.25];
  },
  knife: (u, v, s) => {
    const ex = 0.93 - noise(1.2, v * 3 + 9, s) * 0.12;
    const ey = 0.9 - noise(u * 3 + 9, 4.4, s) * 0.14;
    const a = smooth(ex, ex - 0.03, Math.abs(u)) * smooth(ey, ey - 0.05, Math.abs(v));
    const skip = smooth(0.8, 0.86, noise(u * 7, v * 9 + 30, s + 3)) * smooth(-0.1, 0.8, u);
    const ridge = smooth(0.45, 0.8, v) * 0.45 + smooth(0.6, 0.88, u) * 0.3;
    return [a * (1 - skip), 0.35 + noise(u * 0.8, v * 9, s + 6) * 0.2 + ridge];
  },
  splat: (u, v, s) => {
    const r = Math.hypot(u, v);
    const a = Math.atan2(v, u);
    const spikes = noise(Math.cos(a) * 3.4 + 5, Math.sin(a) * 3.4 + 5, s);
    const edge = 0.4 + Math.pow(spikes, 2.4) * 0.6;
    let cover = smooth(edge, edge - 0.05, r);
    let height = 0.4 + smooth(edge, edge - 0.3, r) * 0.45;
    const rand = rng(s * 31 + 7);
    for (let i = 0; i < 9; i++) {
      const da = rand() * Math.PI * 2;
      const dr = 0.62 + rand() * 0.28;
      const size = 0.025 + rand() * 0.06;
      const d = Math.hypot(u - Math.cos(da) * dr, v - Math.sin(da) * dr);
      const c = smooth(size, size - 0.025, d);
      if (c > cover) {
        cover = c;
        height = 0.7;
      }
    }
    return [cover, height];
  },
  dot: (u, v, s) => {
    const r = Math.hypot(u, v) + (noise(u * 2 + 3, v * 2 + 3, s) - 0.5) * 0.14;
    return [smooth(0.87, 0.8, r), 0.35 + Math.sqrt(Math.max(0, 1 - r * r)) * 0.5];
  },
  heart: (u, v, s) => {
    const x = Math.abs(u) * 1.22;
    const y = 0.32 - v * 1.2;
    // Classic implicit heart; the small wobble keeps it hand-cut.
    const q = x * x + y * y - 0.72;
    const f = q * q * q - x * x * y * y * y * 0.95 + (noise(u * 2 + 7, v * 2 + 7, s) - 0.5) * 0.03;
    return [smooth(0.012, -0.012, f), 0.4 + Math.min(0.45, Math.max(0, -f) * 2.2)];
  },
};

/** Brush tiles. R coverage, G paint height, BA surface normal. */
export function brushAtlas(id: BrushId): Atlas {
  const long = id === 'dab' || id === 'oil' || id === 'knife';
  const w = long ? 512 : 256;
  const h = 256;
  const base = new Uint8Array(w * h * 4 * BRUSH_LAYERS);
  const height = new Float32Array(w * h);
  for (let l = 0; l < BRUSH_LAYERS; l++) {
    const off = l * w * h * 4;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // The outermost pixels stay empty so clamped sampling never smears.
        const rim = x === 0 || y === 0 || x === w - 1 || y === h - 1;
        const [a, t] = BRUSHES[id](((x + 0.5) / w) * 2 - 1, ((y + 0.5) / h) * 2 - 1, 11 + l * 17);
        const cover = rim ? 0 : a;
        base[off + (y * w + x) * 4] = cover * 255;
        base[off + (y * w + x) * 4 + 1] = Math.min(1, t) * 255;
        height[y * w + x] = t * (0.35 + cover * 0.65);
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const gx = height[y * w + Math.min(w - 1, x + 2)] - height[y * w + Math.max(0, x - 2)];
        const gy = height[Math.min(h - 1, y + 2) * w + x] - height[Math.max(0, y - 2) * w + x];
        const o = off + (y * w + x) * 4;
        base[o + 2] = Math.max(0, Math.min(255, 128 - gx * 480));
        base[o + 3] = Math.max(0, Math.min(255, 128 - gy * 480));
      }
    }
  }
  return { key: `brush:${id}`, width: w, height: h, layers: BRUSH_LAYERS, mips: buildMips(base, w, h, BRUSH_LAYERS) };
}

const SPREAD = 14;

/** Exact 1-D squared distance transform (Felzenszwalb and Huttenlocher). */
function edt1d(g: Float32Array, off: number, stride: number, n: number, f: Float32Array, v: Int32Array, z: Float32Array) {
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 0; q < n; q++) f[q] = g[off + q * stride];
  for (let q = 1, k = 0; q < n; q++) {
    let s: number;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  for (let q = 0, k = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    g[off + q * stride] = f[r] + (q - r) * (q - r);
  }
}

/** Word tiles. R distance field (sharp when zoomed), G coverage (smooth when tiny), B tone. */
export function textAtlas(key: string, w: number, h: number, pages: ArrayBuffer[]): Atlas {
  const layers = pages.length;
  const base = new Uint8Array(w * h * 4 * layers);
  const n = w * h;
  const outer = new Float32Array(n);
  const inner = new Float32Array(n);
  const m = Math.max(w, h);
  const f = new Float32Array(m);
  const v = new Int32Array(m);
  const z = new Float32Array(m + 1);
  pages.forEach((page, l) => {
    const px = new Uint8ClampedArray(page);
    for (let i = 0; i < n; i++) {
      const a = px[i * 4 + 3] / 255;
      outer[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
      inner[i] = a >= 1 ? 1e20 : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
    }
    for (const g of [outer, inner]) {
      for (let x = 0; x < w; x++) edt1d(g, x, w, h, f, v, z);
      for (let y = 0; y < h; y++) edt1d(g, y * w, 1, w, f, v, z);
    }
    const off = l * n * 4;
    const tone = (i: number) => px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
    // Emoji keep their shading, but the brightest part counts as white so none come out dull.
    let top = 1;
    for (let i = 0; i < n; i++) if (px[i * 4 + 3] > 200) top = Math.max(top, tone(i));
    for (let i = 0; i < n; i++) {
      const d = Math.sqrt(inner[i]) - Math.sqrt(outer[i]);
      const o = off + i * 4;
      const lum = Math.min(255, (tone(i) / top) * 255);
      base[o] = Math.max(0, Math.min(255, 127.5 + (d / SPREAD) * 127.5));
      base[o + 1] = px[i * 4 + 3];
      base[o + 2] = px[i * 4 + 3] ? lum : 255;
      base[o + 3] = 255;
    }
  });
  return { key, width: w, height: h, layers, mips: buildMips(base, w, h, layers) };
}
