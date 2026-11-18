/**
 * TEST-ONLY fakes: a recording WebGL2 context, a canvas, and a 2D context. They let the backends
 * run (and be measured) in Node. Pixel output of the real GPU path is covered by the Playwright
 * golden tests in `e2e/`.
 */
import type { Backend, BackendOptions } from "./backend";
import { Canvas2DBackend, type Canvas2DEnv, type Context2DLike } from "./canvas2d";
import type { GL } from "./gl";
import { WebGL2Backend } from "./webgl2";

/** A fake GPU object. `epoch` tells which incarnation of the context made it. */
export class Res {
  deleted = false;
  /** `texImage2D` calls (whole-texture uploads). */
  full = 0;
  /** `texSubImage2D` calls. */
  sub = 0;
  /** Last `texSubImage2D` rectangle `[x, y, w, h]`. */
  lastSub: number[] = [];
  width = 0;
  height = 0;
  format = 0;
  constructor(
    readonly kind: string,
    readonly id: number,
    readonly epoch: number,
  ) {}
}

const C = {
  ARRAY_BUFFER: 34962,
  STATIC_DRAW: 35044,
  DYNAMIC_DRAW: 35048,
  TEXTURE_2D: 3553,
  TEXTURE0: 33984,
  TEXTURE_MIN_FILTER: 10241,
  TEXTURE_MAG_FILTER: 10240,
  TEXTURE_WRAP_S: 10242,
  TEXTURE_WRAP_T: 10243,
  NEAREST: 9728,
  CLAMP_TO_EDGE: 33071,
  R8UI: 33330,
  RED_INTEGER: 36244,
  UNSIGNED_BYTE: 5121,
  RGBA: 6408,
  RGBA8: 32856,
  FLOAT: 5126,
  UNPACK_ALIGNMENT: 3317,
  FRAMEBUFFER: 36160,
  READ_FRAMEBUFFER: 36008,
  DRAW_FRAMEBUFFER: 36009,
  COLOR_ATTACHMENT0: 36064,
  FRAMEBUFFER_COMPLETE: 36053,
  COLOR_BUFFER_BIT: 16384,
  COLOR: 6144,
  TRIANGLES: 4,
  TRIANGLE_STRIP: 5,
  VERTEX_SHADER: 35633,
  FRAGMENT_SHADER: 35632,
  COMPILE_STATUS: 35713,
  LINK_STATUS: 35714,
  BLEND: 3042,
  DEPTH_TEST: 2929,
  DITHER: 3024,
  CULL_FACE: 2884,
  SCISSOR_TEST: 3089,
} as const;

/** A canvas that is also an event target. */
export class FakeCanvas extends EventTarget {
  private w_ = 300;
  private h_ = 150;
  /** Like a browser, changing the size resets 2D state (smoothing turns back on). */
  get width(): number {
    return this.w_;
  }
  set width(v: number) {
    this.w_ = v;
    this.ctx2d?.resetState();
  }
  get height(): number {
    return this.h_;
  }
  set height(v: number) {
    this.h_ = v;
    this.ctx2d?.resetState();
  }
  style = { width: "", height: "", imageRendering: "" };
  /** ARIA and focus attributes the page set (the backends must leave them alone). */
  readonly attributes = new Map<string, string>();
  gl: FakeGL | null = null;
  ctx2d: FakeContext2D | null = null;
  /** Context kinds `getContext` refuses. */
  refuse = new Set<string>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  getContext(kind: string): unknown {
    if (this.refuse.has(kind)) return null;
    if (kind === "webgl2") return (this.gl ??= new FakeGL(this));
    if (kind === "2d") return (this.ctx2d ??= new FakeContext2D(this));
    return null;
  }

  /** The canvas as the DOM type the backends take. */
  get el(): HTMLCanvasElement {
    return this as unknown as HTMLCanvasElement;
  }
}

/** A recording, validating WebGL2 context. */
export class FakeGL implements GL {
  readonly ARRAY_BUFFER = C.ARRAY_BUFFER;
  readonly STATIC_DRAW = C.STATIC_DRAW;
  readonly DYNAMIC_DRAW = C.DYNAMIC_DRAW;
  readonly TEXTURE_2D = C.TEXTURE_2D;
  readonly TEXTURE0 = C.TEXTURE0;
  readonly TEXTURE_MIN_FILTER = C.TEXTURE_MIN_FILTER;
  readonly TEXTURE_MAG_FILTER = C.TEXTURE_MAG_FILTER;
  readonly TEXTURE_WRAP_S = C.TEXTURE_WRAP_S;
  readonly TEXTURE_WRAP_T = C.TEXTURE_WRAP_T;
  readonly NEAREST = C.NEAREST;
  readonly CLAMP_TO_EDGE = C.CLAMP_TO_EDGE;
  readonly R8UI = C.R8UI;
  readonly RED_INTEGER = C.RED_INTEGER;
  readonly UNSIGNED_BYTE = C.UNSIGNED_BYTE;
  readonly RGBA = C.RGBA;
  readonly RGBA8 = C.RGBA8;
  readonly FLOAT = C.FLOAT;
  readonly UNPACK_ALIGNMENT = C.UNPACK_ALIGNMENT;
  readonly FRAMEBUFFER = C.FRAMEBUFFER;
  readonly READ_FRAMEBUFFER = C.READ_FRAMEBUFFER;
  readonly DRAW_FRAMEBUFFER = C.DRAW_FRAMEBUFFER;
  readonly COLOR_ATTACHMENT0 = C.COLOR_ATTACHMENT0;
  readonly FRAMEBUFFER_COMPLETE = C.FRAMEBUFFER_COMPLETE;
  readonly COLOR_BUFFER_BIT = C.COLOR_BUFFER_BIT;
  readonly COLOR = C.COLOR;
  readonly TRIANGLES = C.TRIANGLES;
  readonly TRIANGLE_STRIP = C.TRIANGLE_STRIP;
  readonly VERTEX_SHADER = C.VERTEX_SHADER;
  readonly FRAGMENT_SHADER = C.FRAGMENT_SHADER;
  readonly COMPILE_STATUS = C.COMPILE_STATUS;
  readonly LINK_STATUS = C.LINK_STATUS;
  readonly BLEND = C.BLEND;
  readonly DEPTH_TEST = C.DEPTH_TEST;
  readonly DITHER = C.DITHER;
  readonly CULL_FACE = C.CULL_FACE;
  readonly SCISSOR_TEST = C.SCISSOR_TEST;

  /** Calls per method name. */
  counts: Record<string, number> = {};
  /** When set, every call is also appended here as 
ame(args)`. */
  log: string[] | null = null;
  /** Uses of a deleted object or one made before a context loss. */
  stale = 0;
  /** GL calls (other than `isContextLost` and `getExtension`) made while the context was lost. */
  callsWhileLost = 0;
  lost = false;
  epoch = 0;
  /** Makes `compileShader` fail for sources that contain this text. */
  failCompileWhen: string | null = null;
  lostEventsDefaultPrevented = 0;
  /** Number of `loseContext` calls through the extension. */
  extensionLoses = 0;

  private nextId = 1;
  private readonly units: (Res | null)[] = [];
  private active = 0;
  private readonly sources = new Map<Res, string>();
  /** Live (not deleted, current epoch) objects by kind. */
  readonly live = new Set<Res>();
  /** Every `drawArraysInstanced` instance count. */
  draws: number[] = [];
  /** Keep draws, blits and clears. Turn off for allocation measurements. */
  recording = true;
  /** Arguments of every blitFramebuffer. */
  blits: number[][] = [];
  /** Every clearBufferfv color. */
  clears: number[][] = [];
  /** Every texParameteri as [pname, value]. */
  params: number[][] = [];

  constructor(private readonly canvas: FakeCanvas) {}

  private n(name: string): void {
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    if (this.lost) this.callsWhileLost++;
    if (this.log !== null) this.log.push(`${name}()`);
  }

  private use(r: unknown): void {
    if (r === null || r === undefined) return;
    const res = r as Res;
    if (res.deleted || res.epoch !== this.epoch) this.stale++;
  }

  private make(kind: string): Res {
    const r = new Res(kind, this.nextId++, this.epoch);
    this.live.add(r);
    return r;
  }

  private del(r: unknown): void {
    if (r === null) return;
    const res = r as Res;
    this.use(res);
    res.deleted = true;
    this.live.delete(res);
  }

  /** Number of live objects of a kind. */
  liveCount(kind: string): number {
    let n = 0;
    for (const r of this.live) if (r.kind === kind) n++;
    return n;
  }

  /** The texture bound to a unit. */
  bound(unit: number): Res | null {
    return this.units[unit] ?? null;
  }

  /** Simulates the browser taking the GPU away. */
  loseContext(): void {
    this.lost = true;
    this.epoch++;
    this.live.clear();
    this.units.length = 0;
    const e = new Event("webglcontextlost", { cancelable: true });
    this.canvas.dispatchEvent(e);
    if (e.defaultPrevented) this.lostEventsDefaultPrevented++;
  }

  /** Simulates the browser giving a fresh GPU context back. */
  restoreContext(): void {
    this.lost = false;
    this.canvas.dispatchEvent(new Event("webglcontextrestored"));
  }

  // ---------------------------------------------------------------- GL methods

  createShader(type: number): WebGLShader | null {
    this.n("createShader");
    const r = this.make("shader");
    this.sources.set(r, String(type));
    return r as unknown as WebGLShader;
  }
  shaderSource(shader: WebGLShader, source: string): void {
    this.n("shaderSource");
    this.use(shader);
    this.sources.set(shader as unknown as Res, source);
  }
  compileShader(shader: WebGLShader): void {
    this.n("compileShader");
    this.use(shader);
  }
  getShaderParameter(shader: WebGLShader, _pname: number): unknown {
    this.n("getShaderParameter");
    const src = this.sources.get(shader as unknown as Res) ?? "";
    return !(this.failCompileWhen !== null && src.includes(this.failCompileWhen));
  }
  getShaderInfoLog(): string | null {
    this.n("getShaderInfoLog");
    return "0:1: fake compile error";
  }
  deleteShader(shader: WebGLShader | null): void {
    this.n("deleteShader");
    this.del(shader);
  }
  createProgram(): WebGLProgram | null {
    this.n("createProgram");
    return this.make("program") as unknown as WebGLProgram;
  }
  attachShader(program: WebGLProgram, shader: WebGLShader): void {
    this.n("attachShader");
    this.use(program);
    this.use(shader);
  }
  linkProgram(program: WebGLProgram): void {
    this.n("linkProgram");
    this.use(program);
  }
  getProgramParameter(): unknown {
    this.n("getProgramParameter");
    return true;
  }
  getProgramInfoLog(): string | null {
    this.n("getProgramInfoLog");
    return "";
  }
  deleteProgram(program: WebGLProgram | null): void {
    this.n("deleteProgram");
    this.del(program);
  }
  useProgram(program: WebGLProgram | null): void {
    this.n("useProgram");
    this.use(program);
  }
  getUniformLocation(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    this.n("getUniformLocation");
    this.use(program);
    return { name } as unknown as WebGLUniformLocation;
  }
  uniform1i(): void {
    this.n("uniform1i");
  }
  uniform2f(): void {
    this.n("uniform2f");
  }
  uniform2i(): void {
    this.n("uniform2i");
  }
  uniform4iv(): void {
    this.n("uniform4iv");
  }
  createTexture(): WebGLTexture | null {
    this.n("createTexture");
    return this.make("texture") as unknown as WebGLTexture;
  }
  deleteTexture(t: WebGLTexture | null): void {
    this.n("deleteTexture");
    this.del(t);
  }
  bindTexture(_target: number, t: WebGLTexture | null): void {
    this.n("bindTexture");
    this.use(t);
    this.units[this.active] = t as unknown as Res | null;
  }
  activeTexture(unit: number): void {
    this.n("activeTexture");
    this.active = unit - C.TEXTURE0;
  }
  texParameteri(_t: number, pname: number, value: number): void {
    this.n("texParameteri");
    this.params.push([pname, value]);
  }
  texImage2D(_target: number, _level: number, internal: number, w: number, h: number, _d?: unknown, _e?: unknown, _f?: unknown, _g?: unknown): void {
    this.n("texImage2D");
    if (this.log !== null) this.log.push(`texImage2D(${internal},${w}x${h})`);
    const t = this.units[this.active] ?? null;
    this.use(t);
    if (t !== null) {
      t.full++;
      t.format = internal;
      t.width = w;
      t.height = h;
    }
  }
  texSubImage2D(_target: number, _level: number, x: number, y: number, w: number, h?: unknown, _f?: unknown, _g?: unknown, _data?: unknown, _off?: unknown): void {
    this.n("texSubImage2D");
    if (this.log !== null) this.log.push(`texSubImage2D(${x},${y},${w}x${String(h)})`);
    const t = this.units[this.active] ?? null;
    this.use(t);
    if (t !== null) {
      t.sub++;
      t.lastSub = [x, y, w, h as number];
    }
  }  pixelStorei(): void {
    this.n("pixelStorei");
  }
  createFramebuffer(): WebGLFramebuffer | null {
    this.n("createFramebuffer");
    return this.make("framebuffer") as unknown as WebGLFramebuffer;
  }
  deleteFramebuffer(f: WebGLFramebuffer | null): void {
    this.n("deleteFramebuffer");
    this.del(f);
  }
  bindFramebuffer(_target: number, f: WebGLFramebuffer | null): void {
    this.n("bindFramebuffer");
    this.use(f);
  }
  framebufferTexture2D(_t: number, _a: number, _tt: number, tex: WebGLTexture | null): void {
    this.n("framebufferTexture2D");
    this.use(tex);
  }
  checkFramebufferStatus(): number {
    this.n("checkFramebufferStatus");
    return C.FRAMEBUFFER_COMPLETE;
  }
  viewport(): void {
    this.n("viewport");
  }
  clearBufferfv(_buffer: number, _drawBuffer: number, values: Float32List): void {
    this.n("clearBufferfv");
    if (this.recording) this.clears.push(Array.from(values));
  }
  createBuffer(): WebGLBuffer | null {
    this.n("createBuffer");
    return this.make("buffer") as unknown as WebGLBuffer;
  }
  deleteBuffer(b: WebGLBuffer | null): void {
    this.n("deleteBuffer");
    this.del(b);
  }
  bindBuffer(_t: number, b: WebGLBuffer | null): void {
    this.n("bindBuffer");
    this.use(b);
  }
  bufferData(_target: number, _sizeOrData: unknown, _usage: number): void {
    this.n("bufferData");
  }
  bufferSubData(_target: number, _offset: number, _data: unknown, _srcOffset?: number, _length?: number): void {
    this.n("bufferSubData");
  }  createVertexArray(): WebGLVertexArrayObject | null {
    this.n("createVertexArray");
    return this.make("vao") as unknown as WebGLVertexArrayObject;
  }
  deleteVertexArray(v: WebGLVertexArrayObject | null): void {
    this.n("deleteVertexArray");
    this.del(v);
  }
  bindVertexArray(v: WebGLVertexArrayObject | null): void {
    this.n("bindVertexArray");
    this.use(v);
  }
  enableVertexAttribArray(): void {
    this.n("enableVertexAttribArray");
  }
  vertexAttribPointer(): void {
    this.n("vertexAttribPointer");
  }
  vertexAttribDivisor(): void {
    this.n("vertexAttribDivisor");
  }
  drawArrays(): void {
    this.n("drawArrays");
  }
  drawArraysInstanced(_mode: number, _first: number, _count: number, instances: number): void {
    this.n("drawArraysInstanced");
    if (this.recording) this.draws.push(instances);
  }
  blitFramebuffer(sx0: number, sy0: number, sx1: number, sy1: number, dx0: number, dy0: number, dx1: number, dy1: number, mask: number, filter: number): void {
    this.n("blitFramebuffer");
    if (this.recording) this.blits.push([sx0, sy0, sx1, sy1, dx0, dy0, dx1, dy1, mask, filter]);
  }
  readPixels(): void {
    this.n("readPixels");
  }
  disable(): void {
    this.n("disable");
  }
  enable(): void {
    this.n("enable");
  }
  blendFuncSeparate(): void {
    this.n("blendFuncSeparate");
  }
  scissor(): void {
    this.n("scissor");
  }
  isContextLost(): boolean {
    this.counts.isContextLost = (this.counts.isContextLost ?? 0) + 1;
    return this.lost;
  }
  getExtension(name: "WEBGL_lose_context"): WEBGL_lose_context | null {
    void name;
    return { loseContext: () => void this.extensionLoses++, restoreContext: () => undefined };
  }

  /** Zeroes the call counters (keeps resources). */
  resetCounts(): void {
    this.counts = {};
    this.draws = [];
    this.blits = [];
  }
}

/** A recording 2D context. */
export class FakeContext2D implements Context2DLike {
  imageSmoothingEnabled = true;
  /** Smoothing flag at each `drawImage`. */
  smoothingAtDraw: boolean[] = [];
  draws: number[][] = [];
  puts = 0;
  /** Keep draws and smoothingAtDraw. Turn off for allocation measurements. */
  recording = true;
  clears = 0;
  /** The last image put into the scratch surface. */
  lastPut: ImageData | null = null;

  constructor(private readonly canvas: FakeCanvas) {}

  clearRect(): void {
    this.clears++;
  }
  drawImage(_source: unknown, sx: number, sy: number, sw?: number, sh?: number, dx?: number, dy?: number, dw?: number, dh?: number): void {
    if (!this.recording) return;
    this.smoothingAtDraw.push(this.imageSmoothingEnabled);
    this.draws.push([sx, sy, sw!, sh!, dx!, dy!, dw!, dh!]);
  }  putImageData(image: ImageData): void {
    this.puts++;
    this.lastPut = image;
  }
  createImageData(w: number | ImageData, h?: number): ImageData {
    const iw = typeof w === "number" ? w : w.width;
    const ih = typeof w === "number" ? (h ?? 0) : w.height;
    return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4), colorSpace: "srgb" } as ImageData;
  }
  /** Simulates what a browser does to 2D state when the backing store is resized. */
  resetState(): void {
    this.imageSmoothingEnabled = true;
  }
  get owner(): FakeCanvas {
    return this.canvas;
  }
}

/** A Canvas2D environment whose scratch surface is another fake context. */
export function fakeEnv(canvas?: FakeCanvas): Canvas2DEnv & { surfaces: FakeContext2D[] } {
  const surfaces: FakeContext2D[] = [];
  return {
    surfaces,
    createScratch() {
      const ctx = new FakeContext2D(canvas ?? new FakeCanvas());
      surfaces.push(ctx);
      return { source: {} as CanvasImageSource, ctx };
    },
  };
}

/** A Canvas2D backend on fakes. */
export function fakeCanvas2D(options: BackendOptions = {}): { backend: Canvas2DBackend; canvas: FakeCanvas; ctx: FakeContext2D } {
  const canvas = new FakeCanvas();
  const ctx = canvas.getContext("2d") as FakeContext2D;
  return { backend: new Canvas2DBackend(canvas.el, ctx, fakeEnv(canvas), options), canvas, ctx };
}

/** A WebGL2 backend on fakes. */
export function fakeWebGL2(options: BackendOptions = {}): { backend: WebGL2Backend; canvas: FakeCanvas; gl: FakeGL } {
  const canvas = new FakeCanvas();
  const gl = canvas.getContext("webgl2") as FakeGL;
  return { backend: new WebGL2Backend(canvas.el, gl, options), canvas, gl };
}

/** Both backends, for tests that compare them. */
export function bothBackends(): { canvas2d: Backend; webgl2: Backend } {
  return { canvas2d: fakeCanvas2D().backend, webgl2: fakeWebGL2().backend };
}
