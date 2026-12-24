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
  /** Faintest ink on paper, so a letter stays readable in the light parts. */
  faint: number;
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
  text: 'I love you', font: 'hand', words: 16000, layout: 'flow', weight: 0.52, faint: 0, through: 1,
  peek: 0, grain: 0, cut: true,
  ink: 'photo', c1: '#1a0508', c2: '#c4122f', c3: '#ffe9dc', bg: '#09080a', clear: false,
  light: 1.04, contrast: 1.12, sat: 1.02, spot: 0, focus: [0.5, 0.42],
  order: 'build', move: 'draw', close: 1.9, seconds: 8, seed: 7,
};
const WRITTEN: Partial<Settings> = { mode: 'words', order: 'bloom', close: 7, seconds: 7, words: 30000, peek: 0.45, light: 1.4 };

export interface Look { id: string; name: string; settings: Settings; gift?: boolean }
const look = (id: string, name: string, s: Partial<Settings>): Look => ({ id, name, settings: { ...BASE, ...s } });

/** Openings for a gift letter. Meant to be changed. */
export const LETTERS: { id: string; name: string; title: string; text: string }[] = [
  { id: 'love', name: 'Love', title: 'For you', text: 'I love the way you laugh before you reach the end of the joke. I love your cold feet, your loud singing, and how you always find my hand in a crowd. You make ordinary days feel like the ones we will talk about later. Thank you for choosing me, on the easy days and on the hard ones. I would choose you again, every single time.' },
  { id: 'mum', name: 'Mum', title: 'For Mum', text: 'You were there for every first day and every bad day. You remembered the small things, and you never once made me feel like too much. So much of what is good in me started with you. Thank you for the food, the phone calls, the worrying and the waiting up. I may not say it often enough, so here it is, as many times as it fits. I love you, Mum.' },
  { id: 'birthday', name: 'Birthday', title: 'Happy birthday', text: 'Happy birthday to someone who makes every room warmer. I hope this year brings you slow mornings, good news, and at least one trip you have been putting off. Thank you for the laughs, the honest advice and the stories we can never tell anyone else. Here is to you, and to everything that is still on its way.' },
  { id: 'wedding', name: 'Wedding', title: 'Our day', text: 'Today I promise to be on your side, even when we disagree about the map. I promise to listen, to laugh, and to come home to you. I promise to love who you are and who you are becoming. Whatever we build, we build together. You are my family, my best friend, and my favourite place to be, from this day on.' },
  { id: 'friend', name: 'Friend', title: 'For my friend', text: 'You have seen me at my worst and still picked up the phone. We have shared bad coffee, long walks and secrets that will stay secrets. You tell me the truth, and you do it kindly. I do not know who I would be without you, and I am glad I will never have to find out. Thank you for being my person.' },
];


/** Gift letters: typed in reading order, in letters big enough to read on paper. */
const gift = (id: string, name: string, s: Partial<Settings>): Look => ({
  ...look(id, name, {
    ...WRITTEN, layout: 'rows', words: 6500, text: LETTERS[0].text, faint: 0.13, grain: 0.05, light: 1.05, contrast: 1.45, order: 'build', close: 4, seconds: 8, peek: 0.45, ...s,
  }),
  gift: true,
});

export const LOOKS: Look[] = [
  look('petals', 'Petals', { move: 'drift', strokes: 8000, loose: 0.55 }),
  look('oil', 'Oil', { brush: 'oil', strokes: 16000, loose: 0.1, relief: 0.7, bg: '#17110e', size: 1.15 }),
  look('threads', 'Threads', { brush: 'thread', strokes: 26000, loose: 0.5, relief: 0, size: 1.1 }),
  look('watercolour', 'Watercolour', { brush: 'wash', strokes: 5200, loose: 0.1, relief: 0, opacity: 0.75, bg: '#f5f1e8', grain: 0.05, light: 1.1, close: 1.4 }),
  look('gilded', 'Gilded', { brush: 'thread', strokes: 24000, loose: 0.6, relief: 0.3, ink: 'map', c1: '#140b03', c2: '#b87a1d', c3: '#fff0c2', bg: '#0a0704', contrast: 1.35 }),
  look('sketch', 'Pencil', { brush: 'thread', strokes: 30000, size: 0.8, loose: 0.35, relief: 0, ink: 'map', c1: '#1c1b1f', c2: '#77757c', c3: '#f3f0e9', bg: '#f3f0e9', grain: 0.07, light: 1.15, contrast: 1.35 }),
  look('blossom', 'Blossom', { strokes: 8500, loose: 0.45, move: 'drift', ink: 'map', c1: '#4a1230', c2: '#e8799f', c3: '#fff3f0', bg: '#fbe9ea', light: 1.1 }),
  look('moonlight', 'Moonlight', { strokes: 9000, loose: 0.5, move: 'drift', ink: 'map', c1: '#071230', c2: '#4377c4', c3: '#f1f6ff', bg: '#050813' }),
  look('hearts', 'Hearts', { brush: 'heart', strokes: 9000, loose: 0.15, move: 'pop', bg: '#14060a' }),
  look('splash', 'Splash', { brush: 'splat', strokes: 9000, loose: 0.1, move: 'pop', sat: 1.35, bg: '#faf7f0', grain: 0.04 }),
  look('knife', 'Palette knife', { brush: 'knife', strokes: 9000, loose: 0.05, relief: 0.85, sat: 1.15, bg: '#1b1613' }),
  look('comic', 'Pop art', { brush: 'dot', strokes: 14000, loose: 0, relief: 0, move: 'pop', ink: 'map', c1: '#1d1a5e', c2: '#ff3f6c', c3: '#fff2c4', bg: '#ffd23f', contrast: 1.5 }),
  look('script', 'Handwritten', { ...WRITTEN }),
  look('letter', 'Love letter', { ...WRITTEN, layout: 'rows', font: 'type', words: 9000, faint: 0.05, ink: 'ink', c1: '#2a1c18', c2: '#2a1c18', bg: '#f3ecdd', grain: 0.05, light: 1.25, contrast: 1.35, order: 'build', close: 5, peek: 0.2 }),
  look('scarlet', 'Scarlet', { ...WRITTEN, font: 'poster', ink: 'map', c1: '#2a0409', c2: '#dc1530', c3: '#ffeade', bg: '#0b0305', contrast: 1.3 }),
  look('million', 'Countless', { ...WRITTEN, layout: 'mosaic', words: 1000000, font: 'fat', peek: 0.2, close: 60, seconds: 9, light: 1.12 }),
  look('neon', 'Neon', { ...WRITTEN, font: 'script', ink: 'map', c1: '#04303a', c2: '#12c9d8', c3: '#ffe3f4', bg: '#03070b', contrast: 1.3 }),
  look('goldwords', 'Gold words', { ...WRITTEN, font: 'book', ink: 'map', c1: '#1d1003', c2: '#c08427', c3: '#fff1c9', bg: '#0b0804', contrast: 1.3 }),
  look('news', 'Newsprint', { ...WRITTEN, layout: 'rows', font: 'poster', words: 12000, ink: 'ink', c1: '#17171a', c2: '#17171a', bg: '#e8e5dd', grain: 0.07, light: 1.25, contrast: 1.45, order: 'build', close: 5, peek: 0.15 }),
  look('confetti', 'Confetti', { ...WRITTEN, layout: 'confetti', font: 'fat', words: 26000, move: 'pop', close: 4, light: 1.25, sat: 1.25 }),

  gift('typed', 'Typed', { font: 'type', ink: 'ink', c1: '#2a1c18', c2: '#2a1c18', bg: '#f3ecdd' }),
  gift('vows', 'Ivory', { font: 'book', ink: 'ink', c1: '#6e4a1c', c2: '#4d3212', bg: '#faf6ec' }),
  gift('colour', 'In colour', { font: 'type', ink: 'photo', bg: '#fcfaf5', light: 1, contrast: 1.2, sat: 1.25, weight: 0.62 }),
  gift('wine', 'Wine', { font: 'hand', ink: 'map', c1: '#5d1628', c2: '#e2788a', c3: '#fff0e8', bg: '#2a0912', grain: 0.02, light: 1.3 }),
  gift('night', 'Midnight', { font: 'hand', ink: 'map', c1: '#1b2c57', c2: '#7f9fdc', c3: '#fdf6e3', bg: '#0c1430', grain: 0.02, light: 1.3 }),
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
export const textKind = (s: Settings, live = false) => (!live && (s.layout === 'flow' || s.layout === 'rows') ? s.layout : 'tile');
