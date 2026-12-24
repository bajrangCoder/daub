import { STRIDE, type GenResult } from '../types';

/** Growable column store that sorts by reveal time and packs into the GPU layout. */
export class Packer {
  n = 0;
  private f: Float32Array;
  private c: Uint32Array;
  private e: Uint32Array;
  private a: Int16Array;
  readonly key: Float32Array;

  constructor(readonly cap: number) {
    this.f = new Float32Array(cap * 4);
    this.c = new Uint32Array(cap);
    this.e = new Uint32Array(cap);
    this.a = new Int16Array(cap * 2);
    this.key = new Float32Array(cap);
  }

  add(
    x: number, y: number, hx: number, hy: number,
    angle: number, bend: number,
    r: number, g: number, b: number,
    layer: number, seed: number, key: number, span = 1, start = 0,
  ) {
    const i = this.n;
    if (i >= this.cap) return;
    this.n++;
    this.f[i * 4] = x;
    this.f[i * 4 + 1] = y;
    this.f[i * 4 + 2] = hx;
    this.f[i * 4 + 3] = hy;
    let t = angle / Math.PI;
    t -= Math.round(t / 2) * 2;
    this.a[i * 2] = Math.round(t * 32767);
    this.a[i * 2 + 1] = Math.round(Math.max(-1, Math.min(1, bend)) * 32767);
    this.c[i] = (byte(r) | (byte(g) << 8) | (byte(b) << 16) | 0xff000000) >>> 0;
    this.e[i] = (layer | (Math.floor(seed * 255) << 8) | (byte(span) << 16) | (byte(start) << 24)) >>> 0;
    this.key[i] = key;
  }

  /** Bucket sort by key: linear time, which matters at a million words. */
  finish(phrases: number): GenResult {
    const { n, key } = this;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      if (key[i] < lo) lo = key[i];
      if (key[i] > hi) hi = key[i];
    }
    const span = hi > lo ? hi - lo : 1;
    const B = 65536;
    const start = new Uint32Array(B + 1);
    const bucket = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const b = Math.min(B - 1, Math.floor(((key[i] - lo) / span) * (B - 1)));
      bucket[i] = b;
      start[b + 1]++;
    }
    for (let b = 0; b < B; b++) start[b + 1] += start[b];

    const data = new ArrayBuffer(Math.max(1, n) * STRIDE);
    const F = new Float32Array(data);
    const U = new Uint32Array(data);
    const S = new Int16Array(data);
    for (let i = 0; i < n; i++) {
      const o = start[bucket[i]]++ * 8;
      F[o] = this.f[i * 4];
      F[o + 1] = this.f[i * 4 + 1];
      F[o + 2] = this.f[i * 4 + 2];
      F[o + 3] = this.f[i * 4 + 3];
      F[o + 4] = bucket[i] / (B - 1);
      S[o * 2 + 10] = this.a[i * 2];
      S[o * 2 + 11] = this.a[i * 2 + 1];
      U[o + 6] = this.c[i];
      U[o + 7] = this.e[i];
    }
    return { data, count: n, phrases };
  }
}

function byte(v: number) {
  return v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
}
