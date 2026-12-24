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
export function cropInto(out: HTMLCanvasElement, src: HTMLCanvasElement, frame: Frame, size?: [number, number]) {
  const f = clampFrame(src, frame);
  const turned = f.turns % 2 !== 0;
  const w = turned ? src.height : src.width;
  const h = turned ? src.width : src.height;
  const A = frameAspect(src, f);
  const [cwf] = cropSize(src, f);
  const cw = cwf * w;
  const long = Math.min(MAX_CROP, Math.max(480, Math.max(cw, cw / A)));
  const W = size?.[0] ?? Math.round(A >= 1 ? long : long * A);
  const H = size?.[1] ?? Math.round(W / A);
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
export function guessFocus(c: HTMLCanvasElement, mask: HTMLCanvasElement | null): [number, number] {
  const n = 48;
  const s = document.createElement('canvas');
  s.width = s.height = n;
  const ctx = s.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(c, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let m: Uint8ClampedArray | null = null;
  let top = 0;
  if (mask) {
    ctx.drawImage(mask, 0, 0, n, n);
    m = ctx.getImageData(0, 0, n, n).data;
    // The head is the highest part of the person.
    const row = (y: number) => {
      let c = 0;
      for (let x = 0; x < n; x++) if (m![(y * n + x) * 4] > 128) c++;
      return c;
    };
    while (top < n - 1 && row(top) < 3) top++;
  }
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
      const w = m
        ? (m[i] / 255) * warm * Math.exp(-(((y - top) / n - 0.16) ** 2) * 55)
        : warm * Math.exp(-(u * u * 7 + v * v * 6));
      sx += x * w;
      sy += y * w;
      sw += w;
    }
  }
  return [(sx / sw + 0.5) / n, (sy / sw + 0.5) / n];
}

/**
 * Evens out the light on the person: dark photos open up and flat ones gain depth, so the
 * looks start from a good exposure. Works on luminance and keeps the colours.
 */
export function balance(c: HTMLCanvasElement, mask: HTMLCanvasElement | null) {
  const n = 160;
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sc = small.getContext('2d', { willReadFrequently: true })!;
  sc.drawImage(c, 0, 0, n, n);
  const d = sc.getImageData(0, 0, n, n).data;
  let m: Uint8ClampedArray | null = null;
  if (mask) {
    sc.drawImage(mask, 0, 0, n, n);
    m = sc.getImageData(0, 0, n, n).data;
  }
  const lum: number[] = [];
  for (let i = 0; i < d.length; i += 4) if (!m || m[i] > 200) lum.push((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255);
  if (lum.length < 200) return;
  lum.sort((a, b) => a - b);
  const at = (q: number) => lum[Math.floor(q * (lum.length - 1))];
  const lo = Math.min(0.06, at(0.02));
  const hi = Math.max(0.75, at(0.985));
  const mid = Math.min(0.9, Math.max(0.02, (at(0.5) - lo) / (hi - lo)));
  const gamma = Math.min(1.15, Math.max(0.8, Math.log(0.3) / Math.log(mid)));
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = Math.min(1.1, Math.max(0, (i / 255 - lo) / (hi - lo)));
    curve[i] = i ? (Math.pow(t, gamma) * 0.97 * 255) / i : 1;
  }
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const p = img.data;
  for (let i = 0; i < p.length; i += 4) {
    const k = curve[(p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) | 0];
    p[i] *= k;
    p[i + 1] *= k;
    p[i + 2] *= k;
  }
  ctx.putImageData(img, 0, 0);
}
