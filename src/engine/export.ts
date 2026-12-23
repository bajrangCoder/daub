import type { Settings } from '../state/settings';
import { useStore } from '../state/store';
import { Compositor, growTime, type View } from './compositor';
import { createGfx, type Backend } from './gfx';
import { isTouch, studio } from './studio';

async function stage(w: number, h: number) {
  const scene = studio.scene;
  const backend = useStore.getState().backend as Backend | null;
  if (!scene || !scene.count) throw new Error('There is nothing to save yet.');
  const canvas = document.createElement('canvas');
  const gfx = await createGfx(canvas, backend ?? undefined);
  const comp = new Compositor(gfx);
  try {
    if (Math.max(w, h) > gfx.maxSize) throw new Error('That size is too big for this device. Pick a smaller one.');
    comp.resize(w, h);
    gfx.setPhoto(studio.crop);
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

export interface VideoOptions {
  shape: 'reel' | 'art';
  caption: string;
  onProgress: (p: number) => void;
  signal: AbortSignal;
}

const even = (n: number) => Math.round(n / 2) * 2;

/** The painting process as a film: rendered frame by frame, so it never stutters. */
export async function renderVideo(o: VideoOptions): Promise<Blob> {
  const look = { ...useStore.getState().settings, clear: false };
  const A = studio.scene?.aspect ?? 1;
  const [w, h] =
    o.shape === 'reel' ? [1080, 1920]
    : A >= 1 ? [1080, even(1080 / A)]
    : [even(Math.max(1080 * A, 720)), even(Math.max(1080 * A, 720) / A)];
  const { canvas, comp, scene } = await stage(w, h);
  try {
    const film = document.createElement('canvas');
    film.width = w;
    film.height = h;
    const ctx = film.getContext('2d', { alpha: false })!;
    const captionRoom = o.caption && o.shape === 'reel' ? 150 : 0;
    const s = Math.min((h - captionRoom * 2) / 1, w / A);
    const view: View = { s, ox: Math.round((w - s * A) / 2), oy: Math.round((h - s) / 2) };
    const fps = 30;
    const total = scene.duration + growTime(look) + 1.6;
    const frames = Math.ceil(total * fps);
    const light = parseInt(look.bg.slice(1, 3), 16) > 128;
    await document.fonts.load('400 60px "Bagel Fat One"').catch(() => []);

    const paint = (i: number) => {
      ctx.fillStyle = look.bg;
      ctx.fillRect(0, 0, w, h);
      comp.draw(look, view, i / fps);
      ctx.drawImage(canvas, 0, 0);
      if (o.caption) {
        let size = Math.round(w * 0.062);
        ctx.font = `400 ${size}px "Bagel Fat One", sans-serif`;
        size = Math.floor(size * Math.min(1, (w * 0.86) / ctx.measureText(o.caption).width));
        ctx.font = `400 ${size}px "Bagel Fat One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = size * 0.3;
        ctx.strokeStyle = look.bg;
        ctx.fillStyle = light ? '#1a1a22' : '#ffe08a';
        // Reel apps cover the very top, so the caption sits a little lower.
        const y = o.shape === 'reel' ? Math.max(h * 0.12, view.oy - size * 0.9) : size * 1.7;
        ctx.strokeText(o.caption, w / 2, y);
        ctx.fillText(o.caption, w / 2, y);
      }
    };

    const mb = await import('mediabunny');
    const codec = 'VideoEncoder' in window
      ? await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h })
      : null;
    if (!codec) return await recordLive(film, paint, frames, fps, o);

    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const src = new mb.CanvasSource(film, { codec, bitrate: 14_000_000 });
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

export function fileName(blob: Blob) {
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
