import { FORMATS, type Frame } from '../state/settings';

const MAX_SOURCE = 3000;
const MAX_CROP = 1280;

export async function readPhoto(file: Blob): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap | HTMLImageElement;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Safari opens some formats (HEIC) only through <img>.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      bmp = img;
    } catch {
      throw new Error("This photo couldn't be opened. Try a JPG or PNG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const k = Math.min(1, MAX_SOURCE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = c.getContext('2d')!;
  // Cut-outs get a neutral backing instead of turning black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  if ('close' in bmp) bmp.close();
  return c;
}

export function frameAspect(src: { width: number; height: number }, f: Frame) {
  const turned = f.turns % 2 !== 0;
  const own = turned ? src.height / src.width : src.width / src.height;
  return FORMATS[f.format].ratio ?? Math.min(2.2, Math.max(0.45, own));
}

/** Size of the crop window as a fraction of the (turned) photo. */
export function cropSize(src: { width: number; height: number }, f: Frame): [number, number] {
  const turned = f.turns % 2 !== 0;
  const w = turned ? src.height : src.width;
  const h = turned ? src.width : src.height;
  const A = frameAspect(src, f);
  const cw = Math.min(w, h * A) / f.zoom;
  return [cw / w, cw / A / h];
}

export function clampFrame(src: { width: number; height: number }, f: Frame): Frame {
  const zoom = Math.min(6, Math.max(1, f.zoom));
  const [cw, ch] = cropSize(src, { ...f, zoom });
  const x = Math.min(1 - cw / 2, Math.max(cw / 2, f.x));
  const y = Math.min(1 - ch / 2, Math.max(ch / 2, f.y));
  return { ...f, zoom, x, y };
}

/** Draws the framed part of the photo into `out`. */
export function cropInto(out: HTMLCanvasElement, src: HTMLCanvasElement, frame: Frame) {
  const f = clampFrame(src, frame);
  const turned = f.turns % 2 !== 0;
  const w = turned ? src.height : src.width;
  const h = turned ? src.width : src.height;
  const A = frameAspect(src, f);
  const [cwf] = cropSize(src, f);
  const cw = cwf * w;
  const long = Math.min(MAX_CROP, Math.max(480, Math.max(cw, cw / A)));
  const W = Math.round(A >= 1 ? long : long * A);
  const H = Math.round(W / A);
  if (out.width !== W || out.height !== H) {
    out.width = W;
    out.height = H;
  }
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const k = W / cw;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(W / 2, H / 2);
  ctx.scale(k * (f.flip ? -1 : 1), k);
  ctx.translate((f.flip ? -1 : 1) * (0.5 - f.x) * w, (0.5 - f.y) * h);
  ctx.rotate((f.turns * Math.PI) / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return A;
}

/**
 * A quick guess at where the subject is: warm skin-like colour and contrast, leaning
 * towards the upper middle. It only steers detail and the spotlight, and can be dragged.
 */
export function guessFocus(c: HTMLCanvasElement): [number, number] {
  const n = 48;
  const s = document.createElement('canvas');
  s.width = s.height = n;
  const ctx = s.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(c, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
      const warm = r > 60 && r > g && g > b * 0.75 && r - b > 18 && r - b < 150 ? 1 : 0.06;
      const u = x / n - 0.5;
      const v = y / n - 0.42;
      const w = warm * Math.exp(-(u * u * 7 + v * v * 6));
      sx += x * w;
      sy += y * w;
      sw += w;
    }
  }
  return [(sx / sw + 0.5) / n, (sy / sw + 0.5) / n];
}
