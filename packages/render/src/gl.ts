/**
 * The slice of `WebGL2RenderingContext` the backend touches (methods only; constants are in gl-constants.ts). Tests implement it with a recording
 * fake; keeping it small keeps that fake honest.
 */
type Methods =
  | "createShader"
  | "shaderSource"
  | "compileShader"
  | "getShaderParameter"
  | "getShaderInfoLog"
  | "deleteShader"
  | "createProgram"
  | "attachShader"
  | "linkProgram"
  | "getProgramParameter"
  | "getProgramInfoLog"
  | "deleteProgram"
  | "useProgram"
  | "getUniformLocation"
  | "uniform1i"
  | "uniform2f"
  | "uniform2i"
  | "uniform4iv"
  | "createTexture"
  | "deleteTexture"
  | "bindTexture"
  | "activeTexture"
  | "texParameteri"
  | "texImage2D"
  | "texSubImage2D"
  | "pixelStorei"
  | "createFramebuffer"
  | "deleteFramebuffer"
  | "bindFramebuffer"
  | "framebufferTexture2D"
  | "checkFramebufferStatus"
  | "viewport"
  | "clearBufferfv"
  | "createBuffer"
  | "deleteBuffer"
  | "bindBuffer"
  | "bufferData"
  | "bufferSubData"
  | "createVertexArray"
  | "deleteVertexArray"
  | "bindVertexArray"
  | "enableVertexAttribArray"
  | "vertexAttribPointer"
  | "vertexAttribDivisor"
  | "drawArrays"
  | "drawArraysInstanced"
  | "blitFramebuffer"
  | "readPixels"
  | "disable"
  | "enable"
  | "blendFuncSeparate"
  | "scissor"
  | "isContextLost";

/** What the WebGL2 backend needs from a context. */
export type GL = Pick<WebGL2RenderingContext, Methods> & {
  /** Only the extension that releases a context is used. */
  getExtension(name: "WEBGL_lose_context"): WEBGL_lose_context | null;
};
