/**
 * The WebGL2 backend.
 *
 * - One instanced draw call per `submit`: 4 corner vertices x N instances, the list streamed into
 *   one buffer with `bufferSubData`.
 * - The atlas is an `R8UI` texture and the palette LUT an `RGBA8` texture (256 x slots). Both
 *   are read with `texelFetch`. A palette swap is one `texSubImage2D` of one LUT row and a painted
 *   pixel is one `texSubImage2D` of one texel.
 * - The frame is drawn into a native-size `RGBA8` framebuffer. Post passes ping-pong between two
 *   such framebuffers. `present` blits the result at an integer scale with `NEAREST`.
 * - On context loss every GPU object is rebuilt from the retained atlas and LUT.
 *
 * `submit`, `post` and `present` do not allocate.
 */
import type { Diagnostic } from "@griddle/lang";
import type { IndexAtlas } from "./atlas";
import { LUT_WIDTH, PASS_INTS, type Backend, type BackendOptions, type FrameTarget, type PostPass, type PostPassDef } from "./backend";
import { DiagnosticLog } from "./diagnostic-log";
import { BLEND_SHIFT, LOOK_MASK, STRIDE, type DrawList } from "./draw-list";
import type { GL } from "./gl";
import {
  ARRAY_BUFFER,
  BLEND,
  CLAMP_TO_EDGE,
  COLOR,
  COLOR_ATTACHMENT0,
  COLOR_BUFFER_BIT,
  COMPILE_STATUS,
  CULL_FACE,
  DEPTH_TEST,
  DITHER,
  DST_COLOR,
  ONE,
  ONE_MINUS_DST_COLOR,
  ONE_MINUS_SRC_ALPHA,
  SRC_ALPHA,
  ZERO,
  DRAW_FRAMEBUFFER,
  DYNAMIC_DRAW,
  FLOAT,
  FRAGMENT_SHADER,
  FRAMEBUFFER,
  FRAMEBUFFER_COMPLETE,
  LINK_STATUS,
  NEAREST,
  R8UI,
  READ_FRAMEBUFFER,
  RED_INTEGER,
  RGBA,
  RGBA8,
  SCISSOR_TEST,
  STATIC_DRAW,
  TEXTURE_2D,
  TEXTURE_MAG_FILTER,
  TEXTURE_MIN_FILTER,
  TEXTURE_WRAP_S,
  TEXTURE_WRAP_T,
  TEXTURE0,
  TRIANGLE_STRIP,
  TRIANGLES,
  UNPACK_ALIGNMENT,
  UNSIGNED_BYTE,
  VERTEX_SHADER,
} from "./gl-constants";
import { resizeCanvas } from "./layout";
import { getPostPass } from "./post";
import { POST_VERT, SPRITE_FRAG, SPRITE_VERT, postFragment } from "./shaders";

interface Program {
  program: WebGLProgram;
  uSize: WebGLUniformLocation | null;
  uP: WebGLUniformLocation | null;
  uMode?: WebGLUniformLocation | null;
}

interface PostProgram {
  def: PostPassDef;
  /** `null` when the shader failed to compile (remembered, so it is not retried every frame). */
  program: Program | null;
}

/** Compiles and links; returns `null` and a log text on failure. */
function link(gl: GL, vert: string, frag: string): { program: WebGLProgram } | { error: string } {
  const compile = (type: number, source: string): WebGLShader | string => {
    const sh = gl.createShader(type);
    if (sh === null) return "could not create a shader";
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (gl.getShaderParameter(sh, COMPILE_STATUS) !== true) {
      const log = gl.getShaderInfoLog(sh) ?? "unknown error";
      gl.deleteShader(sh);
      return log;
    }
    return sh;
  };
  const v = compile(VERTEX_SHADER, vert);
  if (typeof v === "string") return { error: `vertex shader: ${v}` };
  const f = compile(FRAGMENT_SHADER, frag);
  if (typeof f === "string") {
    gl.deleteShader(v);
    return { error: `fragment shader: ${f}` };
  }
  const program = gl.createProgram();
  if (program === null) return { error: "could not create a program" };
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (gl.getProgramParameter(program, LINK_STATUS) !== true) {
    const log = gl.getProgramInfoLog(program) ?? "unknown error";
    gl.deleteProgram(program);
    return { error: `link: ${log}` };
  }
  return { program };
}

/**
 * Checks that a context can run the sprite program. Used by `createBackend("auto")` on a throwaway
 * context so the real canvas stays free for Canvas2D when the answer is no.
 *
 * @example
 * if (probeSpriteProgram(gl)) useWebGL2();
 */
export function probeSpriteProgram(gl: GL): boolean {
  const r = link(gl, SPRITE_VERT, SPRITE_FRAG);
  if ("error" in r) return false;
  gl.deleteProgram(r.program);
  return true;
}

/** The WebGL2 {@link Backend}. Use `createBackend` unless you hold the context yourself. */
export class WebGL2Backend implements Backend {
  readonly kind = "webgl2" as const;
  #log = new DiagnosticLog();
  #lost = false;
  #broken = false;
  #disposed = false;

  #sprite: Program | null = null;
  #vao: WebGLVertexArrayObject | null = null;
  #cornerBuf: WebGLBuffer | null = null;
  #instanceBuf: WebGLBuffer | null = null;
  #instanceFloats = 0;
  #atlasTex: WebGLTexture | null = null;
  #lutTex: WebGLTexture | null = null;
  #lutSlots = 0;
  #targets: (WebGLTexture | null)[] = [null, null];
  #fbos: (WebGLFramebuffer | null)[] = [null, null];
  #post_: Map<string, PostProgram> = new Map();

  #atlas: IndexAtlas | null = null;
  #lut = new Uint32Array(LUT_WIDTH * 4);
  #lutBytes = new Uint8Array(this.#lut.buffer);
  #w = 0;
  #h = 0;
  #cur = 0;
  #params = new Int32Array(PASS_INTS);
  #clearValue = new Float32Array(4);

  #onLost = (e: Event): void => {
    e.preventDefault();
    this.#lost = true;
    this.#options.onContextLost?.();
  };
  #onRestored = (): void => {
    if (this.#disposed) return;
    this.#lost = false;
    this.#rebuild();
    this.#options.onContextRestored?.();
  };

  readonly #gl: GL;
  readonly #options: BackendOptions;

  constructor(readonly canvas: HTMLCanvasElement, gl: GL, options: BackendOptions = {}) {
    this.#gl = gl;
    this.#options = options;
    canvas.style.imageRendering = "pixelated";
    canvas.addEventListener("webglcontextlost", this.#onLost);
    canvas.addEventListener("webglcontextrestored", this.#onRestored);
    this.#init();
  }

  get contextLost(): boolean {
    return this.#lost;
  }

  get diagnostics(): readonly Diagnostic[] {
    return this.#log.items;
  }

  // ------------------------------------------------------------------ resources

  #init(): void {
    const gl = this.#gl;
    this.#broken = false;
    gl.disable(BLEND);
    gl.disable(DEPTH_TEST);
    gl.disable(DITHER);
    gl.disable(CULL_FACE);
    gl.disable(SCISSOR_TEST);
    gl.pixelStorei(UNPACK_ALIGNMENT, 1);

    const r = link(gl, SPRITE_VERT, SPRITE_FRAG);
    if ("error" in r) {
      this.#broken = true;
      this.#log.add("error", "render/shader-compile", `sprite program failed: ${r.error}`);
      return;
    }
    gl.useProgram(r.program);
    gl.uniform1i(gl.getUniformLocation(r.program, "u_atlas"), 0);
    gl.uniform1i(gl.getUniformLocation(r.program, "u_lut"), 1);
    this.#sprite = { program: r.program, uSize: gl.getUniformLocation(r.program, "u_size"), uP: null, uMode: gl.getUniformLocation(r.program, "u_mode") };

    this.#cornerBuf = gl.createBuffer();
    gl.bindBuffer(ARRAY_BUFFER, this.#cornerBuf);
    gl.bufferData(ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), STATIC_DRAW);
    this.#instanceBuf = gl.createBuffer();
    this.#instanceFloats = 0;
    this.#vao = gl.createVertexArray();
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(ARRAY_BUFFER, this.#cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.bindBuffer(ARRAY_BUFFER, this.#instanceBuf);
    const bytes = STRIDE * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, FLOAT, false, bytes, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, FLOAT, false, bytes, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, FLOAT, false, bytes, 32);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);

    this.#uploadLut(true);
    if (this.#atlas !== null) this.uploadAtlas(this.#atlas);
    if (this.#w > 0) this.#allocateTargets();
  }

  /** Forgets every GPU object (they died with the context) and builds new ones from the retained data. */
  #rebuild(): void {
    this.#sprite = null;
    this.#vao = null;
    this.#cornerBuf = null;
    this.#instanceBuf = null;
    this.#atlasTex = null;
    this.#lutTex = null;
    this.#lutSlots = 0;
    this.#targets[0] = this.#targets[1] = null;
    this.#fbos[0] = this.#fbos[1] = null;
    this.#post_.clear();
    this.#init();
  }

  #bindTex(unit: number, t: WebGLTexture | null): void {
    this.#gl.activeTexture(TEXTURE0 + unit);
    this.#gl.bindTexture(TEXTURE_2D, t);
  }

  #makeTexture(): WebGLTexture | null {
    const gl = this.#gl;
    const t = gl.createTexture();
    gl.bindTexture(TEXTURE_2D, t);
    gl.texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
    gl.texParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST);
    gl.texParameteri(TEXTURE_2D, TEXTURE_WRAP_S, CLAMP_TO_EDGE);
    gl.texParameteri(TEXTURE_2D, TEXTURE_WRAP_T, CLAMP_TO_EDGE);
    return t;
  }

  /** Uploads the whole LUT (`full`) or only grows the texture when needed. */
  #uploadLut(full: boolean): void {
    const gl = this.#gl;
    const slots = this.#lut.length / LUT_WIDTH;
    if (this.#lutTex !== null && !full && slots === this.#lutSlots) return;
    if (this.#lutTex !== null) gl.deleteTexture(this.#lutTex);
    this.#lutTex = this.#makeTexture();
    this.#bindTex(1, this.#lutTex);
    gl.texImage2D(TEXTURE_2D, 0, RGBA8, LUT_WIDTH, slots, 0, RGBA, UNSIGNED_BYTE, this.#lutBytes);
    this.#lutSlots = slots;
  }

  #allocateTargets(): void {
    const gl = this.#gl;
    for (let i = 0; i < 2; i++) {
      if (this.#fbos[i] !== null) gl.deleteFramebuffer(this.#fbos[i]!);
      if (this.#targets[i] !== null) gl.deleteTexture(this.#targets[i]!);
      const tex = this.#makeTexture();
      this.#bindTex(2, tex);
      gl.texImage2D(TEXTURE_2D, 0, RGBA8, this.#w, this.#h, 0, RGBA, UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(FRAMEBUFFER) !== FRAMEBUFFER_COMPLETE) {
        this.#broken = true;
        this.#log.add("error", "render/framebuffer", `the ${this.#w}x${this.#h} render target is incomplete`);
      }
      this.#targets[i] = tex;
      this.#fbos[i] = fbo;
    }
  }

  #postProgram(name: string): Program | null {
    const def = getPostPass(name);
    if (def === undefined) {
      this.#log.add("warning", "render/unknown-pass", `post pass \`${name}\` is not registered and is skipped`);
      return null;
    }
    let entry = this.#post_.get(name);
    if (entry === undefined || entry.def !== def) {
      const gl = this.#gl;
      if (entry?.program) gl.deleteProgram(entry.program.program);
      const r = link(gl, POST_VERT, postFragment(def.glsl));
      let program: Program | null = null;
      if ("error" in r) {
        this.#log.add("error", "render/shader-compile", `post pass \`${name}\` failed: ${r.error}`);
      } else {
        gl.useProgram(r.program);
        gl.uniform1i(gl.getUniformLocation(r.program, "u_src"), 2);
        gl.uniform1i(gl.getUniformLocation(r.program, "u_lut"), 1);
        program = { program: r.program, uSize: gl.getUniformLocation(r.program, "u_size"), uP: gl.getUniformLocation(r.program, "u_p") };
      }
      entry = { def, program };
      this.#post_.set(name, entry);
    }
    return entry.program;
  }

  // ------------------------------------------------------------------ Backend

  uploadAtlas(atlas: IndexAtlas): void {
    this.#atlas = atlas;
    if (this.#lost || this.#broken) return;
    const gl = this.#gl;
    if (this.#atlasTex !== null) gl.deleteTexture(this.#atlasTex);
    this.#atlasTex = this.#makeTexture();
    this.#bindTex(0, this.#atlasTex);
    gl.texImage2D(TEXTURE_2D, 0, R8UI, atlas.width, atlas.height, 0, RED_INTEGER, UNSIGNED_BYTE, atlas.data);
  }

  patchAtlas(x: number, y: number, w: number, h: number, data: Uint8Array): void {
    const atlas = this.#atlas;
    if (atlas === null) return;
    atlas.patch(x, y, w, h, data);
    if (this.#lost || this.#broken || this.#atlasTex === null) return;
    const gl = this.#gl;
    this.#bindTex(0, this.#atlasTex);
    gl.texSubImage2D(TEXTURE_2D, 0, x, y, w, h, RED_INTEGER, UNSIGNED_BYTE, data, 0);
  }

  setPalette(slot: number, rgba: Uint32Array): void {
    const need = (slot + 1) * LUT_WIDTH;
    let grew = false;
    if (need > this.#lut.length) {
      const next = new Uint32Array(Math.max(need, this.#lut.length * 2));
      next.set(this.#lut);
      this.#lut = next;
      this.#lutBytes = new Uint8Array(next.buffer);
      grew = true;
    }
    const base = slot * LUT_WIDTH;
    const n = Math.min(rgba.length, LUT_WIDTH);
    for (let i = 0; i < n; i++) this.#lut[base + i] = rgba[i]!;
    for (let i = n; i < LUT_WIDTH; i++) this.#lut[base + i] = 0;
    if (this.#lost || this.#broken) return;
    if (grew || this.#lutTex === null) {
      this.#uploadLut(true);
      return;
    }
    const gl = this.#gl;
    this.#bindTex(1, this.#lutTex);
    gl.texSubImage2D(TEXTURE_2D, 0, 0, slot, LUT_WIDTH, 1, RGBA, UNSIGNED_BYTE, this.#lutBytes, base * 4);
  }

  begin(target: FrameTarget): void {
    if (this.#disposed || this.#broken || this.#lost || this.#gl.isContextLost()) return;
    const gl = this.#gl;
    if (target.w !== this.#w || target.h !== this.#h || this.#fbos[0] === null) {
      this.#w = Math.max(1, target.w | 0);
      this.#h = Math.max(1, target.h | 0);
      this.#allocateTargets();
      if (this.#broken) return;
    }
    this.#cur = 0;
    gl.bindFramebuffer(FRAMEBUFFER, this.#fbos[0] ?? null);
    gl.viewport(0, 0, this.#w, this.#h);
    const c = target.clear;
    const v = this.#clearValue;
    v[0] = (c & 255) / 255;
    v[1] = ((c >>> 8) & 255) / 255;
    v[2] = ((c >>> 16) & 255) / 255;
    v[3] = (c >>> 24) / 255;
    // clearBufferfv takes a typed array: no float is passed (and boxed) per call, and the global clear color is never touched.
    gl.clearBufferfv(COLOR, 0, v);
  }

  submit(list: DrawList): void {
    const sprite = this.#sprite;
    if (this.#disposed || this.#broken || this.#lost || sprite === null || list.count === 0 || this.#atlasTex === null) return;
    const gl = this.#gl;
    const floats = list.count * STRIDE;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(ARRAY_BUFFER, this.#instanceBuf);
    if (floats > this.#instanceFloats) {
      let cap = Math.max(this.#instanceFloats, 256 * STRIDE);
      while (cap < floats) cap *= 2;
      gl.bufferData(ARRAY_BUFFER, cap * 4, DYNAMIC_DRAW);
      this.#instanceFloats = cap;
    }
    gl.bufferSubData(ARRAY_BUFFER, 0, list.data, 0, floats);
    gl.useProgram(sprite.program);
    gl.uniform2f(sprite.uSize, this.#w, this.#h);
    this.#bindTex(0, this.#atlasTex);
    this.#bindTex(1, this.#lutTex);
    gl.bindFramebuffer(FRAMEBUFFER, this.#fbos[this.#cur] ?? null);
    gl.viewport(0, 0, this.#w, this.#h);
    const d = list.data;
    const count = list.count;
    let looks = false;
    for (let i = 0; i < count; i++) {
      if (((d[i * STRIDE + 9]! | 0) & LOOK_MASK) !== 0) {
        looks = true;
        break;
      }
    }
    const clips = list.clips;
    const clipCount = list.clipCount;
    if (!looks && clipCount === 0) {
      gl.uniform1i(sprite.uMode ?? null, 0);
      gl.drawArraysInstanced(TRIANGLE_STRIP, 0, 4, count);
      return;
    }
    // Opacity, blend modes or clipping: one draw per run of quads that share a blend mode and a clip rectangle.
    if (looks) gl.enable(BLEND);
    let run = -1;
    let start = 0;
    while (start < count) {
      while (run + 1 < clipCount && clips[(run + 1) * 5]! <= start) {
        run++;
        const o = run * 5;
        if (clips[o + 3]! < 0) gl.disable(SCISSOR_TEST);
        else {
          gl.enable(SCISSOR_TEST);
          gl.scissor(clips[o + 1]!, clips[o + 2]!, Math.max(0, clips[o + 3]!), Math.max(0, clips[o + 4]!));
        }
      }
      const nextClip = run + 1 < clipCount ? clips[(run + 1) * 5]! : count;
      const mode = ((d[start * STRIDE + 9]! | 0) >> BLEND_SHIFT) & 3;
      let end = start + 1;
      while (end < nextClip && (((d[end * STRIDE + 9]! | 0) >> BLEND_SHIFT) & 3) === mode) end++;
      if (mode === 1) gl.blendFuncSeparate(ONE, ONE, ONE, ONE_MINUS_SRC_ALPHA);
      else if (mode === 2) gl.blendFuncSeparate(DST_COLOR, ZERO, ONE, ONE_MINUS_SRC_ALPHA);
      else if (mode === 3) gl.blendFuncSeparate(ONE_MINUS_DST_COLOR, ONE, ONE, ONE_MINUS_SRC_ALPHA);
      else gl.blendFuncSeparate(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, ONE, ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(sprite.uMode ?? null, mode);
      this.#pointInstances(start);
      gl.drawArraysInstanced(TRIANGLE_STRIP, 0, 4, end - start);
      start = end;
    }
    if (start > 0) this.#pointInstances(0);
    gl.disable(BLEND);
    gl.disable(SCISSOR_TEST);
  }

  /** Points the instance attributes at instance `first` (WebGL2 has no base instance). */
  #pointInstances(first: number): void {
    const gl = this.#gl;
    const bytes = STRIDE * 4;
    const o = first * bytes;
    gl.vertexAttribPointer(1, 4, FLOAT, false, bytes, o);
    gl.vertexAttribPointer(2, 4, FLOAT, false, bytes, o + 16);
    gl.vertexAttribPointer(3, 2, FLOAT, false, bytes, o + 32);
  }

  post(passes: readonly PostPass[]): void {
    if (this.#disposed || this.#broken || this.#lost) return;
    const gl = this.#gl;
    gl.bindVertexArray(null);
    this.#bindTex(1, this.#lutTex);
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i]!;
      const prog = this.#postProgram(pass.name);
      if (prog === null) continue;
      const u = pass.uniforms();
      const p = this.#params;
      const n = Math.min(u.length, PASS_INTS);
      for (let k = 0; k < n; k++) p[k] = u[k]!;
      for (let k = n; k < PASS_INTS; k++) p[k] = 0;
      const dst = 1 - this.#cur;
      gl.useProgram(prog.program);
      gl.bindFramebuffer(FRAMEBUFFER, this.#fbos[dst] ?? null);
      gl.viewport(0, 0, this.#w, this.#h);
      this.#bindTex(2, this.#targets[this.#cur] ?? null);
      gl.uniform2i(prog.uSize, this.#w, this.#h);
      gl.uniform4iv(prog.uP, p);
      gl.drawArrays(TRIANGLES, 0, 3);
      this.#cur = dst;
    }
  }

  present(scale: number): void {
    if (this.#disposed || this.#broken || this.#lost || this.#fbos[this.#cur] === null) return;
    const gl = this.#gl;
    const bw = this.canvas.width;
    const bh = this.canvas.height;
    const s = scale < 1 ? 1 : Math.floor(scale);
    const dw = this.#w * s;
    const dh = this.#h * s;
    const x0 = Math.floor((bw - dw) / 2);
    const top = Math.floor((bh - dh) / 2);
    gl.bindFramebuffer(READ_FRAMEBUFFER, this.#fbos[this.#cur] ?? null);
    gl.bindFramebuffer(DRAW_FRAMEBUFFER, null);
    gl.viewport(0, 0, bw, bh);
    this.#clearValue.fill(0);
    gl.clearBufferfv(COLOR, 0, this.#clearValue);
    // Image row 0 is framebuffer row 0, and the canvas origin is bottom-left: the destination
    // rectangle runs from its top edge to its bottom edge, which flips the image upright.
    gl.blitFramebuffer(0, 0, this.#w, this.#h, x0, bh - top, x0 + dw, bh - top - dh, COLOR_BUFFER_BIT, NEAREST);
  }

  readNative(out: Uint32Array): void {
    if (this.#disposed || this.#broken || this.#lost || this.#fbos[this.#cur] === null) return;
    const gl = this.#gl;
    gl.bindFramebuffer(READ_FRAMEBUFFER, this.#fbos[this.#cur] ?? null);
    const n = Math.min(out.length, this.#w * this.#h);
    gl.readPixels(0, 0, this.#w, this.#h, RGBA, UNSIGNED_BYTE, new Uint8Array(out.buffer, out.byteOffset, n * 4));
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    resizeCanvas(this.canvas, cssW, cssH, dpr);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.#onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.#onRestored);
    const gl = this.#gl;
    if (!this.#lost && !gl.isContextLost()) {
      for (const e of this.#post_.values()) if (e.program) gl.deleteProgram(e.program.program);
      if (this.#sprite) gl.deleteProgram(this.#sprite.program);
      for (let i = 0; i < 2; i++) {
        if (this.#fbos[i]) gl.deleteFramebuffer(this.#fbos[i]!);
        if (this.#targets[i]) gl.deleteTexture(this.#targets[i]!);
      }
      if (this.#atlasTex) gl.deleteTexture(this.#atlasTex);
      if (this.#lutTex) gl.deleteTexture(this.#lutTex);
      if (this.#cornerBuf) gl.deleteBuffer(this.#cornerBuf);
      if (this.#instanceBuf) gl.deleteBuffer(this.#instanceBuf);
      if (this.#vao) gl.deleteVertexArray(this.#vao);
      // Browsers cap live contexts (about 16); give this one back right away.
      (gl.getExtension("WEBGL_lose_context") as WEBGL_lose_context | null)?.loseContext();
    }
    this.#post_.clear();
    this.#atlas = null;
    this.#sprite = null;
  }
}
