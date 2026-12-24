import { UNIFORM_BYTES, type Gfx, type Pass } from './gfx';
import { GLSL_BACKDROP_FS, GLSL_BLIT_FS, GLSL_FULL_VS, GLSL_INSTANCE_FS, GLSL_INSTANCE_VS } from './shaders';
import { STRIDE, type Atlas } from './types';

export class WebGL2Gfx implements Gfx {
  readonly backend = 'webgl2' as const;
  readonly maxSize: number;
  onLost: (() => void) | null = null;
  private gl: WebGL2RenderingContext;
  private instance: WebGLProgram;
  private backdrop: WebGLProgram;
  private blit: WebGLProgram;
  private ubo: WebGLBuffer;
  private vbo: WebGLBuffer;
  private vboSize = 0;
  private origin: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject;
  private empty: WebGLVertexArrayObject;
  private atlas: WebGLTexture | null = null;
  private photo: WebGLTexture;
  private mask: WebGLTexture;
  hasMask = false;
  private layer: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null;
  private dead = false;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      antialias: false, depth: false, premultipliedAlpha: true,
      preserveDrawingBuffer: true, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('This browser has no WebGPU or WebGL2 graphics.');
    this.gl = gl;
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 8192);
    this.instance = this.program(GLSL_INSTANCE_VS, GLSL_INSTANCE_FS);
    this.backdrop = this.program(GLSL_FULL_VS, GLSL_BACKDROP_FS);
    this.blit = this.program(GLSL_FULL_VS, GLSL_BLIT_FS);
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, UNIFORM_BYTES, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    this.vbo = gl.createBuffer();
    this.vao = gl.createVertexArray();
    this.empty = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    for (let i = 0; i < 11; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    this.photo = this.plainTexture();
    this.mask = this.plainTexture();
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    canvas.addEventListener('webglcontextlost', this.lost);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    if (!this.dead) this.onLost?.();
  };

  private program(vs: string, fs: string) {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`Shader link: ${gl.getProgramInfoLog(p)}`);
    const block = gl.getUniformBlockIndex(p, 'U');
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'photo'), 0);
    gl.uniform1i(gl.getUniformLocation(p, 'atlas'), 1);
    gl.uniform1i(gl.getUniformLocation(p, 'layerTex'), 2);
    gl.uniform1i(gl.getUniformLocation(p, 'mask'), 3);
    return p;
  }

  private plainTexture() {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return t;
  }

  resize(w: number, h: number) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    // Browsers may quietly hand back a smaller buffer when memory is short.
    if (this.gl.drawingBufferWidth !== w || this.gl.drawingBufferHeight !== h)
      throw new Error('That size is too big for this device.');
    this.dropLayer();
  }

  private dropLayer() {
    if (!this.layer) return;
    this.gl.deleteFramebuffer(this.layer.fbo);
    this.gl.deleteTexture(this.layer.tex);
    this.layer = null;
  }

  setInstances(data: ArrayBuffer, capacity = 0) {
    const { gl } = this;
    const size = Math.max(data.byteLength, capacity * STRIDE, STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (this.vboSize < size || this.vboSize > size * 4) {
      gl.bufferData(gl.ARRAY_BUFFER, size, gl.DYNAMIC_DRAW);
      this.vboSize = size;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  }

  setOrigin(data: ArrayBuffer | null) {
    const { gl } = this;
    if (this.origin) gl.deleteBuffer(this.origin);
    this.origin = null;
    if (!data) return;
    this.origin = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.origin);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  patchInstances(first: number, data: Uint32Array<ArrayBuffer>) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, first * STRIDE, data);
  }

  setAtlas(a: Atlas) {
    const { gl } = this;
    if (this.atlas) gl.deleteTexture(this.atlas);
    this.atlas = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, a.mips.length, gl.RGBA8, a.width, a.height, a.layers);
    a.mips.forEach((data, l) =>
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY, l, 0, 0, 0,
        Math.max(1, a.width >> l), Math.max(1, a.height >> l), a.layers,
        gl.RGBA, gl.UNSIGNED_BYTE, data,
      ),
    );
    const T = gl.TEXTURE_2D_ARRAY;
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ani = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ani) gl.texParameterf(T, ani.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  setPhoto(c: HTMLCanvasElement, mask: HTMLCanvasElement | null) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    if (mask) {
      gl.bindTexture(gl.TEXTURE_2D, this.mask);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    }
    this.hasMask = !!mask;
  }

  private ensureLayer() {
    if (this.layer) return;
    const { gl, canvas } = this;
    gl.activeTexture(gl.TEXTURE2);
    const tex = this.plainTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    this.layer = { tex, fbo };
  }

  pass(p: Pass, uniforms: Float32Array<ArrayBuffer>) {
    const { gl, canvas } = this;
    if (p.target === 'layer' || p.blit) this.ensureLayer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, uniforms);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.target === 'layer' ? this.layer!.fbo : null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    // Never leave the layer bound for reading while drawing into it.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, p.blit ? this.layer!.tex : null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
    if (p.clear) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    if (p.blit) {
      gl.bindVertexArray(this.empty);
      gl.useProgram(this.blit);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const [x, y, w, h] = p.scissor;
    if (w <= 0 || h <= 0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, canvas.height - y - h, w, h);
    if (p.backdrop) {
      gl.bindVertexArray(this.empty);
      gl.useProgram(this.backdrop);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (p.count > 0 && this.vboSize) {
      gl.enable(gl.BLEND);
      gl.useProgram(this.instance);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      // WebGL2 has no first-instance argument, so shift the attributes instead.
      const o = p.first * STRIDE;
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, o);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE, o + 8);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, STRIDE, o + 16);
      gl.vertexAttribPointer(3, 2, gl.SHORT, true, STRIDE, o + 20);
      gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, STRIDE, o + 24);
      gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, STRIDE, o + 28);
      // The same strokes in the picture they are leaving.
      gl.bindBuffer(gl.ARRAY_BUFFER, this.origin ?? this.vbo);
      gl.vertexAttribPointer(6, 2, gl.FLOAT, false, STRIDE, o);
      gl.vertexAttribPointer(7, 2, gl.FLOAT, false, STRIDE, o + 8);
      gl.vertexAttribPointer(8, 2, gl.SHORT, true, STRIDE, o + 20);
      gl.vertexAttribPointer(9, 4, gl.UNSIGNED_BYTE, true, STRIDE, o + 24);
      gl.vertexAttribPointer(10, 4, gl.UNSIGNED_BYTE, true, STRIDE, o + 28);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.count);
    }
  }

  destroy() {
    this.dead = true;
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
