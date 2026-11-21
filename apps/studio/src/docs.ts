import "./docs.css";
import { catOf } from "@griddle/core";

/* The docs page: renders the Markdown files in the repo's docs/ folder, in the order docs/index.json gives. */

type Entry = { file: string; title: string };
const raw = import.meta.glob("../../../docs/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const indexMods = import.meta.glob("../../../docs/index.json", { import: "default", eager: true }) as Record<string, Entry[]>;
const byFile = new Map(Object.entries(raw).map(([p, s]) => [p.split("/").pop() ?? p, s]));
const listed = Object.values(indexMods)[0] ?? [];
const pages: Entry[] = (listed.length ? listed : [...byFile.keys()].sort().map((f) => ({ file: f, title: titleOf(byFile.get(f) ?? "", f) }))).filter((p) =>
  byFile.has(p.file),
);

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector(s) as T;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
function titleOf(md: string, f: string): string {
  return md.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? f.replace(/^\d+-|\.md$/g, "");
}

/* ── Markdown: headings, paragraphs, lists, tables, fences, quotes, inline code/bold/italic/links ── */

/** Colors a class expression the way the editor does: each class by its category, operators dimmed. */
function hiGriddle(code: string): string {
  return code
    .split(/("(?:[^"\\]|\\.)*"|\s+|[()>+]|\*\d+(?=\s|$|\)))/)
    .map((t) => {
      if (!t) return "";
      if (/^\s+$/.test(t)) return t;
      if (/^[()>+]$/.test(t) || /^\*\d+$/.test(t)) return `<span class="k-op">${esc(t)}</span>`;
      if (t.startsWith('"')) return `<span class="k-str">${esc(t)}</span>`;
      if (t.startsWith(":")) return `<span class="k-cmd">${esc(t)}</span>`;
      let cat = "layout";
      try {
        cat = catOf(t);
      } catch {
        /* unknown token: plain */
      }
      return `<span class="k-${cat}">${esc(t)}</span>`;
    })
    .join("");
}

function inline(s: string): string {
  const codes: string[] = [];
  let out = s.replace(/`([^`]+)`/g, (_, c: string) => {
    codes.push(`<code>${esc(c)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = esc(out)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt: string, href: string) => {
      const m = href.match(/^(?:\.\/)?(\d\d-[\w-]+\.md)(#.*)?$/);
      const to = m ? `#${m[1]}${m[2] ?? ""}` : href;
      return `<a href="${esc(to)}"${m || to.startsWith("#") ? "" : ' target="_blank" rel="noopener"'}>${txt}</a>`;
    });
  return out.replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[+i] ?? "");
}

type Heading = { level: number; text: string; id: string };
function render(md: string): { html: string; heads: Heading[] } {
  const lines = md.replace(/\r/g, "").split("\n");
  const heads: Heading[] = [];
  const used = new Map<string, number>();
  let html = "";
  let i = 0;
  const isTableSep = (l: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l: string): string[] =>
    l
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replace(/\\\|/g, "|"));
  while (i < lines.length) {
    const l = lines[i] ?? "";
    let m: RegExpMatchArray | null;
    if (!l.trim()) {
      i++;
      continue;
    }
    if ((m = l.match(/^```\s*([\w-]*)/))) {
      const lang = m[1] ?? "";
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i] ?? "")) body.push(lines[i++] ?? "");
      i++;
      const code = body.join("\n");
      const hl = lang === "griddle" ? hiGriddle(code) : esc(code);
      html += `<div class="fence"><span class="flang">${esc(lang || "text")}</span><button class="fcopy" title="Copy" aria-label="Copy"><span class="ms">content_copy</span></button><pre><code>${hl}</code></pre></div>`;
      continue;
    }
    if ((m = l.match(/^(#{1,4})\s+(.+)$/))) {
      const level = (m[1] ?? "#").length;
      const text = (m[2] ?? "").trim();
      let id = slugify(text) || "s";
      const n = used.get(id) ?? 0;
      used.set(id, n + 1);
      if (n) id += "-" + n;
      heads.push({ level, text, id });
      html += `<h${level} id="${id}">${inline(text)}${level > 1 ? `<a class="hash" href="#" data-anchor="${id}" aria-label="Link to this section">#</a>` : ""}</h${level}>`;
      i++;
      continue;
    }
    if (l.includes("|") && isTableSep(lines[i + 1] ?? "")) {
      const head = cells(l);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("|") && (lines[i] ?? "").trim()) rows.push(cells(lines[i++] ?? ""));
      html += `<div class="tbl"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table></div>`;
      continue;
    }
    if (/^>\s?/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) body.push((lines[i++] ?? "").replace(/^>\s?/, ""));
      html += `<blockquote>${render(body.join("\n")).html}</blockquote>`;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      html += list(lines, i, (n) => (i = n));
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(l.trim())) {
      html += "<hr>";
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && (lines[i] ?? "").trim() && !/^(#{1,4}\s|```|>|\s*([-*]|\d+\.)\s)/.test(lines[i] ?? "") && !((lines[i] ?? "").includes("|") && isTableSep(lines[i + 1] ?? "")))
      para.push((lines[i++] ?? "").trim());
    html += `<p>${inline(para.join(" "))}</p>`;
  }
  return { html, heads };
}

/** A list, nested by indentation. */
function list(lines: string[], start: number, done: (n: number) => void): string {
  const indent = (l: string): number => (l.match(/^\s*/)?.[0].length ?? 0);
  const base = indent(lines[start] ?? "");
  const ordered = /^\s*\d+\./.test(lines[start] ?? "");
  let i = start;
  let h = ordered ? "<ol>" : "<ul>";
  while (i < lines.length) {
    const l = lines[i] ?? "";
    if (!l.trim()) {
      // a blank line ends the list unless the next line continues it
      const nx = lines[i + 1] ?? "";
      if (/^\s*([-*]|\d+\.)\s+/.test(nx) && indent(nx) >= base) {
        i++;
        continue;
      }
      break;
    }
    const ind = indent(l);
    const m = l.match(/^\s*([-*]|\d+\.)\s+(.*)$/);
    if (ind < base || (!m && ind <= base)) break;
    if (m && ind === base) {
      let item = inline(m[2] ?? "");
      i++;
      // continuation lines and nested lists
      while (i < lines.length && (lines[i] ?? "").trim() && indent(lines[i] ?? "") > base) {
        if (/^\s*([-*]|\d+\.)\s+/.test(lines[i] ?? "")) item += list(lines, i, (n) => (i = n));
        else item += " " + inline((lines[i++] ?? "").trim());
      }
      h += `<li>${item}</li>`;
    } else i++;
  }
  done(i);
  return h + (ordered ? "</ol>" : "</ul>");
}

/* ── page ── */

const rendered = new Map<string, ReturnType<typeof render>>();
const get = (file: string): ReturnType<typeof render> => {
  let r = rendered.get(file);
  if (!r) rendered.set(file, (r = render(byFile.get(file) ?? "")));
  return r;
};

function sidebar(active: string): void {
  $("#dSide").innerHTML =
    `<div class="dsec">Guide</div>` +
    pages
      .map((p, n) => `<a class="dlink${p.file === active ? " on" : ""}" href="#${p.file}"><span class="dnum">${String(n + 1).padStart(2, "0")}</span>${esc(p.title)}</a>`)
      .join("");
}

function show(file: string, anchor?: string): void {
  const page = pages.find((p) => p.file === file) ?? pages[0];
  if (!page) {
    $("#dDoc").innerHTML = `<h1>No docs yet</h1><p>Add Markdown files to <code>docs/</code>.</p>`;
    return;
  }
  const r = get(page.file);
  $("#dDoc").innerHTML = r.html;
  document.title = `${page.title} · Griddle Docs`;
  sidebar(page.file);
  const subs = r.heads.filter((h) => h.level === 2 || h.level === 3);
  $("#dToc").innerHTML = subs.length
    ? `<div class="dsec">On this page</div>` + subs.map((h) => `<a class="tl l${h.level}" href="#${page.file}#${h.id}" data-id="${h.id}">${inline(h.text)}</a>`).join("")
    : "";
  const n = pages.indexOf(page);
  const prev = pages[n - 1],
    next = pages[n + 1];
  $("#dPager").innerHTML =
    (prev ? `<a class="pg" href="#${prev.file}"><small>Previous</small>${esc(prev.title)}</a>` : "<span></span>") +
    (next ? `<a class="pg nx" href="#${next.file}"><small>Next</small>${esc(next.title)}</a>` : "<span></span>");
  document.body.classList.remove("menu-open");
  if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  spy();
}

function route(): void {
  const h = decodeURIComponent(location.hash.slice(1));
  const [file, anchor] = h.split("#");
  show(file || pages[0]?.file || "", anchor);
}
addEventListener("hashchange", route);

/* section anchors and copy buttons */
$("#dDoc").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const a = t.closest<HTMLElement>("[data-anchor]");
  if (a) {
    e.preventDefault();
    const file = decodeURIComponent(location.hash.slice(1)).split("#")[0] || pages[0]?.file || "";
    history.replaceState(null, "", `#${file}#${a.dataset.anchor}`);
    document.getElementById(a.dataset.anchor ?? "")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const c = t.closest<HTMLElement>(".fcopy");
  if (c) {
    const code = c.parentElement?.querySelector("code")?.textContent ?? "";
    void navigator.clipboard?.writeText(code).then(() => {
      c.classList.add("ok");
      c.innerHTML = `<span class="ms">check</span>`;
      setTimeout(() => {
        c.classList.remove("ok");
        c.innerHTML = `<span class="ms">content_copy</span>`;
      }, 1200);
    });
  }
});

/* highlight the section in view */
function spy(): void {
  const links = [...document.querySelectorAll<HTMLElement>("#dToc .tl")];
  if (!links.length) return;
  let cur = links[0]?.dataset.id;
  for (const l of links) {
    const el = document.getElementById(l.dataset.id ?? "");
    if (el && el.getBoundingClientRect().top < 120) cur = l.dataset.id;
  }
  links.forEach((l) => l.classList.toggle("on", l.dataset.id === cur));
}
addEventListener("scroll", spy, { passive: true });

/* ── search: headings and paragraphs across every page ── */
type Hit = { file: string; title: string; id: string; head: string; text: string };
let corpus: Hit[] | null = null;
function buildCorpus(): Hit[] {
  const out: Hit[] = [];
  for (const p of pages) {
    const md = byFile.get(p.file) ?? "";
    const r = get(p.file);
    let head = p.title,
      id = r.heads[0]?.id ?? "";
    let hi = 0;
    for (const line of md.replace(/\r/g, "").split("\n")) {
      const hm = line.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        const h = r.heads[hi++];
        head = (hm[2] ?? "").trim();
        id = h?.id ?? id;
        out.push({ file: p.file, title: p.title, id, head, text: head });
        continue;
      }
      const t = line.replace(/[`*|>#]/g, " ").replace(/\s+/g, " ").trim();
      if (t.length > 2) out.push({ file: p.file, title: p.title, id, head, text: t });
    }
  }
  return out;
}
const q = $<HTMLInputElement>("#dq");
const results = document.createElement("div");
results.className = "dres";
results.hidden = true;
q.parentElement?.appendChild(results);
let sel = 0;
function search(): void {
  const s = q.value.trim().toLowerCase();
  if (!s) {
    results.hidden = true;
    return;
  }
  corpus ??= buildCorpus();
  const words = s.split(/\s+/);
  const seen = new Set<string>();
  const hits: (Hit & { score: number })[] = [];
  for (const h of corpus) {
    const low = h.text.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const key = h.file + "#" + h.id + "#" + h.text;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ ...h, score: (h.text === h.head ? 0 : 2) + (low.startsWith(words[0] ?? "") ? 0 : 1) });
  }
  hits.sort((a, b) => a.score - b.score);
  const top = hits.slice(0, 12);
  sel = 0;
  const mark = (t: string): string => {
    let e = esc(t.length > 120 ? t.slice(0, 117) + "…" : t);
    for (const w of words) if (w) e = e.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"), "<mark>$1</mark>");
    return e;
  };
  results.innerHTML = top.length
    ? top.map((h, n) => `<a class="hit${n === 0 ? " on" : ""}" href="#${h.file}#${h.id}"><small>${esc(h.title)} › ${esc(h.head)}</small>${mark(h.text)}</a>`).join("")
    : `<div class="none">Nothing matches “${esc(q.value)}”</div>`;
  results.hidden = false;
}
q.addEventListener("input", search);
q.addEventListener("focus", search);
q.addEventListener("keydown", (e) => {
  const hits = [...results.querySelectorAll<HTMLAnchorElement>(".hit")];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % Math.max(1, hits.length);
    hits.forEach((h, n) => h.classList.toggle("on", n === sel));
    hits[sel]?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    hits[sel]?.click();
    q.blur();
  } else if (e.key === "Escape") {
    q.value = "";
    results.hidden = true;
    q.blur();
  }
});
results.addEventListener("click", () => {
  results.hidden = true;
  q.blur();
});
addEventListener("pointerdown", (e) => {
  if (!q.parentElement?.contains(e.target as Node)) results.hidden = true;
});
addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== q) {
    e.preventDefault();
    q.focus();
  }
});

/* theme and the phone menu */
const THEMEKEY = "griddle-docs-theme";
try {
  const t = localStorage.getItem(THEMEKEY);
  if (t) document.documentElement.dataset.theme = t;
} catch {
  /* storage blocked */
}
$("#dTheme").addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  const next = dark ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEMEKEY, next);
  } catch {
    /* storage blocked */
  }
});
$("#dMenu").addEventListener("click", () => document.body.classList.toggle("menu-open"));

route();
