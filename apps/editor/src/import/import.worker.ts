/**
 * The import worker: decoding a PNG or an Aseprite file and quantizing its colors is heavy for a big sheet, so it runs here and never on
 * the editor's main thread. The work itself is `importFile` (`import-core.ts`), a pure function; this file only passes messages.
 */
import { importFile } from "./import-core";
import { failed, type ImportOutcome, type ImportRequest } from "./types";
import { diag, ZERO_SPAN } from "@griddle/lang";

/** A request with an id, so replies find their caller. */
export interface WorkerRequest {
  id: number;
  request: ImportRequest;
}

/** The worker's answer. */
export interface WorkerReply {
  id: number;
  outcome: ImportOutcome;
}

self.addEventListener("message", (e: MessageEvent<WorkerRequest>) => {
  const { id, request } = e.data;
  let outcome: ImportOutcome;
  try {
    outcome = importFile(request);
  } catch (err) {
    outcome = failed([diag("error", "import/failed", err instanceof Error ? err.message : String(err), ZERO_SPAN)]);
  }
  (self as unknown as Worker).postMessage({ id, outcome } satisfies WorkerReply);
});
