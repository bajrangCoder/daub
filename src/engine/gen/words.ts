import type { GenParams, GenResult } from '../types';
import { blur, edgeDir, resize, rng, tensor, type Rgb } from './image';
import { Packer } from './pack';

/** Summed-area tables: average colour and contrast of any box in constant time. */
class Sums {
  readonly t: Uint32Array[];
  readonly w: number;
  readonly h: number;
  constructor(readonly img: Rgb) {
    const { w, h, d } = img;
    this.w = w;
    this.h = h;
    const W = w + 1;
    this.t = Array.from({ length: 4 }, () => new Uint32Array(W * (h + 1)));
    for (let y = 0; y < h; y++) {
      const row = [0, 0, 0, 0];
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        const r = Math.round(d[i] * 255);
        const g = Math.round(d[i + 1] * 255);
        const b = Math.round(d[i + 2] * 255);
        const l = Math.round(r * 0.3 + g * 0.59 + b * 0.11);
        row[0] += r;
        row[1] += g;
        row[2] += b;
        row[3] += l * l;
        // Overflow of the squared table wraps, and differences still come out right.
        for (let k = 0; k < 4; k++) this.t[k][(y + 1) * W + x + 1] = this.t[k][y * W + x + 1] + row[k];
      }
    }
  }

  readonly out = new Float32Array(4);

  /** Fills `out` with r, g, b (0..1) and the luminance deviation. Box in pixels. */
  box(x: number, y: number, hw: number, hh: number) {
    const { w, h, out } = this;
    const x0 = Math.max(0, Math.min(w - 1, Math.round(x - hw)));
    const x1 = Math.max(x0 + 1, Math.min(w, Math.round(x + hw)));
    const y0 = Math.max(0, Math.min(h - 1, Math.round(y - hh)));
    const y1 = Math.max(y0 + 1, Math.min(h, Math.round(y + hh)));
    const W = w + 1;
    const a = y0 * W + x0;
    const b = y0 * W + x1;
    const c = y1 * W + x0;
    const e = y1 * W + x1;
    const n = 1 / ((x1 - x0) * (y1 - y0));
    const s = (k: number) => {
      const t = this.t[k];
      return ((t[e] - t[b] - t[c] + t[a]) >>> 0) * n;
    };
    const r = s(0);
    const g = s(1);
    const bl = s(2);
    const l = r * 0.3 + g * 0.59 + bl * 0.11;
    out[0] = r / 255;
    out[1] = g / 255;
    out[2] = bl / 255;
    out[3] = Math.sqrt(Math.max(0, s(3) - l * l)) / 255;
    return out;
  }
}

export function generateWords(
  photo: { w: number; h: number; px: Uint8ClampedArray },
  p: GenParams,
): GenResult {
  const { aspect } = p;
  const A = p.tiles.aspect;
  const kinds = p.tiles.repeats.length;
  const rand = rng(p.seed);
  const target = Math.max(40, Math.round(p.live ? Math.min(p.words, 40000) : p.words));
  const blank = { w: 2, h: 2, px: new Uint8ClampedArray(16).fill(128) };
  const src = p.live ? blank : photo;
  const img = resize(src.px, src.w, src.h, target > 300000 ? 1280 : 1024);
  const sums = new Sums(img);
  const sx = img.w / aspect;
  const sy = img.h;
  const fx = p.focus[0] * aspect;
  const fy = p.focus[1];
  const long = Math.max(1, aspect);
  let phrases = 0;

  const mosaic = !p.live && (p.layout === 'mosaic' || p.layout === 'confetti');
  const LEVELS = mosaic ? 3 : 0;
  const base = mosaic ? Math.max(30, target / 7) : target;
  const rows = Math.max(2, Math.round(Math.sqrt((base * A) / aspect)));
  const cols = Math.max(1, Math.round((aspect * rows) / A));
  const cw = aspect / cols;
  const ch = 1 / rows;

  // How much a tile wants to be split. Never larger than its parent's, so one cut-off
  // value gives an exact tile count: tiles = base + 3 * (nodes above the cut-off).
  const BINS = 8192;
  const want = (x: number, y: number, hw: number, hh: number, parent: number, jitter: number) => {
    const dev = sums.box(x * sx, y * sy, hw * sx, hh * sy)[3];
    const d2 = ((x - fx) ** 2 + (y - fy) ** 2) / (long * long * 0.06);
    const m = (dev + 0.012) * (1 + 1.6 * Math.exp(-d2)) * Math.pow(hw / cw, 0.35) * (0.8 + jitter * 0.4);
    return Math.min(parent, m, 0.9999);
  };
  const jit = (x: number, y: number) => {
    const v = Math.sin(x * 12989.8 + y * 78233.7) * 43758.5453;
    return v - Math.floor(v);
  };
  // Every row starts at a different point, like bricks, so no seams line up.
  const shiftOf = (j: number) => ((j * 0.382) % 1) * cw;
  let cut = 1;
  if (LEVELS) {
    const hist = new Uint32Array(BINS);
    const visit = (x: number, y: number, hw: number, hh: number, l: number, parent: number) => {
      const m = want(x, y, hw, hh, parent, jit(x, y));
      hist[(m * BINS) | 0]++;
      if (l + 1 < LEVELS)
        for (let k = 0; k < 4; k++)
          visit(x + ((k & 1) - 0.5) * hw, y + ((k >> 1) - 0.5) * hh, hw / 2, hh / 2, l + 1, m);
    };
    for (let j = 0; j < rows; j++)
      for (let i = 0; i <= cols; i++) visit((i + 0.5) * cw - shiftOf(j), (j + 0.5) * ch, cw / 2, ch / 2, 0, 1);
    let left = (target - rows * (cols + 1)) / 3;
    let b = BINS - 1;
    while (b >= 0 && left - hist[b] >= 0) left -= hist[b--];
    cut = (b + 1) / BINS;
  }

  const out = new Packer(Math.round(Math.max(target, rows * (cols + 1)) * 1.15) + 64);
  const flow = !p.live && p.layout === 'flow' ? blur(tensor(img), img.w, img.h, 7, 3) : null;

  const emit = (x: number, y: number, hw: number, hh: number, level: number) => {
    const c = sums.box(x * sx, y * sy, hw * sx, hh * sy);
    const kind = Math.floor(rand() * kinds);
    phrases += p.tiles.repeats[kind];
    let angle = 0;
    let k = 0.95;
    let ox = 0;
    let oy = 0;
    if (flow) {
      const px = Math.min(img.w - 1, Math.max(0, (x * sx) | 0));
      const py = Math.min(img.h - 1, (y * sy) | 0);
      const [vx, vy, conf] = edgeDir(flow, py * img.w + px);
      const q = Math.max(0, 1 - conf * 1.6) * 0.5;
      angle = 0.5 * Math.atan2(vy * conf, vx * conf + q);
      k = 0.98;
    } else if (p.layout === 'confetti') {
      angle = (rand() - 0.5) * 1.1;
      k = 0.95 + rand() * 0.3;
      ox = (rand() - 0.5) * hw * 0.5;
      oy = (rand() - 0.5) * hh * 0.8;
    }
    const nd =
      p.order === 'sweep' ? y + rand() * 0.05
      : p.order === 'bloom' ? Math.hypot(x - fx, y - fy) / long + rand() * 0.06
      : p.order === 'build' && LEVELS ? level * 0.8 + rand()
      : p.order === 'build' ? Math.floor(y * rows) / rows + (x / aspect) / rows
      : rand();
    out.add(x + ox, y + oy, hw * k, hh * k, angle, 0, c[0], c[1], c[2], kind, rand(), nd);
  };

  const walk = (x: number, y: number, hw: number, hh: number, l: number, parent: number) => {
    if (l < LEVELS) {
      const m = want(x, y, hw, hh, parent, jit(x, y));
      if (m >= cut) {
        for (let k = 0; k < 4; k++)
          walk(x + ((k & 1) - 0.5) * hw, y + ((k >> 1) - 0.5) * hh, hw / 2, hh / 2, l + 1, m);
        return;
      }
    }
    emit(x, y, hw, hh, l);
  };

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i <= cols; i++)
      walk((i + 0.5) * cw - shiftOf(j), (j + 0.5) * ch, cw / 2, ch / 2, 0, 1);
  }
  return out.finish(phrases);
}
