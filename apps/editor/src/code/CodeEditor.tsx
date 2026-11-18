import { Annotation, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { minimalEdit } from "./round-trip";
import { COLOR_PICK_EVENT, type ColorPickRequest } from "./color-swatches";
import { ColorPicker } from "../theme/ColorPicker";
import { FloatingLayer } from "../theme/FloatingLayer";
import { useOutsideClose } from "../theme/MenuButton";

/** Marks a change the editor's owner made (the document changed under it): it is not the user typing, so it is not reported. */
const External = Annotation.define<boolean>();

/** What the owner can do to a code editor. */
export interface CodeEditorHandle {
  /** The text on screen. */
  text(): string;
  /** Shows `text` as the smallest edit from what is there, keeping the cursor and scroll. */
  setText(text: string): void;
  /** Puts the cursor at a 1-based line and column and scrolls it into view. */
  reveal(line: number, col: number, focus: boolean): void;
  focus(): void;
}

/** Props of {@link CodeEditor}. */
export interface CodeEditorProps {
  initial: string;
  extensions: readonly Extension[];
  /** The user changed the text. */
  onText(text: string): void;
}

/**
 * One CodeMirror editor. It is made once for its `initial` text and `extensions`; after that the text lives in the view, and the
 * owner changes it through the handle (`setText`), which is how the visual editor's changes arrive.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor({ initial, extensions, onText }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const report = useRef(onText);
  report.current = onText;
  const [pick, setPick] = useState<ColorPickRequest | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  useOutsideClose(layer, pick !== null, () => setPick(null));

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    const on = (e: Event) => setPick((e as CustomEvent<ColorPickRequest>).detail);
    el.addEventListener(COLOR_PICK_EVENT, on);
    return () => el.removeEventListener(COLOR_PICK_EVENT, on);
  }, []);

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          ...extensions,
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(External) === true)) report.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The view is made once; its text and extensions are the ones it was created with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      text: () => view.current?.state.doc.toString() ?? "",
      setText(text) {
        const v = view.current;
        if (v === null) return;
        const e = minimalEdit(v.state.doc.toString(), text);
        if (e !== null) v.dispatch({ changes: e, annotations: External.of(true) });
      },
      reveal(line, col, focus) {
        const v = view.current;
        if (v === null) return;
        const l = v.state.doc.line(Math.min(Math.max(line, 1), v.state.doc.lines));
        const pos = Math.min(l.to, l.from + Math.max(col, 1) - 1);
        v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
        if (focus) v.focus();
      },
      focus: () => view.current?.focus(),
    }),
    [],
  );

  return (
    <>
      <div ref={host} className="code-cm" />
      {pick !== null ? (
        <FloatingLayer anchor={{ x: pick.x, y: pick.y }} layerRef={layer}>
          {() => (
            <ColorPicker
              label={`Color ${pick.hex}`}
              hex={pick.hex}
              onHex={(hex) => {
                const v = view.current;
                if (v === null) return;
                // a hex is always 7 characters, so the range stays valid across live edits
                v.dispatch({ changes: { from: pick.from, to: pick.to, insert: hex }, userEvent: "input.color" });
              }}
              onClose={() => {
                setPick(null);
                view.current?.focus();
              }}
            />
          )}
        </FloatingLayer>
      ) : null}
    </>
  );
});
