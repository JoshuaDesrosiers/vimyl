/**
 * WebGL2 constants, as plain numbers. A bundler inlines them, which keeps gl.TEXTURE_2D-style
 * property reads out of the shipped code. The type check at the bottom makes the compiler verify
 * every value against WebGL2RenderingContext (its constants are literal types), so a typo cannot ship.
 */
export const ARRAY_BUFFER = 34962;
export const BLEND = 3042;
export const CLAMP_TO_EDGE = 33071;
export const COLOR = 6144;
export const COLOR_ATTACHMENT0 = 36064;
export const COLOR_BUFFER_BIT = 16384;
export const COMPILE_STATUS = 35713;
export const CULL_FACE = 2884;
export const DEPTH_TEST = 2929;
export const DITHER = 3024;
export const DST_COLOR = 774;
export const ONE = 1;
export const ONE_MINUS_DST_COLOR = 775;
export const ONE_MINUS_SRC_ALPHA = 771;
export const SRC_ALPHA = 770;
export const ZERO = 0;
export const DRAW_FRAMEBUFFER = 36009;
export const DYNAMIC_DRAW = 35048;
export const FLOAT = 5126;
export const FRAGMENT_SHADER = 35632;
export const FRAMEBUFFER = 36160;
export const FRAMEBUFFER_COMPLETE = 36053;
export const LINK_STATUS = 35714;
export const NEAREST = 9728;
export const R8UI = 33330;
export const READ_FRAMEBUFFER = 36008;
export const RED_INTEGER = 36244;
export const RGBA = 6408;
export const RGBA8 = 32856;
export const SCISSOR_TEST = 3089;
export const STATIC_DRAW = 35044;
export const TEXTURE_2D = 3553;
export const TEXTURE_MAG_FILTER = 10240;
export const TEXTURE_MIN_FILTER = 10241;
export const TEXTURE_WRAP_S = 10242;
export const TEXTURE_WRAP_T = 10243;
export const TEXTURE0 = 33984;
export const TRIANGLE_STRIP = 5;
export const TRIANGLES = 4;
export const UNPACK_ALIGNMENT = 3317;
export const UNSIGNED_BYTE = 5121;
export const VERTEX_SHADER = 35633;

/** Compile-time proof that the numbers above are the real WebGL2 values. Never imported, so it is not shipped. */
export const verifiedConstants: Pick<WebGL2RenderingContext, "ARRAY_BUFFER" | "BLEND" | "CLAMP_TO_EDGE" | "COLOR" | "COLOR_ATTACHMENT0" | "COLOR_BUFFER_BIT" | "COMPILE_STATUS" | "CULL_FACE" | "DEPTH_TEST" | "DITHER" | "DST_COLOR" | "ONE" | "ONE_MINUS_DST_COLOR" | "ONE_MINUS_SRC_ALPHA" | "SRC_ALPHA" | "ZERO" | "DRAW_FRAMEBUFFER" | "DYNAMIC_DRAW" | "FLOAT" | "FRAGMENT_SHADER" | "FRAMEBUFFER" | "FRAMEBUFFER_COMPLETE" | "LINK_STATUS" | "NEAREST" | "R8UI" | "READ_FRAMEBUFFER" | "RED_INTEGER" | "RGBA" | "RGBA8" | "SCISSOR_TEST" | "STATIC_DRAW" | "TEXTURE_2D" | "TEXTURE_MAG_FILTER" | "TEXTURE_MIN_FILTER" | "TEXTURE_WRAP_S" | "TEXTURE_WRAP_T" | "TEXTURE0" | "TRIANGLE_STRIP" | "TRIANGLES" | "UNPACK_ALIGNMENT" | "UNSIGNED_BYTE" | "VERTEX_SHADER"> = {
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
};
