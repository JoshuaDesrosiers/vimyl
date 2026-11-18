/**
 * GLSL ES 3.00 sources of the WebGL2 backend.
 *
 * Everything is integer math: instance data arrives as exact integers in floats, the atlas is an
 * `R8UI` texture read with `texelFetch`, and the palette LUT is an `RGBA8` texture read with
 * `texelFetch`. No filtering, no derivatives, no float rounding. The coordinate system has row 0
 * of the image at row 0 of the framebuffer, so the native target needs no flip until `present`.
 */

/** Vertex shader of the sprite program: one instanced quad per draw-list entry. */
export const SPRITE_VERT = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_rect;
layout(location = 2) in vec4 a_uv;
layout(location = 3) in vec2 a_misc;
uniform vec2 u_size;
flat out ivec4 v_rect;
flat out ivec4 v_uv;
flat out ivec2 v_misc;
void main() {
  vec2 p = a_rect.xy + a_corner * a_rect.zw;
  gl_Position = vec4(p / u_size * 2.0 - 1.0, 0.0, 1.0);
  v_rect = ivec4(a_rect);
  v_uv = ivec4(a_uv);
  v_misc = ivec2(a_misc);
}
`;

/** Fragment shader of the sprite program. Mirrors `rasterize` in raster.ts line for line. */
export const SPRITE_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2D;
uniform usampler2D u_atlas;
uniform sampler2D u_lut;
uniform int u_mode;
flat in ivec4 v_rect;
flat in ivec4 v_uv;
flat in ivec2 v_misc;
out vec4 o_color;
void main() {
  ivec2 d = ivec2(gl_FragCoord.xy) - v_rect.xy;
  int flags = v_misc.y;
  int over = (flags >> 8) & 255;
  int index = over;
  if ((flags & 1) == 0) {
    int w = v_rect.z;
    int h = v_rect.w;
    if ((flags & 16) != 0) d.x = w - 1 - d.x;
    if ((flags & 32) != 0) d.y = h - 1 - d.y;
    int sx = ((flags & 4) != 0) ? d.x % v_uv.z : ((2 * d.x + 1) * v_uv.z) / (2 * w);
    int sy = ((flags & 8) != 0) ? d.y % v_uv.w : ((2 * d.y + 1) * v_uv.w) / (2 * h);
    index = int(texelFetch(u_atlas, ivec2(v_uv.x + sx, v_uv.y + sy), 0).r);
    if (index == 0) discard;
    if ((flags & 2) != 0) index = over;
  }
  vec4 c = texelFetch(u_lut, ivec2(index, v_misc.x), 0);
  if (c.a == 0.0) discard;
  // Look: alpha in bits 16..23 (stored as 255 - alpha). The blend state of the run does the rest (see webgl2.ts).
  float a = float(255 - ((flags >> 16) & 255)) / 255.0;
  if (u_mode == 2) o_color = vec4(mix(vec3(1.0), c.rgb, a), a);
  else if (u_mode == 0) o_color = vec4(c.rgb, a);
  else o_color = vec4(c.rgb * a, a);
}
`;

/** Vertex shader of every post pass: one triangle that covers the target. */
export const POST_VERT = `#version 300 es
precision highp float;
precision highp int;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * Wraps a pass's `griddle_pass` into a complete fragment shader.
 *
 * @example
 * const source = postFragment("vec4 griddle_pass(ivec2 px, vec4 src) { return src; }");
 */
export function postFragment(body: string): string {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_src;
uniform sampler2D u_lut;
uniform ivec4 u_p[8];
uniform ivec2 u_size;
out vec4 o_color;
ivec4 griddle_bytes(vec4 c) { return ivec4(c * 255.0 + 0.5); }
vec4 griddle_color(ivec4 b) { return vec4(b) / 255.0; }
${body}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  o_color = griddle_pass(px, texelFetch(u_src, px, 0));
}
`;
}
