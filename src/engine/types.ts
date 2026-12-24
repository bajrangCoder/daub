/**
 * One instance = one brush stroke or one word tile. 32 bytes:
 *   0  f32x2      centre, art space (y 0..1 down, x 0..aspect)
 *   8  f32x2      half size, art space
 *  16  f32        birth, 0..1 of the timeline (ascending with index)
 *  20  snorm16x2  angle / PI, bend
 *  24  unorm8x4   colour sampled from the photo
 *  28  unorm8x4   atlas layer, random seed, page width used, page start
 */
export const STRIDE = 32;

export type Mode = 'paint' | 'words';
export type BrushId = 'petal' | 'thread' | 'wash' | 'dab' | 'oil' | 'knife' | 'splat' | 'dot' | 'heart';
export type MoveId = 'draw' | 'drift' | 'pop';
export type LayoutId = 'mosaic' | 'rows' | 'flow' | 'confetti';
export type OrderId = 'build' | 'sweep' | 'bloom' | 'sparkle';
export type InkId = 'photo' | 'map' | 'ink' | 'rainbow' | 'mix';

export interface Atlas {
  key: string;
  width: number;
  height: number;
  layers: number;
  /** mips[level] holds every layer back to back, RGBA8. */
  mips: Uint8Array<ArrayBuffer>[];
}

export interface TileSet {
  /** Mosaic tiles repeat their phrase until all share this aspect ratio. */
  aspect: number;
  repeats: number[];
  /** Running text (flow, rows): the aspect of each word. */
  own: number[];
  /** Share of the page width each tile really uses. */
  span: number[];
  /** Where on its page each tile begins, and which page that is. */
  start: number[];
  /** Words from scripts that put no space between words, such as Chinese or Thai. */
  joined?: boolean[];
  page: number[];
  /** Running text: each phrase as a list of tiles. */
  phrases: number[][];
}

export interface GenParams {
  mode: Mode;
  aspect: number;
  seed: number;
  order: OrderId;
  focus: [number, number];
  /** Faces in the picture: x and y as fractions, half height as a fraction of its height. */
  faces: [number, number, number][];
  /** Camera mode: an even layout that does not depend on the photo. */
  live: boolean;
  /** Leave the background out. */
  cut: boolean;
  brush: BrushId;
  strokes: number;
  size: number;
  loose: number;
  words: number;
  layout: LayoutId;
  tiles: TileSet;
}

export interface GenResult {
  data: ArrayBuffer;
  count: number;
  /** Phrases drawn, after counting repeats inside each tile. */
  phrases: number;
}

export type WorkerRequest =
  | { id: number; type: 'photo'; width: number; height: number; pixels: ArrayBuffer; mask: ArrayBuffer | null }
  | { id: number; type: 'refine'; width: number; height: number; pixels: ArrayBuffer; mask: ArrayBuffer }
  | { id: number; type: 'gen'; params: GenParams }
  | { id: number; type: 'brush'; brush: BrushId }
  | { id: number; type: 'text'; key: string; width: number; height: number; layers: ArrayBuffer[] };

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };
