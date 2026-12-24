import { FONTS, type FontId } from '../state/settings';
import type { TileSet } from './types';

const W = 1024;
const H = 128;
const MAX_PHRASES = 20;

/** Commas and new lines separate phrases; long ones are broken so every tile stays readable. */
export function splitPhrases(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\n,،、]+/)) {
    let line = '';
    for (const word of raw.trim().split(/\s+/)) {
      if (line && (line + ' ' + word).length > 22) {
        out.push(line);
        line = word;
      } else line = line ? line + ' ' + word : word;
    }
    if (line) out.push(line.slice(0, 40));
  }
  return out.length ? out.slice(0, MAX_PHRASES) : ['love'];
}

export interface TextPages {
  key: string;
  width: number;
  height: number;
  layers: ArrayBuffer[];
  tiles: TileSet;
}

export function textKey(text: string, font: FontId, running: boolean) {
  return `text:${font}:${running ? 'run' : 'tile'}:${splitPhrases(text).join('|')}`;
}

const MAX_PAGES = 40;

/**
 * Draws the lettering onto atlas pages; the worker turns them into distance fields.
 * `running` text gets a page per word. Mosaic tiles get a page per phrase, repeated to fit.
 */
export async function rasterText(text: string, font: FontId, running: boolean): Promise<TextPages> {
  const lines = splitPhrases(text);
  const css = FONTS[font].css;
  await document.fonts.load(css, lines.join('')).catch(() => []);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const full = `${css}, "Hanken Grotesk Variable", sans-serif`;
  ctx.font = full;

  const pages: string[] = [];
  const phrases = lines.map((line) =>
    (running ? line.split(' ') : [line]).map((w) => {
      let i = pages.indexOf(w);
      if (i < 0) i = pages.length < MAX_PAGES ? pages.push(w) - 1 : pages.length - 1;
      return i;
    }),
  );
  const space = Math.min(28, ctx.measureText(' ').width || 25);
  const pad = running ? 6 : space;
  const sizes = pages.map((p) => {
    const m = ctx.measureText(p);
    // Script letters reach past their own width, so measure the ink, not the advance.
    const left = Math.max(0, m.actualBoundingBoxLeft);
    const w = Math.max(m.width, m.actualBoundingBoxRight) + left;
    return { w: w + pad, left, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent };
  });
  const up = Math.max(...sizes.map((s) => s.up), 10);
  const down = Math.max(...sizes.map((s) => s.down), 0);
  const tall = (up + down) * 1.1;
  const widest = Math.max(...sizes.map((s) => s.w));
  const repeats = sizes.map((s) => (running ? 1 : Math.max(1, Math.round(widest / s.w))));
  const span = sizes.map((s, i) => Math.min(1, Math.ceil(((s.w * repeats[i]) / tall) * H) / W));
  const layers = pages.map((p, i) => {
    const total = sizes[i].w * repeats[i];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform((W * span[i]) / total, 0, 0, H / tall, 0, 0);
    ctx.font = full;
    ctx.fillStyle = '#fff';
    for (let k = 0; k < repeats[i]; k++) ctx.fillText(p, k * sizes[i].w + sizes[i].left + pad / 2, up + tall * 0.045);
    return ctx.getImageData(0, 0, W, H).data.buffer as ArrayBuffer;
  });
  const tiles: TileSet = { aspect: widest / tall, repeats, own: sizes.map((s) => s.w / tall), span, phrases };
  return { key: textKey(text, font, running), width: W, height: H, layers, tiles };
}
