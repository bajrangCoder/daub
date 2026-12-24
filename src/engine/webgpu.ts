import { UNIFORM_BYTES, type Gfx, type Pass } from './gfx';
import { WGSL } from './shaders';
import { STRIDE, type Atlas } from './types';

let devicePromise: Promise<GPUDevice | null> | null = null;

/** One device for the whole app; the export and thumbnail canvases share it. */
export function getDevice(): Promise<GPUDevice | null> {
  devicePromise ??= (async () => {
    try {
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return null;
      const want = adapter.limits.maxTextureDimension2D;
      const device = await adapter.requestDevice({
        requiredLimits: { maxTextureDimension2D: Math.min(want, 8192) },
      });
      void device.lost.then(() => (devicePromise = null));
      return device;
    } catch {
      return null;
    }
  })();
  return devicePromise;
}

interface Shared {
  format: GPUTextureFormat;
  main: GPUBindGroupLayout;
  tex: GPUBindGroupLayout;
  instance: GPURenderPipeline;
  backdrop: GPURenderPipeline;
  blit: GPURenderPipeline;
  sampler: GPUSampler;
}
const cache = new WeakMap<GPUDevice, Shared>();

function shared(device: GPUDevice): Shared {
  const hit = cache.get(device);
  if (hit) return hit;
  const format = navigator.gpu.getPreferredCanvasFormat();
  const module = device.createShaderModule({ code: WGSL });
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const main = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: {} },
      { binding: 1, visibility: both, sampler: {} },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
      { binding: 3, visibility: both, texture: {} },
      { binding: 4, visibility: both, texture: {} },
    ],
  });
  const tex = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }],
  });
  const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const make = (vs: string, fs: string, layouts: GPUBindGroupLayout[], blend: boolean, buffers: GPUVertexBufferLayout[] = []) =>
    device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
      vertex: { module, entryPoint: vs, buffers },
      fragment: {
        module,
        entryPoint: fs,
        targets: [{ format, blend: blend ? { color: over, alpha: over } : undefined }],
      },
      primitive: { topology: buffers.length ? 'triangle-strip' : 'triangle-list' },
    });
  const s: Shared = {
    format, main, tex,
    instance: make('vsInstance', 'fsInstance', [main], true, [{
      arrayStride: STRIDE,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' },
        { shaderLocation: 1, offset: 8, format: 'float32x2' },
        { shaderLocation: 2, offset: 16, format: 'float32' },
        { shaderLocation: 3, offset: 20, format: 'snorm16x2' },
        { shaderLocation: 4, offset: 24, format: 'unorm8x4' },
        { shaderLocation: 5, offset: 28, format: 'unorm8x4' },
      ],
    }, {
      // The same strokes in the picture they are leaving.
      arrayStride: STRIDE,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 6, offset: 0, format: 'float32x2' },
        { shaderLocation: 7, offset: 8, format: 'float32x2' },
        { shaderLocation: 8, offset: 20, format: 'snorm16x2' },
        { shaderLocation: 9, offset: 24, format: 'unorm8x4' },
        { shaderLocation: 10, offset: 28, format: 'unorm8x4' },
      ],
    }]),
    backdrop: make('vsFull', 'fsBackdrop', [main], false),
    blit: make('vsFull', 'fsBlit', [main, tex], false),
    sampler: device.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4,
    }),
  };
  cache.set(device, s);
  return s;
}

export class WebGPUGfx implements Gfx {
  readonly backend = 'webgpu' as const;
  readonly maxSize: number;
  onLost: (() => void) | null = null;
  private s: Shared;
  private ctx: GPUCanvasContext;
  private ubo: GPUBuffer;
  private vbo: GPUBuffer | null = null;
  private origin: GPUBuffer | null = null;
  private atlas: GPUTexture;
  private photo: GPUTexture;
  private mask: GPUTexture;
  hasMask = false;
  private layer: GPUTexture | null = null;
  private layerBind: GPUBindGroup | null = null;
  private bind: GPUBindGroup | null = null;
  private dead = false;

  constructor(private canvas: HTMLCanvasElement, private device: GPUDevice) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas');
    this.ctx = ctx;
    this.s = shared(device);
    this.maxSize = device.limits.maxTextureDimension2D;
    ctx.configure({ device, format: this.s.format, alphaMode: 'premultiplied' });
    this.ubo = device.createBuffer({ size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.atlas = this.texture(1, 1, 1, 1);
    this.photo = this.texture(1, 1, 1, 1);
    this.mask = this.texture(1, 1, 1, 1);
    void device.lost.then(() => !this.dead && this.onLost?.());
  }

  private texture(w: number, h: number, layers: number, levels: number) {
    return this.device.createTexture({
      size: [w, h, layers],
      mipLevelCount: levels,
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  resize(w: number, h: number) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.layer?.destroy();
    this.layer = null;
  }

  setInstances(data: ArrayBuffer, capacity = 0) {
    const size = Math.max(data.byteLength, capacity * STRIDE, STRIDE);
    if (!this.vbo || this.vbo.size < size || this.vbo.size > size * 4) {
      this.vbo?.destroy();
      this.vbo = this.device.createBuffer({ size, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    this.device.queue.writeBuffer(this.vbo, 0, data);
  }

  setOrigin(data: ArrayBuffer | null) {
    this.origin?.destroy();
    this.origin = null;
    if (!data) return;
    this.origin = this.device.createBuffer({ size: Math.max(STRIDE, data.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.origin, 0, data);
  }

  patchInstances(first: number, data: Uint32Array<ArrayBuffer>) {
    if (this.vbo) this.device.queue.writeBuffer(this.vbo, first * STRIDE, data);
  }

  setAtlas(a: Atlas) {
    this.atlas.destroy();
    this.atlas = this.texture(a.width, a.height, a.layers, a.mips.length);
    a.mips.forEach((data, mipLevel) => {
      const w = Math.max(1, a.width >> mipLevel);
      const h = Math.max(1, a.height >> mipLevel);
      this.device.queue.writeTexture(
        { texture: this.atlas, mipLevel }, data,
        { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, a.layers],
      );
    });
    this.bind = null;
  }

  private upload(old: GPUTexture, c: HTMLCanvasElement) {
    let t = old;
    if (t.width !== c.width || t.height !== c.height) {
      t.destroy();
      t = this.texture(c.width, c.height, 1, 1);
      this.bind = null;
    }
    this.device.queue.copyExternalImageToTexture({ source: c }, { texture: t }, [c.width, c.height]);
    return t;
  }

  setPhoto(c: HTMLCanvasElement, mask: HTMLCanvasElement | null) {
    this.photo = this.upload(this.photo, c);
    if (mask) this.mask = this.upload(this.mask, mask);
    this.hasMask = !!mask;
  }

  pass(p: Pass, uniforms: Float32Array<ArrayBuffer>) {
    const { device, s } = this;
    if (!this.layer && (p.target === 'layer' || p.blit)) {
      this.layer = device.createTexture({
        size: [this.canvas.width, this.canvas.height],
        format: s.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.layerBind = device.createBindGroup({
        layout: s.tex, entries: [{ binding: 0, resource: this.layer.createView() }],
      });
    }
    this.bind ??= device.createBindGroup({
      layout: s.main,
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: s.sampler },
        { binding: 2, resource: this.atlas.createView({ dimension: '2d-array' }) },
        { binding: 3, resource: this.photo.createView() },
        { binding: 4, resource: this.mask.createView() },
      ],
    });
    device.queue.writeBuffer(this.ubo, 0, uniforms);
    const enc = device.createCommandEncoder();
    const view = p.target === 'layer' ? this.layer!.createView() : this.ctx.getCurrentTexture().createView();
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view, loadOp: p.clear ? 'clear' : 'load', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
    });
    rp.setBindGroup(0, this.bind);
    if (p.blit) {
      rp.setPipeline(s.blit);
      rp.setBindGroup(1, this.layerBind!);
      rp.draw(3);
    }
    const [x, y, w, h] = p.scissor;
    if (w > 0 && h > 0) {
      rp.setScissorRect(x, y, w, h);
      if (p.backdrop) {
        rp.setPipeline(s.backdrop);
        rp.draw(3);
      }
      if (p.count > 0 && this.vbo) {
        rp.setPipeline(s.instance);
        rp.setVertexBuffer(0, this.vbo);
        rp.setVertexBuffer(1, this.origin ?? this.vbo);
        rp.draw(4, p.count, 0, p.first);
      }
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  }

  destroy() {
    this.dead = true;
    this.ctx.unconfigure();
    for (const r of [this.ubo, this.vbo, this.origin, this.atlas, this.photo, this.mask, this.layer]) r?.destroy();
  }
}
