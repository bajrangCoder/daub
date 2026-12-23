import type { BrushId, InkId, LayoutId, Mode, OrderId } from '../engine/types';

export type FontId = 'fat' | 'poster' | 'script' | 'book' | 'type' | 'hand';

export interface Settings {
  mode: Mode;
  brush: BrushId;
  strokes: number;
  size: number;
  loose: number;
  relief: number;
  text: string;
  font: FontId;
  words: number;
  layout: LayoutId;
  weight: number;
  /** How much of the photo shows through behind the art. */
  peek: number;
  ink: InkId;
  c1: string;
  c2: string;
  c3: string;
  bg: string;
  /** Leave the background see-through. */
  clear: boolean;
  light: number;
  contrast: number;
  sat: number;
  spot: number;
  focus: [number, number];
  order: OrderId;
  seconds: number;
  seed: number;
}

export type FormatId = 'original' | 'square' | 'post' | 'reel';
export const FORMATS: Record<FormatId, { label: string; ratio: number | null }> = {
  original: { label: 'Original', ratio: null },
  square: { label: 'Square', ratio: 1 },
  post: { label: 'Post', ratio: 4 / 5 },
  reel: { label: 'Reel', ratio: 9 / 16 },
};

export interface Frame {
  format: FormatId;
  zoom: number;
  x: number;
  y: number;
  turns: number;
  flip: boolean;
}

export const FRAME0: Frame = { format: 'original', zoom: 1, x: 0.5, y: 0.5, turns: 0, flip: false };

export const FONTS: Record<FontId, { label: string; css: string }> = {
  fat: { label: 'Chunky', css: '400 100px "Bagel Fat One"' },
  poster: { label: 'Poster', css: '400 100px "Anton"' },
  script: { label: 'Script', css: '400 100px "Pacifico"' },
  book: { label: 'Bookish', css: '400 100px "Abril Fatface"' },
  type: { label: 'Typewriter', css: '700 100px "Courier Prime"' },
  hand: { label: 'Brush pen', css: '400 100px "Caveat Brush"' },
};

const SHARED = {
  c1: '#ff4d6d', c2: '#ffb703', c3: '#fff1e0',
  clear: false, light: 1.05, contrast: 1.1, sat: 1.1,
  focus: [0.5, 0.42] as [number, number], seed: 7,
};

export const PAINT0: Settings = {
  ...SHARED,
  mode: 'paint', brush: 'dab', strokes: 14000, size: 1, loose: 0.3, relief: 0.25,
  text: 'I love you', font: 'fat', words: 20000, layout: 'mosaic', weight: 0.5,
  peek: 0, ink: 'photo', bg: '#0c0b0d', spot: 0, order: 'build', seconds: 7,
};

export const WORDS0: Settings = {
  ...PAINT0,
  mode: 'words', bg: '#08070a', peek: 0.32, light: 1.1, contrast: 1.15, sat: 1.25, order: 'sparkle', seconds: 6,
};

export interface Preset { id: string; name: string; set: Partial<Settings> }

const PAINT: Preset[] = [
  { id: 'midnight', name: 'Midnight', set: { contrast: 1.3, spot: 0.85, strokes: 9000, loose: 0.5, size: 0.8, relief: 0.15 } },
  { id: 'oil', name: 'Oil', set: { brush: 'oil', strokes: 32000, loose: 0.1, relief: 0.75, bg: '#2b1d16' } },
  { id: 'splatter', name: 'Splatter', set: { brush: 'splat', strokes: 11000, loose: 0.35, relief: 0.4, bg: '#f7f5ef', sat: 1.45, seconds: 6 } },
  { id: 'crimson', name: 'Crimson', set: { ink: 'map', c1: '#12060a', c2: '#c4122f', c3: '#ffe3da', contrast: 1.35, bg: '#0b0507', spot: 0.5, loose: 0.35 } },
  { id: 'knife', name: 'Knife', set: { brush: 'knife', strokes: 5200, size: 1.25, loose: 0.05, relief: 0.95, bg: '#d9d3c6', sat: 1.2 } },
  { id: 'dots', name: 'Dots', set: { brush: 'dot', strokes: 26000, loose: 0.35, relief: 0.2, bg: '#10214a', sat: 1.5, order: 'bloom' } },
  { id: 'hearts', name: 'Hearts', set: { brush: 'heart', strokes: 13000, loose: 0.2, relief: 0.35, ink: 'map', c1: '#4a0a2c', c2: '#f0457d', c3: '#fff0ea', bg: '#2c0619', order: 'bloom' } },
  { id: 'cyanotype', name: 'Blueprint', set: { brush: 'oil', strokes: 22000, ink: 'map', c1: '#0a2550', c2: '#3f7fb8', c3: '#f3f7f2', bg: '#0a2550', relief: 0.2, order: 'sweep' } },
  { id: 'pop', name: 'Pop', set: { brush: 'dot', strokes: 9000, size: 0.8, ink: 'map', c1: '#2430a8', c2: '#ff4f5e', c3: '#ffe14a', bg: '#fff6d8', relief: 0, contrast: 1.4 } },
];

const WORDS: Preset[] = [
  { id: 'love', name: 'I love you', set: {} },
  { id: 'rose', name: 'Rose', set: { text: 'love, amour, amor, pyaar', font: 'script', ink: 'ink', c1: '#ff2e63', c2: '#ff9a5c', words: 16000, light: 1.35, contrast: 1.35, bg: '#14040a', order: 'bloom' } },
  { id: 'million', name: 'A million', set: { words: 1000000, seconds: 5 } },
  { id: 'letter', name: 'Letter', set: { text: 'my dear, always yours, love', font: 'type', layout: 'rows', words: 14000, ink: 'ink', c1: '#1d1a17', c2: '#1d1a17', bg: '#f6f0e2', contrast: 1.5, light: 0.85, peek: 0.4, weight: 0.62, order: 'build' } },
  { id: 'emoji', name: 'Hearts', set: { text: '❤️', words: 9000, sat: 1.4, weight: 0.55, order: 'bloom', bg: '#16050c' } },
  { id: 'neon', name: 'Neon', set: { text: 'you & me', font: 'hand', ink: 'rainbow', layout: 'flow', words: 14000, light: 1.35, contrast: 1.35, bg: '#05040f' } },
  { id: 'gold', name: 'Gold', set: { text: 'FOREVER', font: 'book', ink: 'map', c1: '#1a0f02', c2: '#c98a1b', c3: '#fff3c4', words: 18000, light: 1.3, contrast: 1.3, bg: '#0c0803', order: 'sweep' } },
  { id: 'confetti', name: 'Confetti', set: { text: 'yay!, love, happy birthday', layout: 'confetti', ink: 'photo', sat: 1.7, words: 15000, bg: '#fffaf0', peek: 0.3, light: 1 } },
];

export const PRESETS: Record<Mode, Preset[]> = { paint: PAINT, words: WORDS };
export const DEFAULTS: Record<Mode, Settings> = { paint: PAINT0, words: WORDS0 };

export function presetSettings(mode: Mode, p: Preset): Settings {
  return { ...DEFAULTS[mode], ...p.set };
}

/** Settings that need a new layout from the worker. Everything else only redraws. */
const GEN: Record<Mode, (keyof Settings)[]> = {
  paint: ['brush', 'strokes', 'size', 'loose', 'order', 'focus', 'seed'],
  words: ['text', 'font', 'words', 'layout', 'order', 'focus', 'seed'],
};
export function genKey(s: Settings) {
  return s.mode + JSON.stringify(GEN[s.mode].map((k) => s[k]));
}
