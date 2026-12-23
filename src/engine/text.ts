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

export function textKey(text: string, font: FontId) {
  return `text:${font}:${splitPhrases(text).join('|')}`;
}

/** Draws each phrase to fill one atlas page. The worker turns the pages into distance fields. */
export async function rasterText(text: string, font: FontId): Promise<TextPages> {
  const phrases = splitPhrases(text);
  const css = FONTS[font].css;
  await document.fonts.load(css, phrases.join('')).catch(() => []);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const full = `${css}, "Hanken Grotesk Variable", sans-serif`;
  ctx.font = full;
  const space = ctx.measureText(' ').width || 25;
  const sizes = phrases.map((p) => {
    const m = ctx.measureText(p);
    return { w: m.width + Math.min(space, 28), up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent };
  });
  const up = Math.max(...sizes.map((s) => s.up), 10);
  const down = Math.max(...sizes.map((s) => s.down), 0);
  const tall = (up + down) * 1.12;
  const widest = Math.max(...sizes.map((s) => s.w));
  const repeats = sizes.map((s) => Math.max(1, Math.round(widest / s.w)));
  const layers = phrases.map((p, i) => {
    const n = repeats[i];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(W / (sizes[i].w * n), 0, 0, H / tall, 0, 0);
    ctx.font = full;
    ctx.fillStyle = '#fff';
    const gap = Math.min(space, 28) / 2;
    for (let k = 0; k < n; k++) ctx.fillText(p, k * sizes[i].w + gap, up + tall * 0.053);
    return ctx.getImageData(0, 0, W, H).data.buffer as ArrayBuffer;
  });
  return { key: textKey(text, font), width: W, height: H, layers, tiles: { aspect: widest / tall, repeats } };
}
