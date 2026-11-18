import { browserEnv, Session } from "../io/session";
import { lazyDraftStore } from "../io/draft";
import { safeStore } from "../layout/layout";
import { Project } from "../model/project";
import { browserPlayDeps } from "../play/browser";
import { announce } from "../theme/announce";
import { Editor } from "./editor";
import { sampleFiles } from "./sample";

/**
 * Builds the editor for a page: the sample project, the browser's file access and recovery drafts, the saved layout, and the
 * script compiler worker. Recovery drafts of an earlier session are looked for in the background.
 *
 * @example
 * const editor = createEditor(window);
 */
export function createEditor(w: Window & typeof globalThis): Editor {
  const env = browserEnv(w, lazyDraftStore(w), announce);
  const session = new Session(Project.fromFiles("home", sampleFiles()), env);
  const editor = new Editor(session, safeStore(w));
  editor.play.configure(browserPlayDeps());
  // The worker importer's client loads with the first import.
  let importer: Promise<import("../import/import-client").ImportRunner> | null = null;
  const real = () => (importer ??= import("../import/import-client").then((m) => m.browserImporter()));
  editor.importer = { run: (request) => real().then((i) => i.run(request)), dispose: () => void importer?.then((i) => i.dispose()) };
  void session.start();
  const onHide = () => {
    if (w.document.visibilityState === "hidden") void session.flushDraft();
  };
  w.document.addEventListener("visibilitychange", onHide);
  w.addEventListener("beforeunload", (e) => {
    if (session.project.peek().dirty.peek()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  return editor;
}
