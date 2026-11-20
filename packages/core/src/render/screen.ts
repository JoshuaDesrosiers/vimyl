import type { Doc, Screen } from "../doc/model";
import { env, scopeCSS } from "../doc/user";
import type { Ctx } from "../types";
import { chrome } from "./chrome";
import { renderNode } from "./node";
import type { Acc, NodeOpts } from "./node";
import { themeVars } from "./theme-vars";

/** Options for `renderScreen`: the document plus `NodeOpts`. */
export interface RenderOpts extends NodeOpts {
  doc: Doc;
}

/** The result of rendering a screen. */
export interface Rendered {
  html: string;
  css: string;
  /** Ids of elements that resolved to `display:none`. */
  hidden: Set<string>;
  /** Font families to load. Empty in lo-fi. */
  fonts: Set<string>;
}

/** Renders a screen to HTML and CSS strings. Data comes from the run state when running, else from the document. */
export function renderScreen(screen: Screen, opts: RenderOpts): Rendered {
  const { doc, run } = opts;
  const ctx: Ctx = {
    ...env({ doc }),
    dark: doc.dark,
    lofi: doc.lofi,
    dev: screen.dev,
    w: screen.w,
    data: run ? run.data : doc.data,
    style: doc.style,
  };
  const acc: Acc = { css: [], hidden: new Set(), fonts: new Set(), lazy: 0 };
  const tv = themeVars(doc, doc.dark, doc.lofi);
  for (const f of tv.fonts) acc.fonts.add(f);
  const nodes = renderNode(screen.root, ctx, opts, acc, null, 0);
  const html = `<div class="dev dev-${screen.dev}" style="width:${screen.w}px;height:${screen.h}px;${tv.vars}">${chrome(screen)}${nodes}</div>`;
  return { html, css: acc.css.join("\n"), hidden: acc.hidden, fonts: acc.fonts };
}

/** The document's raw CSS, scoped and ready for a `<style>` element. */
export function renderUserCSS(doc: Doc): string {
  return scopeCSS(doc.user.css).css;
}
