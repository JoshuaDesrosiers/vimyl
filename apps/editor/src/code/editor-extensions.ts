/**
 * The CodeMirror extensions of Code mode: what every editor has (numbers, folding, history, brackets, search, the theme) and what
 * the `.grd` and TypeScript editors add (language, highlighting of grids, completion, inline diagnostics, go to definition).
 */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxTree } from "@codemirror/language";
import { linter, lintKeymap, type Diagnostic as CmDiagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import type { ComponentSchema, SchemaRegistry } from "@griddle/lang";
import { announce } from "../theme/announce";
import { completionsAt, type Suggestion } from "./grd/grd-complete";
import { gridTint } from "./grd/grd-grid-tint";
import { colorSwatches } from "./color-swatches";
import { grd } from "./grd/grd-language";
import { grdDiagnostics } from "./grd/grd-lint";
import type { CodeSession } from "./code-session";
import { codeLook } from "./theme";

/** True when the user asked for less motion: the caret then does not blink. */
function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** What every code editor has. */
export function baseExtensions(label: string, onSave: () => void): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter({ openText: "-", closedText: "+" }),
    history(),
    drawSelection({ cursorBlinkRate: reducedMotion() ? 0 : 1200 }),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    EditorState.allowMultipleSelections.of(true),
    EditorView.contentAttributes.of({ "aria-label": label, "aria-multiline": "true", tabindex: "0", spellcheck: "false", autocapitalize: "off" }),
    codeLook(),
    // Tab is left to move focus (WCAG 2.1.2: no keyboard trap); indent with Ctrl+] and Ctrl+[.
    keymap.of([
      { key: "Mod-s", run: () => (onSave(), false) },
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
    ]),
  ];
}

const KIND: Record<string, string> = { keyword: "keyword", class: "class", property: "property", variable: "variable", constant: "constant", text: "text", function: "function" };

function toCompletion(s: Suggestion): Completion {
  const c: Completion = { label: s.label, type: KIND[s.type] ?? "text", boost: s.boost ?? 0 };
  if (s.detail !== undefined) c.detail = s.detail;
  if (s.apply !== undefined) c.apply = s.apply;
  return c;
}

/** The `.grd` editor's extensions for the document at `path`. */
export function grdExtensions(session: CodeSession, path: string, goto: (type: string) => void): Extension[] {
  const registry = (): SchemaRegistry => session.editor.project.peek().registry.peek();
  const source = (cx: CompletionContext): CompletionResult | null => {
    const text = cx.state.doc.toString();
    const file = session.editor.project.peek().doc(path)?.file.peek() ?? null;
    const r = completionsAt({ text, pos: cx.pos, file, schemas: registry() as ReadonlyMap<string, ComponentSchema> });
    if (r === null) return null;
    if (r.from === cx.pos && !cx.explicit) return null;
    return { from: r.from, options: r.items.map(toCompletion), validFor: /^[\w.]*$/ };
  };
  const typeAt = (view: EditorView, pos: number): string | null => {
    let node: { name: string; from: number; to: number; parent: unknown } | null = syntaxTree(view.state).resolveInner(pos, 1);
    if (node.name !== "TypeName") node = syntaxTree(view.state).resolveInner(pos, -1);
    if (node.name !== "TypeName" || (node.parent as { name?: string } | null)?.name !== "Component") return null;
    return view.state.sliceDoc(node.from, node.to);
  };
  return [
    grd(),
    gridTint(),
    colorSwatches(),
    autocompletion({ override: [source], icons: false }),
    linter((view): CmDiagnostic[] => grdDiagnostics(view.state.doc.toString(), registry()), { delay: 250 }),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!(e.ctrlKey || e.metaKey)) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const t = pos === null ? null : typeAt(view, pos);
        if (t === null) return false;
        e.preventDefault();
        goto(t);
        return true;
      },
    }),
    keymap.of([
      {
        key: "F12",
        run(view) {
          const t = typeAt(view, view.state.selection.main.head);
          if (t === null) {
            announce("Put the cursor on a component type to go to its script");
            return true;
          }
          goto(t);
          return true;
        },
      },
    ]),
  ];
}

/** The TypeScript editor's extensions for the script at `path`. */
export function tsExtensions(session: CodeSession, path: string, goto: (def: { path: string; from: number; editable: boolean }) => void): Extension[] {
  const ts = session.services.ts();
  const push = async (view: EditorView): Promise<void> => {
    // The service holds the text of the other scripts as the project has them; this one is as it is on screen.
    const scripts = new Map([...session.editor.project.peek().scripts.peek()].map(([p, s]) => [p, s.text] as [string, string]));
    scripts.set(path, view.state.doc.toString());
    await ts.sync(scripts);
  };
  const source = async (cx: CompletionContext): Promise<CompletionResult | null> => {
    const word = cx.matchBefore(/[\w$]*/);
    if (word === null || (word.from === word.to && !cx.explicit && cx.state.sliceDoc(cx.pos - 1, cx.pos) !== ".")) return null;
    await push({ state: cx.state } as EditorView);
    const items = await ts.completions(path, cx.pos);
    if (items.length === 0) return null;
    return { from: word.from, options: items.map((i) => ({ label: i.label, type: i.type, boost: -Number(i.sort.charCodeAt(0) || 0), ...(i.detail !== undefined ? { detail: i.detail } : {}) })), validFor: /^[\w$]*$/ };
  };
  const lint = async (view: EditorView): Promise<CmDiagnostic[]> => {
    await push(view);
    const text = view.state.doc.length;
    return (await ts.diagnostics(path)).filter((d) => d.from < text).map((d) => ({ from: d.from, to: Math.min(text, d.to), severity: d.severity, message: d.message, source: `TS${d.code}` }));
  };
  const definition = async (view: EditorView, pos: number): Promise<void> => {
    await push(view);
    const d = await ts.definition(path, pos);
    if (d === null) {
      announce("No definition found");
      return;
    }
    goto(d);
  };
  return [
    javascript({ typescript: true }),
    autocompletion({ override: [source], icons: false }),
    linter(lint, { delay: 400 }),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!(e.ctrlKey || e.metaKey)) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null) return false;
        e.preventDefault();
        void definition(view, pos);
        return true;
      },
    }),
    keymap.of([
      {
        key: "F12",
        run(view) {
          void definition(view, view.state.selection.main.head);
          return true;
        },
      },
    ]),
  ];
}
