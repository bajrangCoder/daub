import type { Atlas } from './types';
import { WebGL2Gfx } from './webgl';
import { WebGPUGfx, getDevice } from './webgpu';

export type Backend = 'webgpu' | 'webgl2';

/** 18 x vec4, see the U block in shaders.ts. */
export const UNIFORM_BYTES = 288;

export interface Pass {
  /** `layer` is the offscreen picture that finished strokes collect in. */
  target: 'layer' | 'screen';
  clear: boolean;
  backdrop: boolean;
  blit: boolean;
  first: number;
  count: number;
  /** Pixels, top-left origin. */
  scissor: [number, number, number, number];
}

export interface Gfx {
  readonly backend: Backend;
  readonly maxSize: number;
  resize(w: number, h: number): void;
  setInstances(data: ArrayBuffer, capacity?: number): void;
  /** Where the instances fly from, or null when nothing flies. */
  setOrigin(data: ArrayBuffer | null): void;
  patchInstances(first: number, data: Uint32Array<ArrayBuffer>): void;
  setAtlas(a: Atlas): void;
  /** `mask` is white where the person is; null means no cut-out. */
  setPhoto(c: HTMLCanvasElement, mask: HTMLCanvasElement | null): void;
  readonly hasMask: boolean;
  pass(p: Pass, uniforms: Float32Array<ArrayBuffer>): void;
  onLost: (() => void) | null;
  destroy(): void;
}

let forced: Backend | null =
  new URLSearchParams(location.search).get('renderer') === 'webgl' ? 'webgl2' : null;

/** After a GPU failure, stay on WebGL for the rest of the visit. */
export function preferWebGL() {
  forced = 'webgl2';
}

/** WebGPU when the browser and driver really deliver it, WebGL2 otherwise. */
export async function createGfx(canvas: HTMLCanvasElement, want?: Backend): Promise<Gfx> {
  const backend = want ?? forced;
  if (backend !== 'webgl2') {
    const device = await getDevice();
    if (device) {
      try {
        return new WebGPUGfx(canvas, device);
      } catch (e) {
        console.warn('WebGPU setup failed, using WebGL2', e);
      }
    }
  }
  return new WebGL2Gfx(canvas);
}
