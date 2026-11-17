import { parseFromFrame, type FromFrame, type ToFrame, type Transport } from "./protocol";

/**
 * The editor's end of the connection to the play frame: `postMessage` to the iframe's window, and a listener on the editor
 * window that accepts only messages whose source is that iframe and that parse as `FromFrame`. The frame's origin is opaque
 * (`sandbox="allow-scripts"` without `allow-same-origin`), so the target origin is `"*"`: nothing secret is ever posted.
 */
export class IframeTransport implements Transport<ToFrame, FromFrame> {
  private readonly listeners = new Set<(m: FromFrame) => void>();
  private readonly onMessage = (e: MessageEvent): void => {
    if (e.source === null || e.source !== this.frame.contentWindow) return;
    const m = parseFromFrame(e.data);
    if (m === null) return;
    if (m.t === "ready") this.resolveReady?.();
    for (const l of [...this.listeners]) l(m);
  };
  private resolveReady: (() => void) | null = null;
  /** Resolves when the frame has said it is ready. */
  readonly ready: Promise<void>;

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly win: Window = window,
  ) {
    this.ready = new Promise<void>((r) => (this.resolveReady = r));
    win.addEventListener("message", this.onMessage);
  }

  post(message: ToFrame): void {
    this.frame.contentWindow?.postMessage(message, "*");
  }

  listen(cb: (m: FromFrame) => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  dispose(): void {
    this.win.removeEventListener("message", this.onMessage);
    this.listeners.clear();
  }
}
