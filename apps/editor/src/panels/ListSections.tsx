import { useMemo, useState } from "react";
import { ContextMenu } from "../theme/ContextMenu";
import { MenuButton } from "../theme/MenuButton";
import type { MenuEntry } from "../theme/Menu";
import type { Editor } from "../app/editor";
import type { TabTarget } from "../model/tabs";
import { newScriptComponent } from "../app/actions";
import { useEditor } from "../app/context";
import { loadable, useLoaded } from "../theme/loadable";

/** The Import control is not on the path of the first frame: it loads when the browser is idle. */
export const importControlsChunk = loadable(() => import("../import/ImportControls"));
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { animRows, assetRows, scriptRows } from "./lists";

/** The Scripts section: the project's component scripts and how often each is used. */
export function ScriptsPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    if (doc === null) return [];
    return scriptRows(doc.file.value, project.registry.value, new Set(project.scripts.value.keys()));
  }, [project]);
  const doc = useSignalValue(editor.doc);
  const dirty = useComputedValue(() => [...project.scripts.value.values()].filter((s) => s.text !== s.saved).map((s) => s.path).join("|"), [project]);
  return (
    <section className="sec side-sec">
      <h2 className="sec-h" data-k="scripts">
        Scripts <span className="meta">{rows.length} {rows.length === 1 ? "file" : "files"}</span>
        <button type="button" className="sec-act" aria-label="New script component" title="New script component" disabled={doc === null} onClick={() => newScriptComponent(editor, null)}>
          +
        </button>
      </h2>
      <div className="sec-body">
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => {
            const target: TabTarget = { kind: "script", doc: null, name: r.file };
            return (
              <li key={r.path}>
                <button
                  type="button"
                  className="row"
                  disabled={r.missing}
                  title={r.missing ? `${r.path} is missing` : `${r.path}: click to preview, double-click to open`}
                  onClick={() => editor.openTab(target, { preview: true })}
                  onDoubleClick={() => editor.openTab(target)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      editor.openTab(target);
                    }
                  }}
                >
                  <span className="glyph" data-t="script" aria-hidden="true">{"{}"}</span>
                  <span>
                    {r.components.length > 0 ? r.components.join(", ") : r.file.replace(/^scripts\//, "")}
                    {dirty.split("|").includes(r.file) ? <span className="dim"> (edited)</span> : null}
                  </span>
                  <span className="tail">{r.missing ? "missing file" : `used ${r.used}x`}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No scripts. Components you write in TypeScript appear here.</p> : null}
      </div>
    </section>
  );
}

/** The Assets "+" menu: draw a new sprite, a new palette, or import (with how colors become palette characters). */
const NEW_ASSET_MENU: MenuEntry[] = [
  { kind: "group", label: "New sprite", items: [
    { id: "sprite:8x8", label: "8 × 8" },
    { id: "sprite:16x16", label: "16 × 16" },
    { id: "sprite:32x32", label: "32 × 32" },
    { id: "sprite:64x64", label: "64 × 64" },
    { id: "sprite:custom", label: "Custom size…" },
  ] },
  { kind: "item", id: "palette", label: "New palette…" },
  { kind: "separator" },
  { kind: "item", id: "import:auto", label: "Import PNG or Aseprite…" },
  { kind: "item", id: "import:active", label: "Import, matching the active palette…" },
  { kind: "item", id: "import:new", label: "Import into a new palette…" },
];

function newAsset(editor: Editor, id: string): void {
  if (id.startsWith("sprite:")) void import("./new-asset").then((m) => m.newSprite(editor, id.slice(7)));
  else if (id === "palette") void import("./new-asset").then((m) => m.newPalette(editor));
  else if (id.startsWith("import:")) {
    editor.importPalette.value = id.slice(7) as "auto" | "active" | "new";
    editor.importRequest.value++;
  }
}

/** Opens a timeline or a state machine in Animate mode (on the stage tab it belongs to). */
function openAnimation(editor: Editor, kind: "timeline" | "machine", name: string): void {
  editor.setMode("animate");
  if (kind === "timeline") editor.animate.timeline.value = name;
  else editor.animate.machine.value = name;
  editor.animate.tab.value = kind;
}

/** The Animations section: timelines and state machines. */
export function AnimationsPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    return doc === null ? [] : animRows(doc.file.value);
  }, [project]);
  const timelines = rows.filter((r) => r.kind === "timeline").length;
  const machines = rows.length - timelines;
  return (
    <section className="sec side-sec">
      <h2 className="sec-h" data-k="animations">
        Animations <span className="meta">{timelines} + {machines}</span>
      </h2>
      <div className="sec-body">
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={`${r.kind}:${r.name}`}>
              <button
                type="button"
                className="row"
                title={`Open ${r.name} in Animate (double-click or Enter)`}
                onDoubleClick={() => openAnimation(editor, r.kind, r.name)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    openAnimation(editor, r.kind, r.name);
                  }
                }}
              >
                <span className="glyph" data-t={r.kind} aria-hidden="true">{r.kind === "timeline" ? ">" : "o"}</span>
                <span>{r.name}</span>
                <span className="tail">{r.kind} {r.detail}</span>
              </button>
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No timelines or machines.</p> : null}
      </div>
    </section>
  );
}

/**
 * The Assets section: prefabs first, then palettes, sprites, nine-slice rules and imported files. Like an IDE's file list, a click
 * previews a prefab or a sprite in a tab and a double-click (or Enter) opens it for good; a sprite's context menu also offers
 * Quick edit, the small pixel editor in a popover.
 */
export function AssetsPanel() {
  const editor = useEditor();
  const importControls = useLoaded(importControlsChunk);
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    return doc === null ? [] : assetRows(doc.file.value, project.assets.value.keys());
  }, [project]);
  const activeTab = useSignalValue(editor.activeTab);
  const doc = useSignalValue(editor.doc);
  const [menu, setMenu] = useState<{ sprite: string; x: number; y: number } | null>(null);
  const key = (r: (typeof rows)[number]) => `${r.kind}:${r.name}`;
  const sorted = useMemo(() => rows, [rows]);
  return (
    <section className="sec side-sec">
      <h2 className="sec-h" data-k="assets">
        Assets <span className="meta">{rows.length}</span>
        <MenuButton label="New asset" className="sec-act" wrapClassName="menu-wrap" entries={NEW_ASSET_MENU} onPick={(id) => newAsset(editor, id)} disabled={doc === null}>
          <span aria-hidden="true">+</span>
          <span className="sr">New asset</span>
        </MenuButton>
      </h2>
      <div className="sec-body">
        {importControls !== null ? <importControls.ImportControls /> : null}
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {sorted.map((r) => {
            const kind = r.kind === "artboard" ? "artboard" : r.kind === "prefab" ? "prefab" : r.kind === "sprite" || r.kind === "nineslice" ? "sprite" : null;
            const target: TabTarget | null = kind === null || doc === null ? null : { kind, doc: doc.path, name: r.name };
            const on = target !== null && activeTab !== null && activeTab.kind === target.kind && activeTab.doc === target.doc && activeTab.name === target.name;
            return (
              <li key={key(r)}>
                {target !== null ? (
                  <button
                    type="button"
                    className="row"
                    aria-current={on ? "page" : undefined}
                    title={`${r.kind === "artboard" ? "Open artboard" : r.kind === "prefab" ? "Edit prefab" : "Draw"} ${r.name}: click to preview, double-click to open${kind === "sprite" ? ", right-click for Quick edit" : ""}`}
                    onClick={() => editor.openTab(target, { preview: true })}
                    onDoubleClick={() => editor.openTab(target)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        editor.openTab(target);
                      } else if (kind === "sprite" && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
                        e.preventDefault();
                        const b = e.currentTarget.getBoundingClientRect();
                        setMenu({ sprite: r.name, x: b.left + 24, y: b.bottom });
                      }
                    }}
                    onContextMenu={(e) => {
                      if (kind !== "sprite") return;
                      e.preventDefault();
                      setMenu({ sprite: r.name, x: e.clientX, y: e.clientY });
                    }}
                    style={on ? { background: "var(--sel)", color: "var(--sel-fg)" } : undefined}
                  >
                    <span className="glyph" data-t={r.kind} aria-hidden="true">{r.kind === "artboard" ? "A" : r.kind === "prefab" ? "P" : r.kind === "sprite" ? "S" : "N"}</span>
                    <span>{r.name}</span>
                    <span className="tail">{r.kind}, {r.detail}</span>
                  </button>
                ) : (
                  <div className="row" style={{ cursor: "default" }}>
                    <span className="glyph" data-t={r.kind} aria-hidden="true">{r.kind === "palette" ? "*" : r.kind === "font" ? "F" : "I"}</span>
                    <span>{r.name}</span>
                    <span className="tail">{r.kind}, {r.detail}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No assets.</p> : null}
        {menu !== null && doc !== null ? (
          <ContextMenu
            label={`Sprite ${menu.sprite}`}
            x={menu.x}
            y={menu.y}
            entries={[
              { kind: "item", id: "open", label: "Open in a tab" },
              { kind: "item", id: "quick", label: "Quick edit" },
            ]}
            onPick={(id) => {
              const m = menu;
              setMenu(null);
              if (id === "open") editor.openTab({ kind: "sprite", doc: doc.path, name: m.sprite });
              else editor.quickEdit.value = { doc: doc.path, sprite: m.sprite, x: m.x, y: m.y };
            }}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </div>
    </section>
  );
}
