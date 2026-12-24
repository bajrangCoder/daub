import { LOOKS, textKind } from '../state/settings';
import { useStore } from '../state/store';
import { GenClient } from './client';
import { Compositor } from './compositor';
import { createGfx } from './gfx';
import { NO_TILES, studio } from './studio';
import { rasterText } from './text';
import type { Atlas, TileSet } from './types';

const W = 240;
const H = 300;
const A = W / H;

/** Paints a small version of every look from the current photo, one at a time in the background. */
export class Thumbs {
  private client = new GenClient();
  private comp: Promise<Compositor> | null = null;
  private canvas = document.createElement('canvas');
  private crop = document.createElement('canvas');
  private mask = document.createElement('canvas');
  private atlases = new Map<string, { atlas: Atlas; tiles: TileSet }>();
  private run = 0;
  private timer = 0;

  refresh = () => {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.paint().catch((e) => console.warn('Thumbnails', e)), 400);
  };

  private async paint() {
    const run = ++this.run;
    if (!this.comp) this.canvas = document.createElement('canvas'); // a canvas can't change renderer
    this.comp ??= createGfx(this.canvas).then((g) => {
      const c = new Compositor(g);
      g.onLost = () => {
        this.comp = null;
        this.refresh();
      };
      c.resize(W, H);
      return c;
    });
    const comp = await this.comp;
    const { person, settings } = useStore.getState();

    // Close on the face: a full figure is unreadable at this size.
    const from = studio.crop;
    const w = Math.min(from.width, from.height * A) * 0.86;
    const h = w / A;
    const x = Math.min(from.width - w, Math.max(0, settings.focus[0] * from.width - w / 2));
    const y = Math.min(from.height - h, Math.max(0, settings.focus[1] * from.height - h * 0.42));
    const cut = (out: HTMLCanvasElement, src: HTMLCanvasElement) => {
      out.width = W * 1.5;
      out.height = H * 1.5;
      const ctx = out.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, x, y, w, h, 0, 0, out.width, out.height);
      return ctx.getImageData(0, 0, out.width, out.height);
    };
    const photo = cut(this.crop, from);
    const mask = person ? cut(this.mask, studio.cropMask) : null;
    comp.gfx.setPhoto(this.crop, person ? this.mask : null);
    await this.client.photo(photo, mask);
    for (const { id, settings: own } of LOOKS) {
      const s = { ...own, cut: settings.cut };
      if (run !== this.run) return;
      const key = s.mode === 'paint' ? s.brush : s.font + s.text + textKind(s);
      let a = this.atlases.get(key);
      if (!a) {
        if (s.mode === 'paint') a = { atlas: await this.client.brush(s.brush), tiles: NO_TILES };
        else {
          const t = await rasterText(s.text, s.font, textKind(s));
          a = { atlas: await this.client.text(t.key, t.width, t.height, t.layers), tiles: t.tiles };
        }
        this.atlases.set(key, a);
      }
      const r = await this.client.generate({
        mode: s.mode, aspect: A, seed: 3, order: 'sparkle', focus: [0.5, 0.42], faces: [], live: false, cut: s.cut,
        brush: s.brush, strokes: Math.round(s.strokes * 0.45), size: s.size * 1.25, loose: s.loose * 0.4,
        words: Math.min(9000, Math.round(s.words * 0.07)), layout: s.layout, tiles: a.tiles,
      });
      if (run !== this.run) return;
      comp.setScene({ data: r.data, count: r.count, aspect: A, duration: 1, atlas: a.atlas, live: false });
      comp.drawFinal(s, { s: H, ox: 0, oy: 0 });
      const url = this.canvas.toDataURL('image/jpeg', 0.86);
      useStore.setState((st) => ({ thumbs: { ...st.thumbs, [id]: url } }));
    }
  }
}
