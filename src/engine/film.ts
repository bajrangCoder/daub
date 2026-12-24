import type { Settings } from '../state/settings';
import { growTime, type Compositor, type Scene, type View } from './compositor';
import { STRIDE } from './types';

/** One photo of a film, painted and ready. */
export interface Reel {
  scene: Scene;
  photo: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  focus: [number, number];
}

export type PaceId = 'calm' | 'easy' | 'quick';
/** Seconds each photo stays, seconds the strokes are in the air, and how long the opening takes (1 = as set). */
export const PACES: Record<PaceId, { label: string; hold: number; fly: number; open: number }> = {
  calm: { label: 'Calm', hold: 2.2, fly: 3.6, open: 1 },
  easy: { label: 'Easy', hold: 1.4, fly: 2.8, open: 0.7 },
  quick: { label: 'Quick', hold: 0.7, fly: 1.9, open: 0.45 },
};

/** Two pictures paired stroke by stroke: where each one lifts off, and where it lands. */
export interface Flight { from: ArrayBuffer; to: ArrayBuffer; count: number }

/**
 * Strokes are stored bottom to top. Pairing them by rank keeps both stacks in order, so the
 * flight starts exactly as the first picture and ends exactly as the second. When one side has
 * fewer strokes, some are used twice; the copy is see-through on that side.
 */
export function pair(a: Scene, b: Scene): Flight {
  const n = Math.max(a.count, b.count);
  const side = (s: Scene) => {
    const src = new Uint32Array(s.data);
    const out = new Uint32Array((n * STRIDE) / 4);
    let last = -1;
    for (let i = 0; i < n; i++) {
      const j = Math.floor((i * s.count) / n);
      out.set(src.subarray(j * 8, j * 8 + 8), i * 8);
      if (j === last) out[i * 8 + 6] &= 0x00ffffff;
      last = j;
    }
    return out.buffer as ArrayBuffer;
  };
  return { from: side(a), to: side(b), count: n };
}

interface Part { kind: 'open' | 'hold' | 'fly'; i: number; start: number; end: number }
const ramp = (v: number) => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

/** Several photos in a row, on one clock. The same film plays on screen and in the export. */
export class Film {
  private parts: Part[] = [];
  private opening!: Scene;
  private loaded = '';
  total = 0;

  constructor(readonly reels: Reel[], look: Settings, pace: PaceId, private flights = new Map<number, Flight>()) {
    this.retime(look, pace);
  }

  /** The same film for another canvas. */
  copy(look: Settings, pace: PaceId, beats?: number[]) {
    const film = new Film(this.reels, look, pace, this.flights);
    if (beats?.length) film.retime(look, pace, beats);
    return film;
  }

  /** With `beats`, strokes lift off on one beat and the next picture lands on another. */
  retime(look: Settings, pace: PaceId, beats: number[] = []) {
    const p = PACES[pace];
    const open = Math.max(1.5, look.seconds * p.open);
    this.opening = { ...this.reels[0].scene, duration: open };
    this.parts = [];
    let t = 0;
    /** `len` stretched or trimmed so that it ends on a beat, `early` seconds before it. */
    const toBeat = (len: number, early = 0) => {
      const near = beats.map((b) => b - early - t).filter((d) => d > len * 0.6 && d < len + 1);
      return near.length ? near.reduce((a, b) => (Math.abs(b - len) < Math.abs(a - len) ? b : a)) : len;
    };
    const add = (kind: Part['kind'], i: number, len: number) => {
      this.parts.push({ kind, i, start: t, end: t + len });
      t += len;
    };
    add('open', 0, open + growTime(look));
    this.reels.forEach((_, i) => {
      if (i) add('fly', i - 1, toBeat(p.fly));
      // The first strokes take a moment to get going, so they start just before the beat.
      add('hold', i, i === this.reels.length - 1 ? Math.max(2, p.hold) : toBeat(p.hold, p.fly * 0.08));
    });
    this.total = t;
    this.reset();
  }

  /** Something else was drawn on this canvas, so load everything again. */
  reset() {
    this.loaded = '';
  }

  /** The moment photo `i` is finished. */
  spot(i: number) {
    const p = this.parts.find((q) => q.kind === 'hold' && q.i === i)!;
    return p.start + Math.min(0.5, (p.end - p.start) / 2);
  }
  /** The photo on screen, or about to be. */
  shotAt(t: number) {
    const p = this.part(t);
    return p.kind === 'fly' && t > (p.start + p.end) / 2 ? p.i + 1 : p.i;
  }
  /** 0 to 1 through the last photo's stay. */
  ending(t: number) {
    const p = this.parts.at(-1)!;
    return Math.max(0, (t - p.start) / (p.end - p.start));
  }

  /** A photo with its own edges is resting on screen. */
  framed(t: number, cut: boolean) {
    const p = this.part(t);
    return p.kind !== 'fly' && !(cut && this.reels[p.i].mask);
  }

  private part(t: number) {
    return this.parts.find((p) => t < p.end) ?? this.parts.at(-1)!;
  }

  private load(comp: Compositor, key: string, i: number, flight?: Flight) {
    if (this.loaded === key) return;
    this.loaded = key;
    const r = this.reels[i];
    comp.gfx.setPhoto(r.photo, r.mask);
    comp.setScene(key === 'open' ? this.opening : r.scene, 0, flight);
  }

  draw(comp: Compositor, look: Settings, viewOf: (i: number) => View, t: number) {
    const p = this.part(t);
    comp.pinned = true;
    if (p.kind !== 'fly') {
      this.load(comp, p.kind === 'open' ? 'open' : `hold${p.i}`, p.i);
      // Letters show the photo through them. That fades to plain colour before they lift off.
      const fades = look.mode === 'words' || look.peek > 0;
      const since = p.kind === 'hold' && p.i > 0 ? (t - p.start) / 0.35 : 1;
      const left = p.kind === 'hold' && p.i < this.reels.length - 1 ? (p.end - t) / 0.35 : 1;
      comp.glass = fades ? ramp(Math.min(since, left)) : 1;
      comp.draw({ ...look, focus: this.reels[p.i].focus }, viewOf(p.i), p.kind === 'open' ? t : 1e6);
    } else {
      let f = this.flights.get(p.i);
      if (!f) this.flights.set(p.i, (f = pair(this.reels[p.i].scene, this.reels[p.i + 1].scene)));
      this.load(comp, `fly${p.i}`, p.i + 1, f);
      const [a, b] = [this.reels[p.i], this.reels[p.i + 1]];
      const [va, vb] = [viewOf(p.i), viewOf(p.i + 1)];
      const k = va.s / vb.s;
      const map = { k, x: (va.ox - vb.ox) / vb.s, y: (va.oy - vb.oy) / vb.s };
      const u = (t - p.start) / (p.end - p.start);
      const m = ramp(u);
      const ax = (a.focus[0] * a.scene.aspect * k + map.x) / b.scene.aspect;
      const ay = a.focus[1] * k + map.y;
      const focus: [number, number] = [ax + (b.focus[0] - ax) * m, ay + (b.focus[1] - ay) * m];
      comp.glass = 0;
      const near = u < 0.5 ? { view: va, aspect: a.scene.aspect, cut: look.cut && !!a.mask } : { view: vb, aspect: b.scene.aspect, cut: look.cut && !!b.mask };
      comp.drawFlight({ ...look, focus }, vb, map, u, f.count, near, ramp(Math.min(u, 1 - u) / 0.14));
    }
    comp.glass = 1;
    comp.pinned = false;
  }
}
