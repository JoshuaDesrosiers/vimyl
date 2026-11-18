/**
 * TEST-ONLY: an editor on the example project, with in-memory everything, and a way to render panels inside it.
 */
import type { ReactElement } from "react";
import { colorFieldChunk } from "./inspector/FieldControl";
import { EditorProvider } from "./app/context";
import { Editor } from "./app/editor";
import { codeSessionOf, type CodeServices } from "./code/code-session";
import { codeEditorChunk } from "./code/CodeView";
import type { BuildResult, ScriptBuilder } from "./play/script-build";
import { nodeInspector } from "./inspector/Inspector";
import { dialogsChunk } from "./layout/Shell";
import { menuChunk } from "./theme/MenuButton";
import { importControlsChunk } from "./panels/ListSections";
import { sidePanelsChunk } from "./panels/LeftPanel";
import { docTabMenusChunk } from "./layout/DocTabs";
import { loadScanner } from "./model/project";
import { artboardInspector } from "./inspector/Inspector";
import { drawViewChunk, playFrameChunk, quickEditChunk } from "./center/Center";
import { Session } from "./io/session";
import { fakeEnv, type FakeEnv } from "./io/test-fs";
import type { KeyValueStore } from "./layout/layout";
import { Project } from "./model/project";
import { HUD_TEXT, repoFile } from "./model/test-ops";
import { render, type Rendered } from "./test-utils";
import { readFileSync } from "node:fs";

/** Code mode services that start no worker: nothing compiles, nothing type-checks. */
export function fakeCodeServices(builder?: ScriptBuilder): CodeServices {
  const none: ScriptBuilder = { build: async (): Promise<BuildResult> => ({ ok: true, modules: {}, diagnostics: [] }) };
  return {
    builder: builder ?? none,
    schemas: { extract: async () => [] },
    ts: () => ({ sync: async () => undefined, diagnostics: async () => [], completions: async () => [], definition: async () => null, dispose: () => undefined }) as never,
  };
}

/** Makes Code mode ready in an editor: its chunk is loaded and its session made with `services`, so a render shows the editors at once. */
export async function prepareCodeMode(editor: Editor, services: CodeServices = fakeCodeServices()): Promise<void> {
  await codeEditorChunk.load();
  await codeSessionOf(editor, services);
}

// The node inspector is a lazy chunk in the app (it loads when the browser is idle); tests have it loaded, so they render it at once.
await nodeInspector.load();
await dialogsChunk.load();
await menuChunk.load();
await drawViewChunk.load();
await quickEditChunk.load();
await sidePanelsChunk.load();
await docTabMenusChunk.load();
await loadScanner();
await artboardInspector.load();
await importControlsChunk.load();
await playFrameChunk.load();
await colorFieldChunk.load();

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
  for (const n of ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"]) files.set(`scripts/${n}.ts`, readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8"));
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
