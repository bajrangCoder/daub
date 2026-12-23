import { PRESETS, presetSettings } from '../state/settings';
import { useStore } from '../state/store';
import { GenClient } from './client';
import { Compositor } from './compositor';
import { createGfx } from './gfx';
import { studio } from './studio';
import { rasterText } from './text';
import type { Atlas, Mode, TileSet } from './types';

const SIZE = 176;

/** Paints a tiny version of every style from the current photo, one at a time in the background. */
export class Thumbs {
  private client = new GenClient();
  private comp: Promise<Compositor> | null = null;
  private canvas = document.createElement('canvas');
  private crop = document.createElement('canvas');
  private atlases = new Map<string, { atlas: Atlas; tiles: TileSet }>();
  private run = 0;
  private timer = 0;

  refresh = () => {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.paint(), 500);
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
      c.resize(SIZE, SIZE);
      return c;
    });
    const comp = await this.comp;
    const from = studio.crop;
    const side = Math.min(from.width, from.height);
    this.crop.width = this.crop.height = 256;
    const ctx = this.crop.getContext('2d', { willReadFrequently: true })!;
    const top = from.height > from.width ? Math.min(from.height - side, (from.height - side) * 0.35) : 0;
    ctx.drawImage(from, (from.width - side) / 2, top, side, side, 0, 0, 256, 256);
    comp.gfx.setPhoto(this.crop);
    await this.client.photo(ctx.getImageData(0, 0, 256, 256));
    const first = useStore.getState().settings.mode;
    const jobs: Mode[] = first === 'paint' ? ['paint', 'words'] : ['words', 'paint'];
    for (const mode of jobs) {
      for (const p of PRESETS[mode]) {
        if (run !== this.run) return;
        const s = presetSettings(mode, p);
        const key = mode === 'paint' ? s.brush : s.font + s.text;
        let a = this.atlases.get(key);
        if (!a) {
          if (mode === 'paint') a = { atlas: await this.client.brush(s.brush), tiles: { aspect: 1, repeats: [1] } };
          else {
            const t = await rasterText(s.text, s.font);
            a = { atlas: await this.client.text(t.key, t.width, t.height, t.layers), tiles: t.tiles };
          }
          this.atlases.set(key, a);
        }
        const r = await this.client.generate({
          mode, aspect: 1, seed: 3, order: 'sparkle', focus: [0.5, 0.42], live: false,
          brush: s.brush, strokes: Math.min(3200, s.strokes / 5), size: Math.max(1.1, s.size), loose: s.loose,
          words: Math.min(1500, s.words / 14), layout: s.layout, tiles: a.tiles,
        });
        if (run !== this.run) return;
        comp.setScene({ data: r.data, count: r.count, aspect: 1, duration: 1, atlas: a.atlas, live: false });
        comp.drawFinal(s, { s: SIZE, ox: 0, oy: 0 });
        const url = this.canvas.toDataURL('image/jpeg', 0.85);
        useStore.setState((st) => ({ thumbs: { ...st.thumbs, [p.id]: url } }));
      }
    }
  }
}
