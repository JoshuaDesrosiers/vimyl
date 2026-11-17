import { createContext, useContext, type ReactNode } from "react";
import type { Editor } from "./editor";

const EditorContext = createContext<Editor | null>(null);

/** Provides the editor to every panel below. */
export function EditorProvider({ editor, children }: { editor: Editor; children: ReactNode }) {
  return <EditorContext.Provider value={editor}>{children}</EditorContext.Provider>;
}

/** The editor. Panels call this once and subscribe to the signals they read. */
export function useEditor(): Editor {
  const e = useContext(EditorContext);
  if (e === null) throw new Error("useEditor must be used inside <EditorProvider>");
  return e;
}
