import type { Settings } from '../state/settings';
import { UNIFORM_BYTES, type Gfx } from './gfx';
import type { Flight } from './film';
import { STRIDE, type Atlas } from './types';

/** Art to pixels: px = art * s + (ox, oy). */
export interface View { s: number; ox: number; oy: number }

export interface Scene {
  data: ArrayBuffer;
  count: number;
  aspect: number;
  /** Seconds from first to last stroke. */
  duration: number;
  atlas: Atlas;
  live: boolean;
}

type Box = [number, number, number, number];
export interface Poke { x: number; y: number; r: number; s: number }

const MOVES = { draw: 0, pop: 1, drift: 2 } as const;
const INKS = { photo: 0, map: 1, ink: 2, rainbow: 3, mix: 4 } as const;

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function growTime(s: Settings) {
  if (s.move === 'drift') return 1.7;
  return s.mode === 'words' ? 0.6 : 0.4;
}

/**
 * The opening camera move: start close on the face, then pull away as the picture fills in.
 * It always lands exactly on `v`.
 */
function shotView(s: Settings, v: View, aspect: number, duration: number, t: number): View {
  if (s.close <= 1.001 || t >= duration) return v;
  const p = Math.min(1, Math.max(0, (t / duration - 0.05) / 0.95));
  const e = p * p * p * (p * (p * 6 - 15) + 10);
  const k = Math.exp(Math.log(s.close) * (1 - e));
  const drift = Math.log(k) / Math.log(s.close);
  const fx = s.focus[0] * aspect * v.s;
  const fy = s.focus[1] * v.s;
  // The face sits mid-frame at the start and glides to its place in the picture.
  const cx = fx + ((aspect * v.s) / 2 - fx) * drift;
  const cy = fy + (v.s / 2 - fy) * drift;
  return { s: v.s * k, ox: v.ox + cx - fx * k, oy: v.oy + cy - fy * k };
}

/**
 * Turns a scene, a look and a moment in time into pixels. Finished strokes are kept in an
 * offscreen layer, so a frame of animation only costs the strokes moving right now.
 */
export class Compositor {
  private u = new Float32Array(new ArrayBuffer(UNIFORM_BYTES));
  private births: Float32Array = new Float32Array(0);
  private layerCount = -1;
  private layerView: View = { s: 1, ox: 0, oy: 0 };
  private atlasKey = '';
  width = 1;
  height = 1;
  scene: Scene | null = null;
  pokes: Poke[] = [];
  /** Photo view: fade whatever the cut-out leaves away. */
  masking = false;
  /** How much of the photo shows through letters and behind the art. Films fade it around a flight. */
  glass = 1;
  /** Paper grain stays put on the canvas instead of following the picture. */
  pinned = false;
  private layerGlass = 1;

  constructor(readonly gfx: Gfx) {}

  resize(w: number, h: number) {
    this.gfx.resize(w, h);
    this.width = w;
    this.height = h;
    this.invalidate();
  }

  setScene(scene: Scene, capacity = 0, flight?: Flight) {
    this.scene = scene;
    this.births = new Float32Array(scene.data);
    if (scene.atlas.key !== this.atlasKey) {
      this.gfx.setAtlas(scene.atlas);
      this.atlasKey = scene.atlas.key;
    }
    this.gfx.setInstances(flight?.to ?? scene.data, capacity);
    this.gfx.setOrigin(flight?.from ?? null);
    this.invalidate();
  }

  /** The finished layer no longer matches: rebuild it on the next draw. */
  invalidate() {
    this.layerCount = -1;
  }

  /** Number of strokes born at or before `t` (births ascend). */
  private bornBy(t: number) {
    let lo = 0;
    let hi = this.scene!.count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.births[mid * (STRIDE / 4) + 4] <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private fill(look: Settings, v: View, t: number, photoOnly: boolean, fly = -1, map = { k: 1, x: 0, y: 0 }) {
    const { u, gfx, width: W, height: H } = this;
    const sc = this.scene!;
    const words = look.mode === 'words';
    const bg = rgb(look.bg);
    const light = bg[0] * 0.3 + bg[1] * 0.59 + bg[2] * 0.11 > 0.5;
    const dur = Math.max(0.01, sc.duration);
    u.set([(2 * v.s) / W, (-2 * v.s) / H, (2 * v.ox) / W - 1, 1 - (2 * v.oy) / H], 0);
    u.set([t / dur, growTime(look) / dur, words ? 1 : 0, MOVES[look.move]], 4);
    u.set([W, H, sc.aspect, v.s], 8);
    u.set([look.relief, (look.weight - 0.5) * 0.5, sc.live ? 1 : 0, light ? 1 : 0], 12);
    if (photoOnly) u.set([1, 1, 1, 0], 16);
    else u.set([look.light, look.contrast, look.sat, INKS[look.ink]], 16);
    u.set([...rgb(look.c1), 1, ...rgb(look.c2), 1, ...rgb(look.c3), 1], 20);
    u.set([...bg, look.clear ? 0 : 1], 32);
    const long = Math.max(1, sc.aspect);
    u.set([look.focus[0] * sc.aspect, look.focus[1], long * (0.74 - look.spot * 0.34), photoOnly ? 0 : look.spot], 36);
    const cut = look.cut && gfx.hasMask && !photoOnly;
    // While the camera is close, the words stand alone in the dark; the glow behind comes later.
    const glow = look.close > 1.001 && !sc.live ? Math.min(1, Math.max(0, (t / dur - 0.45) / 0.55)) : 1;
    u.set([photoOnly ? 1 : look.peek * glow * this.glass, look.grain, words ? look.faint : look.opacity, cut ? this.glass : this.masking && photoOnly && gfx.hasMask ? 0.86 : 0], 40);
    const L = this.layerView;
    const k = L.s / v.s;
    u.set([k, L.ox - v.ox * k, L.oy - v.oy * k, look.through * this.glass], 44);
    for (let i = 0; i < 4; i++) {
      const p = this.pokes[i];
      u.set(p ? [p.x, p.y, p.r, p.s] : [0, 0, 1, 0], 48 + i * 4);
    }
    u.set([fly, map.k, cut ? 1 : u[43], this.pinned ? 1 : 0, map.x, map.y, 0, 0], 64);
  }

  /** A cut-out person has no frame, so the art may run past it. A whole photo stays inside. */
  private scissor(v: View, look?: Settings): Box {
    if (look?.cut && this.gfx.hasMask) return [0, 0, this.width, this.height];
    return this.box(v, this.scene!.aspect);
  }
  private box(v: View, aspect: number): Box {
    const x0 = Math.max(0, Math.round(v.ox));
    const y0 = Math.max(0, Math.round(v.oy));
    const x1 = Math.min(this.width, Math.round(v.ox + v.s * aspect));
    const y1 = Math.min(this.height, Math.round(v.oy + v.s));
    return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
  }

  /** `reuse` stretches the finished layer to a new view instead of redrawing it (mid-gesture). */
  draw(look: Settings, v: View, t: number, reuse = false) {
    const sc = this.scene;
    if (!sc) return;
    const { gfx, u } = this;
    const scissor = this.scissor(v, look);
    const L = this.layerView;
    const shot = sc.live ? v : shotView(look, v, sc.aspect, sc.duration, t);
    // A moving camera changes every pixel, so there is nothing to reuse.
    if (sc.live || this.pokes.length || shot !== v) {
      this.layerCount = -1;
      this.fill(look, shot, t, false);
      gfx.pass({ target: 'screen', clear: true, backdrop: true, blit: false, first: 0, count: this.bornBy(t / sc.duration), scissor }, u);
      return;
    }
    const moved = L.s !== v.s || L.ox !== v.ox || L.oy !== v.oy;
    if (moved && !(reuse && this.layerCount >= 0)) this.layerCount = -1;
    if (this.glass !== this.layerGlass) this.layerCount = -1;
    this.layerGlass = this.glass;
    const done = this.bornBy((t - growTime(look)) / sc.duration);
    const born = this.bornBy(t / sc.duration);
    if (done < this.layerCount) this.layerCount = -1;
    if (this.layerCount < 0) {
      this.layerView = { ...v };
      this.fill(look, v, t, false);
      gfx.pass({ target: 'layer', clear: true, backdrop: true, blit: false, first: 0, count: done, scissor }, u);
      this.layerCount = done;
    } else if (done > this.layerCount && !moved) {
      this.fill(look, v, t, false);
      gfx.pass({ target: 'layer', clear: false, backdrop: false, blit: false, first: this.layerCount, count: done - this.layerCount, scissor }, u);
      this.layerCount = done;
    }
    this.fill(look, v, t, false);
    gfx.pass({ target: 'screen', clear: true, backdrop: false, blit: true, first: this.layerCount, count: born - this.layerCount, scissor }, u);
  }

  /**
   * Strokes on their way from one picture to the next. `v` is where the next one sits and `map`
   * takes the last one's places into it. A framed photo opens its edges while strokes are out.
   */
  drawFlight(look: Settings, v: View, map: { k: number; x: number; y: number }, p: number, count: number, near: { view: View; aspect: number; cut: boolean }, open: number) {
    if (!this.scene) return;
    this.layerCount = -1;
    const b = near.cut ? ([0, 0, this.width, this.height] as Box) : this.box(near.view, near.aspect);
    const x0 = Math.round(b[0] * (1 - open));
    const y0 = Math.round(b[1] * (1 - open));
    const x1 = Math.round(b[0] + b[2] + (this.width - b[0] - b[2]) * open);
    const y1 = Math.round(b[1] + b[3] + (this.height - b[1] - b[3]) * open);
    this.fill(look, v, 1e6, false, p, map);
    this.gfx.pass({ target: 'screen', clear: true, backdrop: true, blit: false, first: 0, count, scissor: [x0, y0, x1 - x0, y1 - y0] }, this.u);
  }

  /** One full-quality picture straight to the canvas, for stills. */
  drawFinal(look: Settings, v: View) {
    if (!this.scene) return;
    this.fill(look, v, 1e6, false);
    this.gfx.pass({ target: 'screen', clear: true, backdrop: true, blit: false, first: 0, count: this.scene.count, scissor: this.scissor(v, look) }, this.u);
  }

  drawPhoto(look: Settings, v: View) {
    if (!this.scene) return;
    this.fill(look, v, 0, true);
    this.gfx.pass({ target: 'screen', clear: true, backdrop: true, blit: false, first: 0, count: 0, scissor: this.scissor(v) }, this.u);
  }

  destroy() {
    this.gfx.destroy();
  }
}
