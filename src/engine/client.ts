import type { Atlas, BrushId, GenParams, GenResult, WorkerRequest, WorkerResponse } from './types';

type Body = WorkerRequest extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;

/** Promise wrapper around one generator worker. */
export class GenClient {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private next = 1;
  private waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      if (!w) return;
      if (e.data.ok) w.ok(e.data.result);
      else w.no(new Error(e.data.error));
    };
    this.worker.onerror = (e) => {
      for (const w of this.waiting.values()) w.no(new Error(e.message || 'The art worker stopped'));
      this.waiting.clear();
    };
  }

  private call<T>(body: Body, transfer: Transferable[] = []): Promise<T> {
    const id = this.next++;
    return new Promise<T>((ok, no) => {
      this.waiting.set(id, { ok: ok as (v: unknown) => void, no });
      this.worker.postMessage({ ...body, id }, transfer);
    });
  }

  /** `mask` is an image of the same size, white where the person is. */
  photo(img: ImageData, mask: ImageData | null) {
    const pixels = img.data.buffer as ArrayBuffer;
    const m = mask ? (mask.data.buffer as ArrayBuffer) : null;
    return this.call<null>({ type: 'photo', width: img.width, height: img.height, pixels, mask: m }, m ? [pixels, m] : [pixels]);
  }
  /** Snaps a soft mask to the edges in the photo. */
  refine(img: ImageData, mask: ImageData) {
    const pixels = img.data.buffer as ArrayBuffer;
    const m = mask.data.buffer as ArrayBuffer;
    return this.call<ArrayBuffer>({ type: 'refine', width: img.width, height: img.height, pixels, mask: m }, [pixels, m]);
  }
  generate(params: GenParams) {
    return this.call<GenResult>({ type: 'gen', params });
  }
  brush(brush: BrushId) {
    return this.call<Atlas>({ type: 'brush', brush });
  }
  text(key: string, width: number, height: number, layers: ArrayBuffer[]) {
    return this.call<Atlas>({ type: 'text', key, width, height, layers }, layers);
  }
  dispose() {
    this.worker.terminate();
  }
}
