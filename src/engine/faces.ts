/** Finds faces in a photo, on the device, so the fine work goes to them wherever they are. */
import type { Frame } from '../state/settings';
import { clampFrame, cropSize } from './photo';

/** Centre and half height, in pixels of the photo it was found in. */
export interface Face { x: number; y: number; r: number }

interface Results { detections: { boundingBox: { xCenter: number; yCenter: number; width: number; height: number } }[] }
interface Detector {
  setOptions(o: { model: 'short' | 'full'; minDetectionConfidence: number }): void;
  onResults(f: (r: Results) => void): void;
  initialize(): Promise<void>;
  send(i: { image: HTMLCanvasElement }): Promise<void>;
}
declare global {
  interface Window { FaceDetection?: new (o: { locateFile: (f: string) => string }) => Detector }
}

let loading: Promise<Detector> | null = null;
let last: Results = { detections: [] };

/** Load this after the cut-out model, never beside it: both unpack through the same globals. */
export function loadFaces(): Promise<Detector> {
  loading ??= (async () => {
    const base = `${import.meta.env.BASE_URL}faces/`;
    await new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = `${base}face_detection.js`;
      s.onload = () => ok();
      s.onerror = () => no(new Error('The face model did not load'));
      document.head.append(s);
    });
    const d = new window.FaceDetection!({ locateFile: (f) => base + f });
    d.setOptions({ model: 'full', minDetectionConfidence: 0.55 });
    d.onResults((r) => (last = r));
    await d.initialize();
    return d;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** Largest first. Looks at the whole photo, then closer, part by part, if nobody shows up. */
export async function findFaces(src: HTMLCanvasElement): Promise<Face[]> {
  const d = await loadFaces();
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  const found: Face[] = [];
  const look = async (x: number, y: number, w: number, h: number) => {
    const k = Math.min(1, 640 / Math.max(w, h));
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    last = { detections: [] };
    await d.send({ image: c });
    for (const { boundingBox: b } of last.detections) {
      const f = { x: x + b.xCenter * w, y: y + b.yCenter * h, r: Math.max(b.width * w, b.height * h) / 2 };
      // Parts overlap, so the same face can turn up twice.
      if (!found.some((o) => Math.hypot(o.x - f.x, o.y - f.y) < Math.max(o.r, f.r))) found.push(f);
    }
  };
  const { width: W, height: H } = src;
  await look(0, 0, W, H);
  if (!found.length) {
    const side = Math.min(W, H) * 0.55;
    const cols = Math.ceil((W / side - 1) / 0.75) + 1;
    const rows = Math.ceil((H / side - 1) / 0.75) + 1;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) await look(((W - side) * i) / (cols - 1), ((H - side) * j) / (rows - 1), side, side);
  }
  return found.sort((a, b) => b.r - a.r).slice(0, 12);
}

/** Where the faces are in the framed picture: x and y as fractions, r as a fraction of its height. */
export function frameFaces(faces: Face[], src: HTMLCanvasElement, frame: Frame): [number, number, number][] {
  const f = clampFrame(src, frame);
  const turned = f.turns % 2 !== 0;
  const w = turned ? src.height : src.width;
  const h = turned ? src.width : src.height;
  const [cw, ch] = cropSize(src, f);
  const a = (f.turns * Math.PI) / 2;
  return faces
    .map(({ x, y, r }): [number, number, number] => {
      const dx = x - src.width / 2;
      const dy = y - src.height / 2;
      const px = ((dx * Math.cos(a) - dy * Math.sin(a)) / w + 0.5 - f.x) / cw;
      const py = ((dx * Math.sin(a) + dy * Math.cos(a)) / h + 0.5 - f.y) / ch;
      return [0.5 + (f.flip ? -px : px), 0.5 + py, r / (h * ch)];
    })
    .filter(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1);
}
