import type { BrushId, InkId, LayoutId, Mode, MoveId, OrderId } from '../engine/types';

export type FontId = 'fat' | 'poster' | 'script' | 'book' | 'type' | 'hand';

export interface Settings {
  mode: Mode;
  brush: BrushId;
  strokes: number;
  size: number;
  loose: number;
  relief: number;
  opacity: number;
  text: string;
  font: FontId;
  words: number;
  layout: LayoutId;
  weight: number;
  /** 1 = the photo shows inside the letters, 0 = one flat colour per word. */
  through: number;
  /** How much of the photo shows behind the art. */
  peek: number;
  /** Paper texture. */
  grain: number;
  /** Paint only the person. */
  cut: boolean;
  ink: InkId;
  c1: string;
  c2: string;
  c3: string;
  bg: string;
  /** See-through background, for export. */
  clear: boolean;
  light: number;
  contrast: number;
  sat: number;
  spot: number;
  focus: [number, number];
  order: OrderId;
  move: MoveId;
  /** Zoom the film opens with; 1 keeps the camera still. */
  close: number;
  seconds: number;
  seed: number;
}

export type FormatId = 'original' | 'square' | 'post' | 'reel';
export const FORMATS: Record<FormatId, { label: string; ratio: number | null }> = {
  original: { label: 'Original', ratio: null },
  reel: { label: 'Reel', ratio: 9 / 16 },
  post: { label: 'Post', ratio: 4 / 5 },
  square: { label: 'Square', ratio: 1 },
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
  hand: { label: 'Brush pen', css: '400 100px "Caveat Brush"' },
  script: { label: 'Script', css: '400 100px "Pacifico"' },
  poster: { label: 'Poster', css: '400 100px "Anton"' },
  type: { label: 'Typewriter', css: '700 100px "Courier Prime"' },
  book: { label: 'Bookish', css: '400 100px "Abril Fatface"' },
  fat: { label: 'Chunky', css: '400 100px "Bagel Fat One"' },
};

const BASE: Settings = {
  mode: 'paint', brush: 'petal', strokes: 9000, size: 1, loose: 0.4, relief: 0.2, opacity: 1,
  text: 'I love you', font: 'hand', words: 16000, layout: 'flow', weight: 0.52, through: 1,
  peek: 0, grain: 0, cut: true,
  ink: 'photo', c1: '#1a0508', c2: '#c4122f', c3: '#ffe9dc', bg: '#09080a', clear: false,
  light: 1.04, contrast: 1.12, sat: 1.02, spot: 0, focus: [0.5, 0.42],
  order: 'build', move: 'draw', close: 1.9, seconds: 8, seed: 7,
};
const WRITTEN: Partial<Settings> = { mode: 'words', order: 'bloom', close: 7, seconds: 7, words: 30000, peek: 0.45, light: 1.4 };

export interface Look { id: string; name: string; settings: Settings }
const look = (id: string, name: string, s: Partial<Settings>): Look => ({ id, name, settings: { ...BASE, ...s } });

export const LOOKS: Look[] = [
  look('petals', 'Petals', { move: 'drift', strokes: 8000, loose: 0.55 }),
  look('oil', 'Oil', { brush: 'oil', strokes: 16000, loose: 0.1, relief: 0.7, bg: '#17110e', size: 1.15 }),
  look('threads', 'Threads', { brush: 'thread', strokes: 26000, loose: 0.5, relief: 0, size: 1.1 }),
  look('watercolour', 'Watercolour', { brush: 'wash', strokes: 5200, loose: 0.1, relief: 0, opacity: 0.75, bg: '#f5f1e8', grain: 0.05, light: 1.1, close: 1.4 }),
  look('gilded', 'Gilded', { brush: 'thread', strokes: 24000, loose: 0.6, relief: 0.3, ink: 'map', c1: '#140b03', c2: '#b87a1d', c3: '#fff0c2', bg: '#0a0704', contrast: 1.35 }),
  look('script', 'Handwritten', { ...WRITTEN }),
  look('letter', 'Love letter', { ...WRITTEN, layout: 'rows', font: 'type', words: 9000, ink: 'ink', c1: '#2a1c18', c2: '#2a1c18', bg: '#f3ecdd', grain: 0.05, light: 1.25, contrast: 1.35, order: 'build', close: 5, peek: 0.2 }),
  look('scarlet', 'Scarlet', { ...WRITTEN, font: 'poster', ink: 'map', c1: '#2a0409', c2: '#dc1530', c3: '#ffeade', bg: '#0b0305', contrast: 1.3 }),
  look('million', 'Countless', { ...WRITTEN, layout: 'mosaic', words: 1000000, font: 'fat', peek: 0.2, close: 60, seconds: 9, light: 1.12 }),
];

export const lookById = (id: string) => LOOKS.find((l) => l.id === id) ?? LOOKS[0];

/** Colour moods: one tap recolours any look. */
export const MOODS: { id: string; name: string; colours: [string, string, string] | null }[] = [
  { id: 'photo', name: 'Photo', colours: null },
  { id: 'scarlet', name: 'Scarlet', colours: ['#2a0409', '#dc1530', '#ffeade'] },
  { id: 'gold', name: 'Gold', colours: ['#140b03', '#b87a1d', '#fff0c2'] },
  { id: 'blue', name: 'Moonlight', colours: ['#050a1c', '#3a66b0', '#eef4ff'] },
  { id: 'rose', name: 'Rose', colours: ['#260816', '#e0527f', '#fff0ea'] },
  { id: 'sea', name: 'Sea glass', colours: ['#04191a', '#239183', '#f2fbe4'] },
  { id: 'silver', name: 'Silver', colours: ['#0a0a0b', '#7d7d82', '#ffffff'] },
];

export const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 128;
};

/** Settings that need a new layout from the worker. Everything else only redraws. */
const GEN: Record<Mode, (keyof Settings)[]> = {
  paint: ['brush', 'strokes', 'size', 'loose', 'order', 'focus', 'seed', 'cut'],
  words: ['text', 'font', 'words', 'layout', 'order', 'focus', 'seed', 'cut'],
};
export function genKey(s: Settings) {
  return s.mode + JSON.stringify(GEN[s.mode].map((k) => s[k]));
}
export const isRunning = (s: Settings) => s.mode === 'words' && (s.layout === 'flow' || s.layout === 'rows');
