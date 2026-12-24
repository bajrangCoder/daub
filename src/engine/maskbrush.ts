import type { Frame } from '../state/settings';
import { clampFrame, cropSize } from './photo';

export type MaskTool = 'keep' | 'remove';

/**
 * A brush that stops at edges. The middle of the brush always counts; further out it only
 * takes pixels that look like the middle, so hair, fur and hands don't need a steady hand.
 */
export class MaskBrush {
  readonly m: Uint8ClampedArray;
  private past: Uint8ClampedArray[] = [];
  readonly w: number;
  readonly h: number;
  private rgb: Uint8ClampedArray;
  private ctx: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement, photo: HTMLCanvasElement) {
    this.w = canvas.width;
    this.h = canvas.height;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(photo, 0, 0, this.w, this.h);
    this.rgb = x.getImageData(0, 0, this.w, this.h).data;
    const d = this.ctx.getImageData(0, 0, this.w, this.h).data;
    this.m = new Uint8ClampedArray(this.w * this.h);
    for (let i = 0; i < this.m.length; i++) this.m[i] = d[i * 4];
  }

  get steps() {
    return this.past.length;
  }
  /** Share of the photo that is kept. */
  get cover() {
    let n = 0;
    for (const v of this.m) n += v;
    return n / (this.m.length * 255);
  }

  begin() {
    this.past.push(this.m.slice());
    if (this.past.length > 24) this.past.shift();
  }
  undo() {
    const p = this.past.pop();
    if (!p) return;
    this.m.set(p);
    this.show(0, 0, this.w, this.h);
  }
  /** Replaces everything: with an earlier mask, or with nothing. */
  set(mask: Uint8ClampedArray | null) {
    this.begin();
    if (mask) this.m.set(mask);
    else this.m.fill(0);
    this.show(0, 0, this.w, this.h);
  }

  dab(x: number, y: number, r: number, tool: MaskTool) {
    const { w, h, rgb, m } = this;
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(w - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(h - 1, Math.ceil(y + r));
    if (x1 < x0 || y1 < y0) return;
    const core = Math.max(1.5, r * 0.38);
    let [R, G, B, n] = [0, 0, 0, 0];
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        if ((px - x) ** 2 + (py - y) ** 2 > core * core) continue;
        const i = (py * w + px) * 4;
        R += rgb[i];
        G += rgb[i + 1];
        B += rgb[i + 2];
        n++;
      }
    if (!n) return;
    R /= n;
    G /= n;
    B /= n;
    let spread = 0;
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        if ((px - x) ** 2 + (py - y) ** 2 > core * core) continue;
        const i = (py * w + px) * 4;
        spread += Math.abs(rgb[i] - R) + Math.abs(rgb[i + 1] - G) + Math.abs(rgb[i + 2] - B);
      }
    // Busy surfaces such as fur vary a lot by themselves, so they are judged more loosely.
    const near = 34 + (spread / n) * 1.5;
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const d = Math.hypot(px - x, py - y);
        if (d > r) continue;
        const j = py * w + px;
        const i = j * 4;
        const off = Math.abs(rgb[i] - R) + Math.abs(rgb[i + 1] - G) + Math.abs(rgb[i + 2] - B);
        const same = Math.min(1, Math.max(0, (near * 1.8 - off) / (near * 0.8)));
        const inner = Math.min(1, Math.max(0, (core * 1.25 - d) / (core * 0.25)));
        const a = Math.max(inner, same * Math.min(1, (r - d) / (r * 0.15))) * 255;
        m[j] = tool === 'keep' ? Math.max(m[j], a) : Math.min(m[j], 255 - a);
      }
    this.show(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  private show(x: number, y: number, w: number, h: number) {
    const img = this.ctx.createImageData(w, h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const v = this.m[(y + j) * this.w + x + i];
        const o = (j * w + i) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    this.ctx.putImageData(img, x, y);
  }
}

/** Art position (x 0..1 across, y 0..1 down) to photo pixels, plus photo pixels per art height. The reverse of cropInto. */
export function artToPhoto(src: { width: number; height: number }, frame: Frame, u: number, v: number) {
  const f = clampFrame(src, frame);
  const turned = f.turns % 2 !== 0;
  const w = turned ? src.height : src.width;
  const h = turned ? src.width : src.height;
  const [cw, ch] = cropSize(src, f);
  const fl = f.flip ? -1 : 1;
  const x = (u - 0.5) * cw * w * fl - fl * (0.5 - f.x) * w;
  const y = (v - 0.5) * ch * h - (0.5 - f.y) * h;
  const a = (-f.turns * Math.PI) / 2;
  const c = Math.round(Math.cos(a));
  const s = Math.round(Math.sin(a));
  return { x: x * c - y * s + src.width / 2, y: x * s + y * c + src.height / 2, scale: ch * h };
}
