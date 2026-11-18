/**
 * The document tabs' context menu and Quick open (Ctrl+P). A lazy chunk: the first frame needs neither.
 */
import type { Editor } from "../app/editor";
import { tabLabel, type DocTab, type TabTarget } from "../model/tabs";
import { ContextMenu } from "../theme/ContextMenu";
import type { MenuEntry } from "../theme/Menu";
import { KIND_NAME, dirtyOf } from "./DocTabs";

/** Everything Quick open (Ctrl+P) offers: the open tabs (most recent first), then every artboard, prefab, sprite, script and source. */
function quickOpenEntries(editor: Editor): MenuEntry[] {
  const p = editor.project.peek();
  const recent = editor.tabs.recent().map((id) => editor.tabs.get(id)).filter((t): t is DocTab => t !== null);
  const item = (t: TabTarget, hint: string) => ({ id: JSON.stringify(t), label: tabLabel(t), hint });
  const groups: { label: string; items: ReturnType<typeof item>[] }[] = [{ label: "Open", items: recent.map((t) => item(t, KIND_NAME[t.kind])) }];
  const of = (kind: "artboard" | "prefab" | "sprite") =>
    p.docs.peek().flatMap((d) => d.file.peek().decls.flatMap((x) => (x.kind === kind ? [item({ kind, doc: d.path, name: x.name }, d.name)] : [])));
  groups.push({ label: "Artboards", items: of("artboard") });
  groups.push({ label: "Prefabs", items: of("prefab") });
  groups.push({ label: "Sprites", items: of("sprite") });
  groups.push({ label: "Scripts", items: [...p.scripts.peek().keys()].map((path) => item({ kind: "script", doc: null, name: path }, "script")) });
  groups.push({ label: "Sources", items: p.docs.peek().map((d) => item({ kind: "source", doc: d.path, name: d.path }, ".grd")) });
  return groups.filter((g) => g.items.length > 0).map((g) => ({ kind: "group" as const, label: g.label, items: g.items }));
}

/** The entries of a tab's context menu. */
function menuOf(t: DocTab, index: number, count: number): MenuEntry[] {
  return [
    { kind: "item", id: "close", label: "Close", hint: "Alt+W" },
    { kind: "item", id: "others", label: "Close others", disabled: count < 2 },
    { kind: "item", id: "right", label: "Close to the right", disabled: index >= count - 1 },
    { kind: "item", id: "saved", label: "Close saved" },
    { kind: "item", id: "all", label: "Close all" },
    { kind: "separator" },
    ...(t.preview ? [{ kind: "item" as const, id: "keep", label: "Keep open" }] : []),
    { kind: "item", id: "pin", label: t.pinned ? "Unpin" : "Pin" },
    { kind: "item", id: "copy", label: "Copy path" },
  ];
}

/** A tab's context menu: close, close others, to the right, saved, all; keep; pin; copy path. */
export function TabMenu({ editor, id, x, y, onClose, onDone }: { editor: Editor; id: string; x: number; y: number; onClose(): void; onDone(): void }) {
  const list = editor.tabs.list.peek();
  const tab = editor.tabs.get(id);
  if (tab === null) return null;
  const pick = (cmd: string) => {
    const t = editor.tabs.get(id);
    onDone();
    if (t === null) return;
    switch (cmd) {
      case "close":
        editor.closeTab(t.id);
        break;
      case "others":
        editor.tabs.closeOthers(t.id);
        break;
      case "right":
        editor.tabs.closeRight(t.id);
        break;
      case "saved":
        editor.tabs.closeWhere((x) => !x.pinned && !dirtyOf(editor, x));
        break;
      case "all":
        editor.tabs.closeAll();
        break;
      case "keep":
        editor.tabs.keep(t.id);
        break;
      case "pin":
        editor.tabs.pin(t.id, !t.pinned);
        break;
      case "copy":
        void navigator.clipboard?.writeText(t.kind === "script" || t.kind === "source" ? t.name : `${t.doc ?? ""}#${t.name}`).catch(() => undefined);
        break;
    }
  };

  return <ContextMenu label="Tab" x={x} y={y} entries={menuOf(tab, list.findIndex((t) => t.id === id), list.length)} onPick={pick} onClose={onClose} />;
}

/** Quick open (Ctrl+P): a searchable list of the open tabs and of every artboard, prefab, sprite, script and source. */
export function QuickOpen({ editor }: { editor: Editor }) {
  return (
    <ContextMenu
      label="Quick open"
      x={Math.max(16, (typeof window === "undefined" ? 800 : window.innerWidth) / 2 - 160)}
      y={48}
      searchable
      entries={quickOpenEntries(editor)}
      onPick={(pickId) => {
        editor.quickOpen.value = false;
        try {
          editor.openTab(JSON.parse(pickId) as TabTarget);
        } catch {
          /* not a target */
        }
      }}
      onClose={() => (editor.quickOpen.value = false)}
    />
  );
}
