import type { Settings } from '../state/settings';
import { useStore } from '../state/store';
import { Compositor, growTime, type View } from './compositor';
import { createGfx, type Backend } from './gfx';
import { A4, pdfOf, posterLayout, withDpi } from './poster';
import type { Film } from './film';
import { isTouch, studio } from './studio';
import { FONTS, isLight, lookById } from '../state/settings';

async function stage(w: number, h: number, film = false) {
  const scene = studio.scene;
  const backend = useStore.getState().backend as Backend | null;
  if (!scene || !scene.count) throw new Error('There is nothing to save yet.');
  const canvas = document.createElement('canvas');
  // On iPhones a WebGPU canvas read many times in a row keeps returning an old picture, which
  // turned films into about 6 a second. WebGL2 always hands over the frame just drawn.
  const gfx = await createGfx(canvas, film ? 'webgl2' : backend ?? undefined);
  const comp = new Compositor(gfx);
  try {
    if (Math.max(w, h) > gfx.maxSize) throw new Error('That size is too big for this device. Pick a smaller one.');
    comp.resize(w, h);
    gfx.setPhoto(studio.crop, useStore.getState().person ? studio.cropMask : null);
    comp.setScene(scene);
  } catch (e) {
    comp.destroy();
    throw e;
  }
  return { canvas, comp, scene };
}

export const MAX_EXPORT = isTouch ? 4096 : 8192;

export function stillSize(long: number, circle: boolean) {
  const A = studio.scene?.aspect ?? 1;
  if (circle) return { w: long, h: long };
  return A >= 1 ? { w: long, h: Math.round(long / A) } : { w: Math.round(long * A), h: long };
}

/** Circle crop follows the subject, the way profile pictures do. */
function circleView(side: number, look: Settings): View {
  const A = studio.scene!.aspect;
  const s = A >= 1 ? side : side / A;
  const w = s * A;
  const at = (f: number, size: number) => Math.min(0, Math.max(side - size, side / 2 - f * size));
  return { s, ox: at(look.focus[0], w), oy: at(look.focus[1], s) };
}

export async function renderStill(long: number, o: { circle: boolean; clear: boolean; type: 'png' | 'jpg' }): Promise<Blob> {
  const look = { ...useStore.getState().settings, clear: o.clear };
  const { w, h } = stillSize(long, o.circle);
  const { canvas, comp } = await stage(w, h);
  try {
    comp.drawFinal(look, o.circle ? circleView(w, look) : { s: h, ox: 0, oy: 0 });
    let out = canvas;
    if (o.circle) {
      out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d')!;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(canvas, 0, 0);
    }
    const png = o.type === 'png' || o.circle || o.clear;
    const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.95));
    if (!blob) throw new Error('The picture could not be made at this size. Try a smaller one.');
    return blob;
  } finally {
    comp.destroy();
  }
}

/** Lock screens are tall. Phones get their own screen's shape, everyone else a common one. */
export function wallpaperSize() {
  if (!isTouch) return { w: 1440, h: 3120 };
  const d = window.devicePixelRatio || 1;
  const [a, b] = [screen.width * d, screen.height * d].sort((x, y) => x - y);
  const k = Math.min(2, Math.max(1, 1080 / a));
  return { w: Math.round(a * k), h: Math.round(b * k) };
}

/** A phone wallpaper: the top stays calm for the clock, and the face sits below it. */
export async function renderWallpaper(): Promise<Blob> {
  const { settings, person } = useStore.getState();
  const look = { ...settings, clear: false };
  const { w, h } = wallpaperSize();
  const { canvas, comp, scene } = await stage(w, h);
  try {
    const A = scene.aspect;
    const clock = h * 0.31;
    const box = look.cut && person ? subjectBox(studio.cropMask) : null;
    const page = document.createElement('canvas');
    page.width = w;
    page.height = h;
    const ctx = page.getContext('2d', { alpha: false })!;
    ctx.fillStyle = look.bg;
    ctx.fillRect(0, 0, w, h);
    let view: View;
    if (box) {
      const s = Math.min((h - clock) / (box.y1 - box.y0), (w * 1.12) / ((box.x1 - box.x0) * A));
      const cut = box.y1 > 0.97; // a bust runs off the bottom edge, a whole figure stands above it
      view = { s, ox: w / 2 - ((box.x0 + box.x1) / 2) * A * s, oy: cut ? h - s * box.y1 + 2 : clock + (h - clock - (box.y0 + box.y1) * s) / 2 };
    } else {
      const s = Math.max(h - clock * 0.8, w / A);
      const x = w / 2 - look.focus[0] * A * s;
      view = { s, ox: Math.min(0, Math.max(w - A * s, x)), oy: h - s };
    }
    comp.drawFinal(look, view);
    ctx.drawImage(canvas, 0, 0);
    if (!box && view.oy > 0) {
      // A whole photo has a hard top edge, so it melts into the paper.
      const fade = ctx.createLinearGradient(0, view.oy - 1, 0, view.oy + h * 0.16);
      fade.addColorStop(0, look.bg);
      fade.addColorStop(1, `${look.bg}00`);
      ctx.fillStyle = fade;
      ctx.fillRect(0, view.oy - 1, w, h * 0.16 + 1);
    }
    const blob = await new Promise<Blob | null>((ok) => page.toBlob(ok, 'image/jpeg', 0.95));
    if (!blob) throw new Error('The wallpaper could not be made on this device.');
    return blob;
  } finally {
    comp.destroy();
  }
}

export const PAPERS = {
  a4: { label: 'A4', mm: [210, 297] },
  a3: { label: 'A3', mm: [297, 420] },
  photo: { label: '8 × 10 in', mm: [203.2, 254] },
} as const;
export type PaperId = keyof typeof PAPERS;

/** A sheet ready for a printer. `preview` is always a picture; `file` is what gets saved. */
export async function renderPrint(paper: PaperId, type: 'pdf' | 'jpg'): Promise<{ file: Blob; preview: Blob }> {
  const { settings, card, lookId } = useStore.getState();
  const look = { ...settings, clear: false };
  const { mm } = PAPERS[paper];
  // Phones can't hold a canvas much bigger than this. It still prints sharply at arm's length.
  const dpi = Math.min(300, Math.floor(MAX_EXPORT / (mm[1] / 25.4)));
  const w = Math.round((mm[0] / 25.4) * dpi);
  const h = Math.round((mm[1] / 25.4) * dpi);
  const gift = lookById(lookId).gift;
  const title = gift ? card.title.trim() : '';
  const line = gift ? card.line.trim() : '';
  const l = posterLayout(studio.scene?.aspect ?? 1, title, line, paper === 'photo' ? 1.25 : A4);
  const { canvas, comp } = await stage(w, h);
  try {
    const css = FONTS[look.font].css;
    await document.fonts.load(css, title).catch(() => []);
    comp.drawFinal(look, { s: l.art.s * w, ox: l.art.x * w, oy: l.art.y * w });
    const page = document.createElement('canvas');
    page.width = w;
    page.height = h;
    const ctx = page.getContext('2d', { alpha: false })!;
    ctx.fillStyle = look.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = cardInk(look);
    if (title) {
      ctx.font = `${css.replace('100px', `${l.title.size * w}px`)}, "Hanken Grotesk Variable", sans-serif`;
      ctx.fillText(title, w / 2, l.title.y * w, w * 0.86);
    }
    if (line) {
      ctx.font = `500 ${l.line.size * w}px "Hanken Grotesk Variable", sans-serif`;
      ctx.globalAlpha = 0.75;
      ctx.fillText(line, w / 2, l.line.y * w, w * 0.86);
    }
    const jpg = await new Promise<Blob | null>((ok) => page.toBlob(ok, 'image/jpeg', 0.94));
    if (!jpg) throw new Error('This page is too big for this device. Try A4.');
    const preview = await withDpi(jpg, dpi);
    return { preview, file: type === 'pdf' ? await pdfOf(jpg, [w, h], [...mm]) : preview };
  } finally {
    comp.destroy();
  }
}

/** Colour of the name and date: the ink itself on paper, the lightest tone on dark. */
export const cardInk = (s: Settings) => (isLight(s.bg) ? (s.ink === 'photo' ? '#2a1c18' : s.c1) : s.ink === 'map' ? s.c3 : '#f6f1ea');

interface VideoOptions {
  shape: 'reel' | 'art';
  caption: string;
  /** Beats of the music, for a film of several photos to follow. */
  beats?: number[];
  onProgress: (p: number) => void;
  signal: AbortSignal;
}

/** Where the person is, as fractions of the picture. */
function subjectBox(mask: HTMLCanvasElement) {
  const n = 96;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(mask, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let [x0, y0, x1, y1] = [n, n, 0, 0];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (d[(y * n + x) * 4] > 128) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
  return x1 ? { x0: x0 / n, y0: y0 / n, x1: x1 / n, y1: y1 / n } : null;
}

/** How long the finished video is. */
export function filmSeconds(film = useStore.getState().film ? studio.film : null) {
  return film?.total ?? (studio.scene?.duration ?? 0) + growTime(useStore.getState().settings) + 2.2;
}

const even = (n: number) => Math.round(n / 2) * 2;

/** The painting process as a film: rendered frame by frame, so it never stutters. */
export async function renderVideo(o: VideoOptions): Promise<Blob> {
  const look = { ...useStore.getState().settings, clear: false };
  const film: Film | null = useStore.getState().film && studio.film ? studio.film.copy(look, useStore.getState().pace, o.beats) : null;
  const A = film?.reels[0].scene.aspect ?? studio.scene?.aspect ?? 1;
  const [w, h] =
    o.shape === 'reel' ? [1080, 1920]
    : A >= 1 ? [1080, even(1080 / A)]
    : [even(Math.max(1080 * A, 720)), even(Math.max(1080 * A, 720) / A)];
  const { canvas, comp, scene } = await stage(w, h, true);
  try {
    const page = document.createElement('canvas');
    page.width = w;
    page.height = h;
    const ctx = page.getContext('2d', { alpha: false })!;
    const captionRoom = o.caption && o.shape === 'reel' ? 150 : 0;
    const person = useStore.getState().person;
    const place = (A: number, mask: HTMLCanvasElement | null): { view: View; top: number } => {
      const box = o.shape === 'reel' && look.cut && mask ? subjectBox(mask) : null;
      let s = Math.min(h - captionRoom * 2, w / A);
      let ox = (w - s * A) / 2;
      let oy = (h - s) / 2;
      if (box) {
        // A cut-out person fills the frame by their own width, standing on its bottom edge.
        s = Math.min((h * (o.caption ? 0.8 : 0.86)) / (1 - box.y0), (w * 1.04) / ((box.x1 - box.x0) * A), (w / A) * 1.6);
        ox = w / 2 - ((box.x0 + box.x1) / 2) * A * s;
        oy = box.y1 > 0.97 ? h - s + 4 : h / 2 - ((box.y0 + box.y1) / 2) * s;
      }
      return { view: { s, ox, oy }, top: oy + (box?.y0 ?? 0) * s };
    };
    const places = film ? film.reels.map((r) => place(r.scene.aspect, r.mask)) : [place(A, person ? studio.cropMask : null)];
    const top = Math.min(...places.map((p) => p.top));
    const fps = 30;
    const total = filmSeconds(film);
    const frames = Math.ceil(total * fps);
    const light = parseInt(look.bg.slice(1, 3), 16) > 128;
    await document.fonts.load('400 60px "Caveat Brush"').catch(() => []);

    const paint = (i: number) => {
      ctx.fillStyle = look.bg;
      ctx.fillRect(0, 0, w, h);
      // Once the picture is finished, lean in very slightly so the ending never freezes.
      const t = i / fps;
      const p = film ? film.ending(t) : Math.max(0, (t - scene.duration) / (total - scene.duration));
      const k = 1 + 0.035 * p * p * (3 - 2 * p);
      const lean = (v: View, A: number, focus: [number, number]): View => {
        if (k === 1) return v;
        const fx = v.ox + focus[0] * A * v.s;
        const fy = v.oy + focus[1] * v.s;
        return { s: v.s * k, ox: fx + (v.ox - fx) * k, oy: fy + (v.oy - fy) * k };
      };
      if (film) film.draw(comp, look, (n) => lean(places[n].view, film.reels[n].scene.aspect, film.reels[n].focus), t);
      else comp.draw(look, lean(places[0].view, A, look.focus), t);
      ctx.drawImage(canvas, 0, 0);
      if (o.caption) {
        let size = Math.round(w * 0.085);
        ctx.font = `400 ${size}px "Caveat Brush", cursive`;
        size = Math.floor(size * Math.min(1, (w * 0.86) / ctx.measureText(o.caption).width));
        ctx.font = `400 ${size}px "Caveat Brush", cursive`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = size * 0.3;
        ctx.strokeStyle = look.bg;
        ctx.fillStyle = light ? '#1f1815' : '#f6f1ea';
        // Reel apps cover the very top, so the caption sits a little lower.
        const y = o.shape === 'reel' ? Math.max(h * 0.12, top - size * 0.8) : size * 1.7;
        ctx.strokeText(o.caption, w / 2, y);
        ctx.fillText(o.caption, w / 2, y);
      }
    };

    const mb = await import('mediabunny');
    const codec = 'VideoEncoder' in window
      ? await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h })
      : null;
    if (!codec) return await recordLive(page, paint, frames, fps, o);

    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const src = new mb.CanvasSource(page, { codec, bitrate: total > 20 ? 10_000_000 : 14_000_000 });
    output.addVideoTrack(src, { frameRate: fps });
    await output.start();
    for (let i = 0; i < frames; i++) {
      if (o.signal.aborted) {
        await output.cancel();
        throw new DOMException('Cancelled', 'AbortError');
      }
      paint(i);
      await src.add(i / fps, 1 / fps);
      if (i % 5 === 0) {
        o.onProgress(i / frames);
        await new Promise((r) => setTimeout(r));
      }
    }
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } finally {
    comp.destroy();
  }
}

/** For browsers without WebCodecs: film the canvas in real time. */
async function recordLive(film: HTMLCanvasElement, paint: (i: number) => void, frames: number, fps: number, o: VideoOptions) {
  if (!('MediaRecorder' in window)) throw new Error("This browser can't make videos. Try Chrome or Safari.");
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(film.captureStream(fps), { mimeType: type, videoBitsPerSecond: 14_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  paint(0);
  rec.start();
  const t0 = performance.now();
  for (let i = 0; i < frames; ) {
    await new Promise(requestAnimationFrame);
    if (o.signal.aborted) {
      rec.stop();
      throw new DOMException('Cancelled', 'AbortError');
    }
    i = Math.max(i + 1, Math.floor(((performance.now() - t0) / 1000) * fps));
    paint(Math.min(frames, i));
    o.onProgress(Math.min(1, i / frames));
  }
  rec.stop();
  await done;
  return new Blob(parts, { type: rec.mimeType.split(';')[0] });
}

function fileName(blob: Blob) {
  const ext = blob.type.split('/')[1].replace('jpeg', 'jpg');
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `daub-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

export function download(blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export function canShare(blob: Blob) {
  const file = new File([blob], fileName(blob), { type: blob.type });
  return !!navigator.canShare?.({ files: [file] });
}
export async function share(blob: Blob) {
  await navigator.share({ files: [new File([blob], fileName(blob), { type: blob.type })] });
}
