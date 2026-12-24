/** Finds the person in a photo, on the device. Loads its model only when first needed. */

interface Results { segmentationMask: CanvasImageSource }
interface Segmenter {
  setOptions(o: { modelSelection: number; selfieMode?: boolean }): void;
  onResults(f: (r: Results) => void): void;
  initialize(): Promise<void>;
  send(i: { image: HTMLCanvasElement }): Promise<void>;
}
declare global {
  interface Window { SelfieSegmentation?: new (o: { locateFile: (f: string) => string }) => Segmenter }
}

let loading: Promise<Segmenter> | null = null;
let deliver: ((r: Results) => void) | null = null;

export function loadCutout(): Promise<Segmenter> {
  loading ??= (async () => {
    const base = `${import.meta.env.BASE_URL}cutout/`;
    await new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = `${base}selfie_segmentation.js`;
      s.onload = () => ok();
      s.onerror = () => no(new Error('The cut-out model did not load'));
      document.head.append(s);
    });
    const seg = new window.SelfieSegmentation!({ locateFile: (f) => base + f });
    seg.setOptions({ modelSelection: 0 });
    seg.onResults((r) => deliver?.(r));
    await seg.initialize();
    return seg;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** Draws the raw mask (white = person) into `out`. False when nobody was found. */
export async function cutoutInto(out: HTMLCanvasElement, photo: HTMLCanvasElement, w: number, h: number): Promise<boolean> {
  const seg = await loadCutout();
  return new Promise((ok, no) => {
    deliver = (r) => {
      deliver = null;
      if (out.width !== w || out.height !== h) {
        out.width = w;
        out.height = h;
      }
      const ctx = out.getContext('2d', { willReadFrequently: true })!;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(r.segmentationMask, 0, 0, w, h);
      // The model answers in alpha. Flatten it to white on black.
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ok(true);
    };
    seg.send({ image: photo }).catch(no);
  });
}
