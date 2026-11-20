/** Escapes `& < > "` for HTML text and attribute values. */
export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
