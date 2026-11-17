/**
 * TEST-ONLY: an editor on the example project, with in-memory everything, and a way to render panels inside it.
 */
import type { ReactElement } from "react";
import { EditorProvider } from "./app/context";
import { Editor } from "./app/editor";
import { Session } from "./io/session";
import { fakeEnv, type FakeEnv } from "./io/test-fs";
import type { KeyValueStore } from "./layout/layout";
import { Project } from "./model/project";
import { HUD_TEXT, repoFile } from "./model/test-ops";
import { render, type Rendered } from "./test-utils";
import { readFileSync } from "node:fs";

class MemStore implements KeyValueStore {
  readonly map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
}

/** The example project: `hud.grd` and its four scripts. */
export function hudProject(): Project {
  const files = new Map<string, string>([["hud.grd", HUD_TEXT]]);
  for (const n of ["PlayerController", "Spawner", "Pickup", "Damager"]) files.set(`scripts/${n}.ts`, readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8"));
  return Project.fromFiles("hud", files);
}

/** An editor on the example project. */
export function hudEditor(project: Project = hudProject()): { editor: Editor; env: FakeEnv; project: Project; store: MemStore } {
  const env = fakeEnv();
  const store = new MemStore();
  const editor = new Editor(new Session(project, env), store);
  return { editor, env, project, store };
}

/** Renders `ui` with the editor provided. */
export function renderIn(editor: Editor, ui: ReactElement): Rendered {
  return render(<EditorProvider editor={editor}>{ui}</EditorProvider>);
}
