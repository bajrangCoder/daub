import type { GenParams, GenResult } from '../types';
import { blur, edgeDir, maskReader, noise, resize, rng, tensor, type Photo } from './image';
import { Packer } from './pack';

/** Sentences that keep their words in reading order. */
class Reader {
  private phrase: number[] = [];
  private at = 0;
  finished = 0;
  constructor(private phrases: number[][], private rand: () => number) {
    this.restart();
  }
  restart() {
    this.phrase = this.phrases[Math.floor(this.rand() * this.phrases.length)];
    this.at = 0;
  }
  get word() {
    return this.phrase[this.at];
  }
  /** A whole short phrase, or the next few words of a long one. */
  take(max: number) {
    if (this.phrase.length <= max || this.at + 2 >= this.phrase.length) this.restart();
    const part = this.phrase.slice(this.at, this.at + max);
    this.at += max;
    return part;
  }
  next() {
    if (++this.at >= this.phrase.length) {
      this.finished++;
      this.restart();
    }
  }
}

/** Reveal time for a camera that starts on the face and pulls away: even steps in zoom. */
export function zoomKey(d: number) {
  return Math.log(1 + d * 24) / Math.log(25);
}

/**
 * Handwriting that follows the picture. Lines of text run along hair, jaw and folds; big
 * words take the calm areas first, then smaller ones fill what is left.
 */
export function flowWords(photo: Photo, p: GenParams): GenResult {
  const { aspect } = p;
  const rand = rng(p.seed);
  const img = resize(photo.px, photo.w, photo.h, 512);
  const { w, h } = img;
  const inside = maskReader(photo, p.cut);
  const long = Math.max(1, aspect);
  const fx = p.focus[0] * aspect;
  const fy = p.focus[1];

  // Direction field, blurred as vectors so neighbouring lines run side by side.
  const t = blur(tensor(img), w, h, 5, 3);
  const dir = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const [vx, vy, c] = edgeDir(t, i);
      const calm = -0.12 + (noise((x / h) * 2.2, (y / h) * 2.2, p.seed) - 0.5) * 1.3;
      const k = 0.16;
      dir[i * 3] = vx * c + Math.cos(2 * calm) * k;
      dir[i * 3 + 1] = vy * c + Math.sin(2 * calm) * k;
      dir[i * 3 + 2] = Math.min(1, Math.sqrt(t[i * 3] + t[i * 3 + 1]) * 1.6);
    }
  }
  const field = blur(dir, w, h, 9, 3);
  const cell = (x: number, y: number) =>
    Math.min(h - 1, Math.max(0, (y * h) | 0)) * w + Math.min(w - 1, Math.max(0, ((x / aspect) * w) | 0));

  // How much room there is, to pick sizes that land near the requested count.
  let room = 0;
  for (let i = 0; i < 4000; i++) room += inside(rand(), rand()) > 0.4 ? 1 : 0;
  room = Math.max(0.03, (room / 4000) * aspect);
  const mean = p.tiles.own.reduce((a, b) => a + b, 0) / p.tiles.own.length;
  const SIZES = 7;
  const RATIO = 1.42;
  const target = Math.min(p.words, 90000);
  const hMin = Math.sqrt((room * 0.62) / (target * mean * 1.2));

  const G = Math.min(3000, Math.max(700, Math.round(2.6 / hMin)));
  const GW = Math.ceil(G * aspect);
  const taken = new Uint8Array(GW * G);
  /** Checks or stamps a turned rectangle. */
  const rect = (cx: number, cy: number, hx: number, hy: number, a: number, stamp: boolean) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const step = stamp ? 0.7 / G : Math.max(0.9 / G, hy * 0.45);
    const nu = Math.ceil((2 * hx) / step);
    const nv = Math.max(2, Math.ceil((2 * hy) / step));
    for (let j = 0; j <= nv; j++) {
      const v = -hy + (2 * hy * j) / nv;
      for (let i = 0; i <= nu; i++) {
        const q = -hx + (2 * hx * i) / nu;
        const x = ((cx + q * c - v * s) * G) | 0;
        const y = ((cy + q * s + v * c) * G) | 0;
        if (x < 0 || y < 0 || x >= GW || y >= G) continue;
        if (stamp) taken[y * GW + x] = 1;
        else if (taken[y * GW + x]) return false;
      }
    }
    return true;
  };

  const out = new Packer(Math.round(target * 1.6) + 2000);
  const read = new Reader(p.tiles.phrases, rand);
  let phrases = 0;
  for (let k = SIZES - 1; k >= 0; k--) {
    const size = hMin * Math.pow(RATIO, k);
    // Start points on a loose grid, in random order.
    const gap = size * (k ? 1.25 : 0.9);
    const cols = Math.ceil(aspect / gap);
    const rows = Math.ceil(1 / gap);
    const order = new Uint32Array(cols * rows).map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // Large words stay a treat: without a cap they would eat the whole picture.
    let area = k ? room * 0.17 : Infinity;
    for (const o of order) {
      if (area <= 0 || out.n >= out.cap) break;
      let x = ((o % cols) + rand()) * gap;
      let y = (Math.floor(o / cols) + rand()) * gap;
      let last = NaN;
      for (let link = 0; link < 8; link++) {
        // Place whole phrases only: a stray "I" on its own says nothing.
        const unit = read.take(5);
        const placed: number[][] = [];
        for (const word of unit) {
          const hy = size / 2;
          const hx = hy * p.tiles.own[word];
          // Direction at the middle of the word, always reading left to right.
          const angleAt = (ax: number, ay: number) => {
            const c = cell(ax, ay) * 3;
            let a = 0.5 * Math.atan2(field[c + 1], field[c]);
            if (!Number.isNaN(last) && Math.cos(a - last) < 0) a += Math.PI;
            return a;
          };
          let a = angleAt(x, y);
          a = angleAt(x + Math.cos(a) * hx, y + Math.sin(a) * hx);
          const mx = x + Math.cos(a) * hx;
          const my = y + Math.sin(a) * hx;
          // Lines may climb and dive, but never turn upside down.
          if (mx < 0 || my < 0 || mx > aspect || my > 1 || Math.cos(a) < -0.12) break;
          if (inside(mx / aspect, my) < 0.3) break;
          const near = Math.exp(-((mx - fx) ** 2 + (my - fy) ** 2) / (long * long * 0.016));
          const busy = Math.min(1, field[cell(mx, my) * 3 + 2] * 0.9 + near * 1.1);
          if (k > (SIZES - 0.4) * (1 - busy)) break;
          if (!rect(mx, my, hx * 0.97, hy * 0.72, a, false)) break;
          placed.push([word, mx, my, hx, hy, a]);
          last = a;
          x = mx + Math.cos(a) * (hx + size * 0.05);
          y = my + Math.sin(a) * (hx + size * 0.05);
        }
        if (placed.length < unit.length) break;
        for (const [word, mx, my, hx, hy, a] of placed) {
          rect(mx, my, hx, hy * 0.84, a, true);
          const i = cell(mx, my) * 3;
          const d = Math.hypot(mx - fx, my - fy) / long;
          const key =
            p.order === 'sweep' ? my + rand() * 0.02
            : p.order === 'bloom' ? zoomKey(d) + rand() * 0.02
            : p.order === 'build' ? (SIZES - 1 - k) + rand() * 0.9 + link * 0.02
            : rand();
          out.add(mx, my, hx, hy, a, 0, img.d[i], img.d[i + 1], img.d[i + 2], p.tiles.page[word], rand(), key, p.tiles.span[word], p.tiles.start[word]);
          area -= 4 * hx * hy;
        }
        phrases++;
      }
    }
  }
  return out.finish(Math.max(1, phrases));
}

/** A typed page: straight, even lines. The picture comes only from how heavy the ink is. */
export function rowWords(photo: Photo, p: GenParams): GenResult {
  const { aspect } = p;
  const rand = rng(p.seed);
  const img = resize(photo.px, photo.w, photo.h, 768);
  const inside = maskReader(photo, p.cut);
  const all = p.tiles.phrases.flat();
  const mean = all.reduce((a, w) => a + p.tiles.own[w], 0) / all.length;
  let room = 0;
  for (let i = 0; i < 4000; i++) room += inside(rand(), rand()) > 0.2 ? 1 : 0;
  room = Math.max(0.03, (room / 4000) * aspect);
  const lead = 0.98;
  const rows = Math.max(12, Math.round(1 / Math.sqrt(room / (Math.min(p.words, 250000) * (mean + 0.24) * lead))));
  const line = 1 / rows;
  const hy = line / lead / 2;
  const out = new Packer(Math.round(p.words * 1.8) + 4000);
  const read = new Reader(p.tiles.phrases, rand);
  const fx = p.focus[0] * aspect;
  const fy = p.focus[1];
  const long = Math.max(1, aspect);
  for (let r = 0; r < rows; r++) {
    const y = (r + 0.5) * line;
    let x = -rand() * line * 3;
    while (x < aspect) {
      const word = read.word;
      const hx = hy * p.tiles.own[word];
      const mx = x + hx;
      let m = 0;
      for (let q = -2; q <= 2; q++) m = Math.max(m, inside((mx + (q * hx) / 2) / aspect, y));
      if (m > 0.08) {
        const i = (Math.min(img.h - 1, (y * img.h) | 0) * img.w + Math.min(img.w - 1, Math.max(0, ((mx / aspect) * img.w) | 0))) * 3;
        const key =
          p.order === 'bloom' ? zoomKey(Math.hypot(mx - fx, y - fy) / long) + rand() * 0.02
          : p.order === 'sparkle' ? rand()
          : p.order === 'build' ? zoomKey(Math.abs(y - fy) / long) + 0.05 * Math.max(0, Math.min(1, mx / aspect)) // typed outward from the eyes
          : (r + Math.max(0, Math.min(1, mx / aspect))) / rows;
        out.add(mx, y, hx, hy, 0, 0, img.d[i], img.d[i + 1], img.d[i + 2], p.tiles.page[word], rand(), key, p.tiles.span[word], p.tiles.start[word]);
        read.next();
      }
      x = mx + hx + line * (p.tiles.joined?.[word] ? -0.1 : 0.24);
    }
  }
  return out.finish(Math.max(1, read.finished));
}
