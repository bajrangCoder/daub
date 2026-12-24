import { FONTS, type FontId } from '../state/settings';
import type { TileSet } from './types';

const W = 1024;
const MAX_PHRASES = 20;
const MAX_PAGES = 240;

/** tile: phrases repeated to a common width. flow: short phrases. rows: the text exactly as written. */
export type TextKind = 'tile' | 'flow' | 'rows';

/** Commas and new lines separate phrases; long ones are broken so every tile stays readable. */
export function splitPhrases(text: string, max = MAX_PHRASES): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\n,،、.!?;:।。]+/)) {
    let line = '';
    for (const word of raw.trim().split(/\s+/)) {
      if (line && (line + ' ' + word).length > 22) {
        out.push(line);
        line = word;
      } else line = line ? line + ' ' + word : word;
    }
    if (line) out.push(line.slice(0, 40));
  }
  return out.length ? out.slice(0, max) : ['love'];
}

/** Every word in reading order. Scripts without spaces are split where a reader would. */
export function letterWords(text: string): string[] {
  const out: string[] = [];
  for (const w of text.trim().split(/\s+/)) {
    if (!w) continue;
    if ([...w].length <= 16 || !('Segmenter' in Intl)) out.push(w);
    else for (const s of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(w)) out.push(s.segment);
  }
  if (!out.length) out.push('love');
  // A longer text gets a mark where it starts over.
  if (out.length > 8) out.push('♥\uFE0E');
  return out;
}

export interface TextPages {
  key: string;
  width: number;
  height: number;
  layers: ArrayBuffer[];
  tiles: TileSet;
}

export function textKey(text: string, font: FontId, kind: TextKind) {
  return `text:${font}:${kind}:${kind === 'rows' ? letterWords(text).join(' ') : splitPhrases(text).join('|')}`;
}

/** Draws the lettering onto atlas pages; the worker turns them into distance fields. */
export async function rasterText(text: string, font: FontId, kind: TextKind): Promise<TextPages> {
  const css = FONTS[font].css;
  await document.fonts.load(css, text || 'love').catch(() => []);
  const key = textKey(text, font, kind);
  const full = `${css}, "Hanken Grotesk Variable", sans-serif`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = full;

  const lines = kind === 'rows' ? [] : splitPhrases(text);
  const pieces: string[] = [];
  const index = new Map<string, number>();
  const add = (w: string) => {
    let i = index.get(w);
    if (i === undefined) index.set(w, (i = pieces.push(w) - 1));
    return i;
  };
  const phrases = kind === 'rows' ? [letterWords(text).map(add)] : lines.map((l) => (kind === 'flow' ? l.split(' ') : [l]).map(add));

  const sizes = pieces.map((p) => {
    const m = ctx.measureText(p);
    // Script letters reach past their own width, so measure the ink, not the advance.
    const left = Math.max(0, m.actualBoundingBoxLeft);
    return { w: Math.max(m.width, m.actualBoundingBoxRight) + left, left, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent };
  });
  const up = Math.max(...sizes.map((s) => s.up), 10);
  const down = Math.max(...sizes.map((s) => s.down), 0);
  const tall = (up + down) * 1.1;
  const base = up + tall * 0.045;
  const page = (H: number) => {
    canvas.width = W;
    canvas.height = H;
    ctx.fillStyle = '#fff';
    ctx.font = full;
  };
  const read = (H: number) => ctx.getImageData(0, 0, W, H).data.buffer as ArrayBuffer;
  const layers: ArrayBuffer[] = [];

  if (kind === 'tile') {
    const H = 128;
    const pad = Math.min(28, ctx.measureText(' ').width || 25);
    const wide = sizes.map((s) => s.w + pad);
    const widest = Math.max(...wide);
    const repeats = wide.map((w) => Math.max(1, Math.round(widest / w)));
    const span = wide.map((w, i) => Math.min(1, Math.ceil(((w * repeats[i]) / tall) * H) / W));
    pieces.forEach((p, i) => {
      page(H);
      ctx.setTransform((W * span[i]) / (wide[i] * repeats[i]), 0, 0, H / tall, 0, 0);
      for (let k = 0; k < repeats[i]; k++) ctx.fillText(p, k * wide[i] + sizes[i].left + pad / 2, base);
      layers.push(read(H));
    });
    const none = pieces.map(() => 0);
    return { key, width: W, height: H, layers, tiles: { aspect: widest / tall, repeats, own: wide.map((w) => w / tall), span, start: none, page: none.map((_, i) => i), phrases } };
  }

  // Running text packs many words onto each page. A long letter uses smaller pages.
  const area = sizes.reduce((a, s) => a + s.w / tall + 0.13, 0);
  const H = (area * 128) / W > 40 ? 64 : 128;
  const unit = W / 255; // page positions travel to the GPU as bytes
  const gap = 8;
  const cells = sizes.map((s) => Math.min(255, Math.ceil(((s.w / tall) * H + gap * 2) / unit)));
  const start: number[] = [];
  const onPage: number[] = [];
  let x = 0;
  let n = 0;
  for (const c of cells) {
    if (x + c > 255) {
      x = 0;
      n++;
    }
    start.push(x / 255);
    onPage.push(n);
    x += c;
  }
  page(H);
  let now = 0;
  pieces.forEach((p, i) => {
    if (onPage[i] >= MAX_PAGES) return;
    if (onPage[i] !== now) {
      layers.push(read(H));
      page(H);
      now = onPage[i];
    }
    const width = cells[i] * unit;
    const k = Math.min(H / tall, (width - gap * 2) / sizes[i].w);
    ctx.setTransform(k, 0, 0, H / tall, start[i] * W + (width - sizes[i].w * k) / 2, 0);
    ctx.fillText(p, sizes[i].left, base);
  });
  layers.push(read(H));
  const keep = phrases.map((l) => l.filter((i) => onPage[i] < MAX_PAGES));
  const tiles: TileSet = {
    aspect: 1, repeats: pieces.map(() => 1), own: cells.map((c) => (c * unit) / H), span: cells.map((c) => c / 255), start, page: onPage, phrases: keep,
    joined: pieces.map((p) => /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]$/u.test(p)),
  };
  return { key, width: W, height: H, layers, tiles };
}
