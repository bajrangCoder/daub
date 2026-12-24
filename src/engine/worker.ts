import type { WorkerRequest, WorkerResponse } from './types';
import { brushAtlas, textAtlas } from './gen/atlas';
import { refineMask } from './gen/image';
import { generatePaint } from './gen/paint';
import { generateWords } from './gen/words';

let photo = { w: 1, h: 1, px: new Uint8ClampedArray(4), mask: null as Uint8ClampedArray | null };
const post = (r: WorkerResponse, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(r, transfer);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const m = e.data;
  try {
    switch (m.type) {
      case 'photo':
        photo = { w: m.width, h: m.height, px: new Uint8ClampedArray(m.pixels), mask: m.mask && new Uint8ClampedArray(m.mask) };
        return post({ id: m.id, ok: true, result: null });
      case 'refine': {
        const out = refineMask(new Uint8ClampedArray(m.pixels), new Uint8ClampedArray(m.mask), m.width, m.height);
        return post({ id: m.id, ok: true, result: out }, [out]);
      }
      case 'gen': {
        const r = m.params.mode === 'paint' ? generatePaint(photo, m.params) : generateWords(photo, m.params);
        return post({ id: m.id, ok: true, result: r }, [r.data]);
      }
      case 'brush': {
        const a = brushAtlas(m.brush);
        return post({ id: m.id, ok: true, result: a }, a.mips.map((x) => x.buffer));
      }
      case 'text': {
        const a = textAtlas(m.key, m.width, m.height, m.layers);
        return post({ id: m.id, ok: true, result: a }, a.mips.map((x) => x.buffer));
      }
    }
  } catch (err) {
    post({ id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
