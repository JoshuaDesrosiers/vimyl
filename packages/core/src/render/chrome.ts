import { slug } from "../lang/compile";
import { esc } from "./escape";
import type { Dev } from "../types";

/** The device chrome: status bar and home bar for phones and tablets, an address bar for desktops, none for canvas. */
export function chrome(screen: { id: string; dev: Dev; name: string; url?: string }): string {
  if (screen.dev === "mobile")
    return `<div class="sb"><span>9:41</span><span><span class="ms">signal_cellular_alt</span><span class="ms">wifi</span><span class="ms">battery_full</span></span></div><i class="hb"></i>`;
  if (screen.dev === "tablet")
    return `<div class="sb sb-t"><span>9:41  Tue 19 Nov</span><span><span class="ms">wifi</span><span class="ms">battery_full</span></span></div><i class="hb hb-t"></i>`;
  if (screen.dev === "canvas") return "";
  const path = slug(screen.name);
  const url = screen.url || (path && path !== "home" ? `yoursite.com/${path}` : "yoursite.com");
  return `<div class="chrome"><i></i><i></i><i></i><span data-url="${esc(screen.id)}">${esc(url)}</span></div>`;
}
